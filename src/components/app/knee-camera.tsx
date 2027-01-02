"use client";

import "./pose-camera.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Camera, CameraOff, Check, CheckCircle2, ChevronDown, ChevronUp, Clock, Info, Pause, Play, RotateCcw, Save, Sun, X } from "lucide-react";
import { DisplaySettings, useTrainingAudioSettings } from "./display-settings";
import { ExerciseMedia } from "../ui/exercise-media";
import { KneeAudio, selectedAnkleUnclear } from "@/lib/audio/knee-audio";
import { SavedSetSummary, savedSetDialogClass } from "./saved-set-summary";
import { LogoutButton } from "./logout-button";
import { ExerciseInstructions } from "./knee-exercise-guide";
import { SkeletonColorGuide, SkeletonColorLegend } from "./skeleton-color-guide";
import { type DailyTrainingItem } from "@/lib/training-types";
import { poseEngine, type RepetitionCounter } from "@/lib/pose/engines/registry";
import { drawPoseOverlay } from "@/lib/pose/draw-overlay";
import { drawMeasurementLabels, measurementLabels, landmarkLabel } from "@/lib/pose/landmark-labels";
import { PoseChainContinuity } from "@/lib/pose/chain-continuity";
import { defaultPoseModel, type PoseModel } from "@/lib/pose/model-config";
import { PoseTrackingQuality, PoseLandmarkSmoother } from "@/lib/pose/tracking-quality";
import { KneePreparation, type PreparationResult, type PreparationDebug } from "@/lib/pose/exercises/knee-preparation";
import { refreshMockCameraPolicy, cameraCriteriaSignature } from "@/lib/pose/camera-test-adapter";
import { PreparationCountdown } from "@/lib/pose/preparation-countdown";
import { jointAngle, measurementAngle } from "@/lib/pose/cycle";
import { isKneeFlexion } from "@/lib/pose/knee-angle";
import type { PoseFeedback } from "@/lib/pose/feedback-types";
import { openPoseRuntime, type PoseFrame, type PoseRuntime } from "@/lib/pose/runtime";
import type { PoseCriteria, RecordingSlot, SavedSet, SaveSetInput, Side } from "@/lib/pose/types";

const monotonicNow = () => performance.now();
async function request<T>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, { method, cache: "no-store", signal: AbortSignal.timeout(15000), ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "ไม่สามารถบันทึกผลได้ กรุณาลองใหม่");
  return result;
}

export const KneeCamera = PoseCamera; // Compatibility for existing imports.
export function PoseCamera({ assignment, approvalAvailable, demo = false, cameraTest = false, developer = false }: { assignment: DailyTrainingItem; approvalAvailable: boolean; demo?: boolean; cameraTest?: boolean; developer?: boolean }) {
  const router = useRouter();
  const { audioEnabled, voice } = useTrainingAudioSettings();
  const [sound] = useState(() => new KneeAudio());
  const kneePoseSupported = assignment.exercise.code === "demo-knee-extension" || assignment.exercise.code === "seated-leg-raise";
  const audioSupported = kneePoseSupported;
  useEffect(() => { sound.reset(); sound.player.configure(audioEnabled && audioSupported, voice); }, [sound, audioEnabled, voice, audioSupported]);
  const isBilateral = assignment.side === "both";
  const perSideTarget = assignment.sideProgress?.left.target ?? (isBilateral ? Math.max(1, Math.floor(assignment.targetSets / 2)) : assignment.targetSets);
  const [sideCounts, setSideCounts] = useState<{ left: number; right: number }>({
    left: assignment.sideProgress?.left.completed ?? 0,
    right: assignment.sideProgress?.right.completed ?? 0,
  });
  const [side, setSide] = useState<string>(() => {
    if (assignment.side === "left" || assignment.side === "right") return assignment.side;
    if (assignment.side === "both") {
      const leftDone = assignment.sideProgress?.left.completed ?? 0;
      const rightDone = assignment.sideProgress?.right.completed ?? 0;
      return leftDone < perSideTarget ? "left" : rightDone < perSideTarget ? "right" : "left";
    }
    return "";
  });
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(false);
  const [guideExpanded, setGuideExpanded] = useState(false);
  const [sideNotice, setSideNotice] = useState("");
  const dragStartY = useRef<number | null>(null);
  const [camera, setCamera] = useState(false); const [opening, setOpening] = useState(false);

  const [modelStatus, setModelStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [currentAngle, setCurrentAngle] = useState<number | null>(null);
  const [definition, setDefinition] = useState<PoseCriteria | null>(null);
  const measurement = useRef<PoseCriteria | null>(null);
  const criteriaRequest = useRef(0);
  const inspectRequired = kneePoseSupported;
  const [chainGuard] = useState(() => new PoseChainContinuity());
  const confirmedChain = useRef(false);
  const [chainConfirmed, setChainConfirmed] = useState(false);
  const [model, setModel] = useState<PoseModel>(defaultPoseModel);
  const selectedModel = useRef<PoseModel>(defaultPoseModel);
  const modelStats = useRef({ frames: 0, detected: 0 });
  const [detectionRate, setDetectionRate] = useState<number | null>(null);
  const [chainReason, setChainReason] = useState("unconfirmed");
  const lastChainViewAt = useRef(-Infinity);
  const resetChain = useCallback(() => { chainGuard.reset(); lastChainViewAt.current = -Infinity; confirmedChain.current = false; setChainConfirmed(false); }, [chainGuard]);
  const [trackingGuard] = useState(() => new PoseTrackingQuality());
  const trackingQuality = useRef(trackingGuard);
  const [filters] = useState(() => ({ image: new PoseLandmarkSmoother(), world: new PoseLandmarkSmoother() }));
  const filterKey = useRef("");
  const displaySmoother = useRef(filters.image);
  const preparation = useRef<{ definition: PoseCriteria; gate: KneePreparation; countdown: PreparationCountdown } | null>(null);
  const [preparationView, setPreparationView] = useState<PreparationResult | null>(null);
  const [debugEnabled, setDebugEnabled] = useState(false);
  const [debugView, setDebugView] = useState<{ preparation: PreparationDebug | null; counter: RepetitionCounter["debug"]; lastCompleted: { peak: number; correct: boolean } | null; rawKnee: number | null; rawTorso: number | null; filteredKnee: number | null; filteredTorso: number | null; trusted: boolean } | null>(null);
  const developerOverlay = useRef({ skeleton: true, ids: false, angles: true });
  const [developerView, setDeveloperView] = useState<{ fps: number | null; inferenceMs: number | null; points: { id: number; point: import("@/lib/pose/types").PosePoint | null }[]; peak: number | null; feedback: string } | null>(null);
  const developerFrameAt = useRef<number | null>(null);
  const lastViewAt = useRef(-Infinity);
  const [tracking, setTracking] = useState("ยังไม่เปิดกล้อง");
  const [trackingUnreliable, setTrackingUnreliable] = useState(false);
  const [lightingQuality, setLightingQuality] = useState<"normal" | "bright" | "glare">("normal");
  const [refinerState, setRefinerState] = useState<"webgpu" | "wasm" | "off">("off");
  const exposureAdjusted = useRef(false);
  const glareFrames = useRef(0);
  const [landmarkTracking, setLandmarkTracking] = useState<ReturnType<typeof measurementLabels>>([]);
  const [running, setRunning] = useState(false); const [paused, setPaused] = useState(false);
  const [reps, setReps] = useState(0); const [seconds, setSeconds] = useState(0);
  const [correctReps, setCorrectReps] = useState(0);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [summary, setSummary] = useState<SavedSet | null>(null);
  const [planSetNumber, setPlanSetNumber] = useState<number | null>(null);
  const savedBase = useRef(0);
  const summaryOpen = useRef(false);
  const progressNavigating = useRef(false);
  const [saveUncertain, setSaveUncertain] = useState(false);
  const [hasSlot, setHasSlot] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<"exit" | "reset" | null>(null);
  const [simulation, setSimulation] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const simulated = useRef(false);
  const simulationJob = useRef(false);
  const simulationGeneration = useRef(0);
  const video = useRef<HTMLVideoElement>(null); const canvas = useRef<HTMLCanvasElement>(null); const dialog = useRef<HTMLDialogElement>(null);
  const details = useRef<HTMLDialogElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (pendingDiscard) confirmation.current?.showModal();
    else confirmation.current?.close();
  }, [pendingDiscard]);
  const stream = useRef<MediaStream | null>(null); const runtime = useRef<PoseRuntime | null>(null);
  const runtimeDisposal = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true); const generation = useRef(0); const pending = useRef(false);
  const testToolsStopped = useRef(false);
  const active = useRef(false); const activeSince = useRef<number | null>(null); const elapsed = useRef(0);
  const cycle = useRef<RepetitionCounter | null>(null); const criteria = useRef<PoseCriteria | null>(null);
  const overlay = useRef<{ definition: PoseCriteria; feedback: PoseFeedback; preview: RepetitionCounter } | null>(null);
  const slot = useRef<RecordingSlot | null>(null); const frozen = useRef<SaveSetInput | null>(null);
  const elapsedSeconds = useCallback(() => Math.floor((elapsed.current + (activeSince.current === null ? 0 : performance.now() - activeSince.current)) / 1000), []);
  const pauseLocally = useCallback(() => {
    sound.setPaused(true);
    sound.reset();
    simulationGeneration.current++;
    if (activeSince.current !== null) elapsed.current += performance.now() - activeSince.current;
    activeSince.current = null; active.current = false; cycle.current?.interrupt();
    trackingQuality.current.reset(); filters.image.reset(); filters.world.reset(); preparation.current = null;
    overlay.current = null;
    if (mounted.current) { setRunning(false); setPaused(!!slot.current); setSeconds(elapsedSeconds()); if (slot.current) setPanelCollapsed(false); }
  }, [elapsedSeconds, filters, sound]);
  const closeCamera = useCallback(() => {
    criteriaRequest.current++; resetChain(); generation.current++; pauseLocally(); runtimeDisposal.current = runtime.current?.dispose() ?? runtimeDisposal.current; runtime.current = null;
    stream.current?.getTracks().forEach(track => track.stop()); stream.current = null;
    if (video.current) video.current.srcObject = null;
    if (canvas.current) canvas.current.getContext("2d")?.clearRect(0, 0, canvas.current.width, canvas.current.height);
    trackingQuality.current.reset();
    displaySmoother.current.reset();
    preparation.current = null; setPreparationView(null); lastViewAt.current = -Infinity;
    if (mounted.current) { setCamera(false); setCurrentAngle(null); setModelStatus("idle"); setTracking("กล้องปิดอยู่"); setTrackingUnreliable(false); setLightingQuality("normal"); setRefinerState("off"); exposureAdjusted.current = false; glareFrames.current = 0; }
  }, [pauseLocally, resetChain]);
  useEffect(() => {
    function stop() {
      testToolsStopped.current = true; closeCamera();
      setError("เครื่องมือทดสอบพักการฝึกแล้ว กรุณาโหลดแผนใหม่ก่อนฝึกต่อ");
    }
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("more-training-test-tools");
    if (channel) channel.onmessage = event => { if (event.data === "pause") stop(); else if (event.data === "changed") window.location.href = new URL("/patient?testTools=1", window.location.origin).href; };
    window.addEventListener("more-test-tools-pause", stop);
    return () => { window.removeEventListener("more-test-tools-pause", stop); channel?.close(); };
  }, [closeCamera]);
  async function chooseSide(value: Side) {
    if (value === side) return;
    sound.reset(0);
    setSideNotice(""); setPlanSetNumber(null);
    resetChain(); setSide(value); cycle.current?.interrupt(); overlay.current = null; preparation.current = null;
    trackingQuality.current.reset(); filters.image.reset(); filters.world.reset();
    measurement.current = null; setDefinition(null); setCurrentAngle(null); setPreparationView(null); setLandmarkTracking([]);
    // Resetting a bilateral assignment may retain its camera; load preview
    // criteria before the manual confirmation, without allocating a set.
    const requestId = ++criteriaRequest.current, cameraGeneration = generation.current;
    if (stream.current && approvalAvailable) {
      setBusy(true);
      try {
        const config = await request<{ criteria: PoseCriteria }>(developer ? `/api/developer/criteria?side=${value}` : `/api/patient/training/daily/${assignment.id}/recording?side=${value}`, "GET");
        if (!mounted.current || criteriaRequest.current !== requestId || generation.current !== cameraGeneration) return;
        measurement.current = refreshMockCameraPolicy(config.criteria); setDefinition(measurement.current);
      } catch { if (mounted.current && criteriaRequest.current === requestId) setError("โหลดข้อมูลข้างที่ฝึกไม่ได้ กรุณาปิดกล้องแล้วลองใหม่"); }
      finally { if (mounted.current && criteriaRequest.current === requestId) setBusy(false); }
    }
  }
  function frame(result: PoseFrame) {
    if (!mounted.current) return;

    const definition = criteria.current ?? measurement.current;
    const key = definition ? `${definition.exerciseCode}:${definition.landmarks.join(",")}:${definition.coordinates}:${definition.criteriaVersion}` : "";
    if (filterKey.current !== key) {
      filterKey.current = key; resetChain(); filters.image.reset(); filters.world.reset(); trackingQuality.current.reset(); preparation.current = null;
      cycle.current?.interrupt(); overlay.current = null;
    }
    const initialTrusted = !definition || trackingQuality.current.update(result.points, definition, result.at);
    const chainTrusted = !inspectRequired || !definition || chainGuard.update(initialTrusted ? result.points : [], definition, result.width, result.height, result.at);
    if (inspectRequired && chainGuard.reason === "camera-or-side-changed") resetChain();
    const trusted = initialTrusted && chainTrusted;
    if (inspectRequired && !chainTrusted) { cycle.current?.interrupt(); overlay.current?.preview.interrupt(); sound.updatePreparation(false, result.at, definition?.maxGapMs ?? 1000, { message: "จุดวัดไม่ชัด", missing: !result.points.length, ankleUnclear: chainGuard.reason === "ankle-geometry" || !!definition && selectedAnkleUnclear(result.points, definition) }); }
    modelStats.current.frames++; if (result.points.length) modelStats.current.detected++;

    if (!trusted) { filters.image.reset(); filters.world.reset(); }
    const displayPoints = trusted ? filters.image.update(result.points, result.at, definition?.minVisibility) : [];
    const points = definition?.coordinates === "world-3d" ? (trusted ? filters.world.update(result.world, result.at, definition.minVisibility, false) : []) : displayPoints;
    const refreshView = result.at - lastViewAt.current >= 200;

    if (result.at - lastChainViewAt.current >= 200) {
      lastChainViewAt.current = result.at;
      setChainReason(chainGuard.reason);
      setDetectionRate(modelStats.current.frames ? modelStats.current.detected / modelStats.current.frames : null);
      if (result.lighting) setLightingQuality(result.lighting);
      if (result.refiner) setRefinerState(result.refiner);
    }
    if (result.lighting === "glare") {
      glareFrames.current++;
      if (!exposureAdjusted.current && glareFrames.current >= 15) {
        exposureAdjusted.current = true;
        const track = stream.current?.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === "function") {
          try {
            const caps = track.getCapabilities() as MediaTrackCapabilities & { exposureCompensation?: { min?: number; max?: number; step?: number } };
            if (caps.exposureCompensation && typeof caps.exposureCompensation.min === "number") {
              const target = Math.max(caps.exposureCompensation.min, -1);
              void track.applyConstraints({ advanced: [{ exposureMode: "continuous", exposureCompensation: target } as MediaTrackConstraintSet] }).catch(() => {});
            }
          } catch { /* Exposure constraints optional. */ }
        }
      }
    } else {
      glareFrames.current = 0;
    }

    if (refreshView) setLandmarkTracking(definition ? measurementLabels(definition, displayPoints) : []);
    const inFrame = definition?.landmarks.every(i => result.points[i] && result.points[i].x >= 0 && result.points[i].x <= 1 && result.points[i].y >= 0 && result.points[i].y <= 1);
    const angle = definition && inFrame && trusted ? poseEngine(definition).measure(points, definition, result.width, result.height) : null;
    setTrackingUnreliable(!!definition && angle === null);
    setTracking(!result.points.length ? "ไม่พบร่างกาย / tracking ขาดหาย" : definition && angle === null ? "จุดวัดไม่ชัดเจน กรุณาจัดกล้องใหม่" : "พบจุดร่างกาย");
    const confidence = angle === null || !definition ? 0 : poseEngine(definition).confidence(points, definition);
    const counting = !simulated.current && active.current && cycle.current && definition;
    let feedbackStatus: import("@/lib/pose/feedback-types").PoseFeedbackStatus = "tracking-lost";
    let framePreparation: PreparationResult | null = null;
    if (definition) {
      const engine = poseEngine(definition);
      if (overlay.current?.definition !== definition) overlay.current = { definition, feedback: engine.createFeedback(definition), preview: engine.createCounter(definition) };
      const counter = counting ? cycle.current! : overlay.current.preview;
      let allowed = true;
      let feedbackAllowed = true;
      let view: PreparationResult | null = null;
      if (definition.preparation) {
        if (preparation.current?.definition !== definition) preparation.current = { definition, gate: new KneePreparation(), countdown: new PreparationCountdown() };
        view = preparation.current.gate.update(displayPoints, definition, result.width, result.height, result.at, trusted, counter.movement);
        feedbackAllowed = view.allowed;
        if (counting) {
          // Start arms the existing flow. Acquire a baseline only from a current,
          // reliable and stable preparation pose; preview frames never latch it.
          if (inspectRequired && !confirmedChain.current && view.allowed && trusted && angle !== null && chainGuard.confirm(result.at)) {
            confirmedChain.current = true; setChainConfirmed(true);
            counter.interrupt(); sound.reset(counter.repetitions.length, assignment.targetReps);
          }
          if (audioSupported) {
            const preparingAllowed = view.allowed && trusted && angle !== null && (!inspectRequired || confirmedChain.current);
            const ready = sound.updatePreparation(preparingAllowed, result.at, definition.maxGapMs, {
              message: !trusted && result.points.length ? "จุดวัดไม่ชัด" : view.message,
              missing: !result.points.length,
              ankleUnclear: chainGuard.reason === "ankle-geometry" || selectedAnkleUnclear(result.points, definition),
            });
            if (!ready) view = { ...view, allowed: false, ready: false,
              countdownRemaining: preparingAllowed ? sound.remaining ?? undefined : undefined,
              message: !preparingAllowed ? view.message : sound.remaining === null ? "เตรียมเริ่ม · ค้างท่าเตรียมไว้" : `เตรียมเริ่มใน ${sound.remaining} · ค้างท่าเตรียมไว้` };
          } else {
          const countdown = preparation.current.countdown.update(view.allowed, result.at, definition.maxGapMs);
          if (countdown.remaining !== null) view = { ...view, allowed: false, countdownRemaining: countdown.remaining, message: `เตรียมเริ่มใน ${countdown.remaining} · ค้างท่าเตรียมไว้` };
          else if (!countdown.allowed) view = { ...view, allowed: false };
          }
        }
        framePreparation = view;
        allowed = view.allowed;
        if (!allowed) { if (view.interrupt) counter.interrupt(); else counter.suspend?.(result.at); }
      }
      if (inspectRequired && !confirmedChain.current) { allowed = false; counter.interrupt(); }
      if (inspectRequired && !chainTrusted) { allowed = false; feedbackAllowed = false; counter.interrupt(); }
      if (allowed) counter.sample(angle, result.at, confidence); // Preview only when not actively counting.
      feedbackStatus = overlay.current.feedback.update(feedbackAllowed ? angle : null, result.at, confidence, counter.movement);
      const lastCompleted = counter.repetitions.at(-1);
      if (audioSupported && !sound.paused) {
        const ankleUnclear = (inspectRequired && chainGuard.reason === "ankle-geometry") || selectedAnkleUnclear(result.points, definition);
        if (feedbackAllowed && !ankleUnclear) sound.player.cancel("ankle");
        if (counting && !feedbackAllowed) sound.guidance(!trusted && result.points.length ? "จุดวัดไม่ชัด" : view?.message ?? "", !result.points.length, ankleUnclear);
        if (counting) sound.movement(counter.repetitions.length, counter.movement.phase === "moving", feedbackAllowed && trusted, angle, isKneeFlexion(definition) ? definition.correctPeak.max : definition.correctPeak.min, result.at, isKneeFlexion(definition), assignment.targetReps);
      }
      if (developer && refreshView) setDebugView({ preparation: preparation.current?.gate.debug ?? null, counter: counter.debug,
        lastCompleted: lastCompleted ? { peak: Number(lastCompleted.peakAngle.toFixed(2)), correct: engine.correct({ ...lastCompleted, peakAngle: Number(lastCompleted.peakAngle.toFixed(2)) }, definition) } : null,
        rawKnee: measurementAngle(result.points, definition, result.width, result.height),
        rawTorso: definition.preparation ? jointAngle(result.points, { ...definition, landmarks: [definition.preparation.shoulder, definition.landmarks[0], definition.landmarks[1]] }, result.width, result.height) : null,
        filteredKnee: view?.knee ?? angle, filteredTorso: view?.torso ?? null, trusted });
    }
    if (developer && refreshView) {
      const previous = developerFrameAt.current;
      const ids = definition ? [definition.preparation?.shoulder, ...definition.landmarks].filter((id): id is number => id !== undefined) : [];
      setDeveloperView({ fps: previous === null ? null : 1000 / (result.at - previous), inferenceMs: result.inferenceMs ?? null, points: ids.map(id => ({ id, point: result.points[id] ?? null })), peak: cycle.current?.currentPeak ?? null, feedback: feedbackStatus });
    }
    if (developer) developerFrameAt.current = result.at;
    if (refreshView || angle === null) setCurrentAngle(definition?.preparation ? framePreparation?.knee ?? null : angle);
    const output = canvas.current;
    if (output) {
      output.width = result.width; output.height = result.height;
      const context = output.getContext("2d");
      if (context) {
        const focus = definition?.preparation ? [definition.preparation.shoulder, ...definition.landmarks, definition.preparation.heel, definition.preparation.foot] : undefined;
        // Patient view uses 3 semantic skeleton colors: gray (preparing), blue (ready to rehab), green (target reached).
        const displayStatus = developer
          ? feedbackStatus
          : feedbackStatus === "target-reached"
            ? "target-reached"
            : feedbackStatus === "ready"
              ? "ready"
              : "tracking-lost";
        drawPoseOverlay(context, (!developer || developerOverlay.current.skeleton) && trusted ? displayPoints : [], output.width, output.height, displayStatus, focus);
        if (developer && developerOverlay.current.angles && definition && trusted) {
          context.save(); context.strokeStyle = "#fbbf24"; context.lineWidth = 4;
          const chains = [definition.landmarks, ...(definition.preparation ? [[definition.preparation.shoulder, definition.landmarks[0], definition.landmarks[1]]] : [])];
          for (const chain of chains) {
            if (!chain.every(id => displayPoints[id])) continue;
            context.beginPath(); chain.forEach((id,index) => { const p = displayPoints[id]; if (index) context.lineTo(p.x * output.width, p.y * output.height); else context.moveTo(p.x * output.width, p.y * output.height); }); context.stroke();
          }
          context.restore();
        }
        if (developer && developerOverlay.current.ids && definition && trusted) {
          context.save(); context.font = "20px sans-serif"; context.fillStyle = "#fff"; context.strokeStyle = "#000"; context.lineWidth = 4;
          for (const id of [definition.preparation?.shoulder, ...definition.landmarks]) {
            if (id === undefined || !displayPoints[id]) continue;
            const point = displayPoints[id]; context.save(); context.translate(point.x * output.width, point.y * output.height); context.scale(-1, 1); context.strokeText(String(id), 0, 0); context.fillText(String(id), 0, 0); context.restore();
          }
          context.restore();
        }
        if (definition) {
          const workspace = video.current?.closest(".pose-session");
          const rect = video.current?.getBoundingClientRect();
          const header = workspace?.querySelector(".pose-session-header")?.getBoundingClientRect();
          const card = workspace?.querySelector(".pose-control-card")?.getBoundingClientRect();
          const scale = rect ? Math.min(rect.width / output.width, rect.height / output.height) : 1;
          const imageTop = rect ? rect.top + (rect.height - output.height * scale) / 2 : 0;
          const safeArea = { top: Math.max(0, header ? (header.bottom - imageTop) / scale : 0), bottom: Math.min(output.height, card ? (card.top - imageTop) / scale : output.height) };
          const shown = framePreparation;
          if (developer && developerOverlay.current.angles) drawMeasurementLabels(context, displayPoints, output.width, output.height, definition, trusted, shown, !(cycle.current?.movement.phase === "moving"), safeArea, inspectRequired && !confirmedChain.current);
          if (refreshView || shown?.knee === null || shown?.torso === null) {
            setPreparationView(previous => previous?.message === shown?.message && previous?.ready === shown?.ready && previous?.countdownRemaining === shown?.countdownRemaining && previous?.knee === shown?.knee && previous?.torso === shown?.torso ? previous : shown);
            lastViewAt.current = result.at;
          }
        }
      }
    }
    if (counting) {
      const count = cycle.current!.repetitions.length;
      setReps(count);
      setCorrectReps(cycle.current!.repetitions.filter(rep => poseEngine(definition!).correct({ ...rep, peakAngle: Number(rep.peakAngle.toFixed(2)) }, definition!)).length);
    }
  }
  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => { if (active.current) setSeconds(elapsedSeconds()); }, 250);
    const abandon = () => {
      active.current = false; cycle.current?.interrupt();
      if (!developer && slot.current && !frozen.current) navigator.sendBeacon(`/api/patient/training/sets/${slot.current.setId}/state`, new Blob([JSON.stringify({ action: "exit", elapsedSeconds: elapsedSeconds() })], { type: "application/json" }));
      closeCamera();
    };
    const visibility = () => { if (document.hidden) pauseLocally(); };
    window.addEventListener("pagehide", abandon); document.addEventListener("visibilitychange", visibility);
    return () => { abandon(); mounted.current = false; clearInterval(timer); window.removeEventListener("pagehide", abandon); document.removeEventListener("visibilitychange", visibility); closeCamera(); };
  }, [closeCamera, elapsedSeconds, pauseLocally, developer]);
  async function openCamera() {
    const unlockTask = audioSupported ? sound.player.unlock() : Promise.resolve();
    if (opening || stream.current) return;
    const attempt = ++generation.current; modelStats.current = { frames: 0, detected: 0 }; developerFrameAt.current = null; setDetectionRate(null); setDeveloperView(null); setOpening(true); setError("");
    try {
      if (!window.isSecureContext) throw new Error("CAMERA_HTTPS");
      if (!navigator.mediaDevices?.getUserMedia || !window.Worker || !window.OffscreenCanvas || !window.createImageBitmap) throw new Error("อุปกรณ์หรือ browser นี้ยังไม่รองรับกล้องและการตรวจท่า กรุณาอัปเดต browser");
      let expired = false;
      let permissionTimer: ReturnType<typeof setTimeout> | undefined;
      const permission = navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 540 } }, audio: false }).then(value => {
        if (expired) value.getTracks().forEach(track => track.stop());
        return value;
      });
      const acquired = await Promise.race([permission, new Promise<never>((_, reject) => {
        permissionTimer = setTimeout(() => { expired = true; reject(new Error("รอสิทธิ์กล้องนานเกินไป กรุณาอนุญาตกล้องแล้วลองใหม่")); }, 30000);
      })]).finally(() => clearTimeout(permissionTimer));
      if (!mounted.current || generation.current !== attempt) { acquired.getTracks().forEach(track => track.stop()); return; }
      stream.current = acquired; video.current!.srcObject = acquired; await video.current!.play();
      if (!mounted.current || generation.current !== attempt) return;
      setCamera(true);
      if (approvalAvailable && side) {
        const config = await request<{ criteria: PoseCriteria }>(developer ? `/api/developer/criteria?side=${side}` : `/api/patient/training/daily/${assignment.id}/recording?side=${side}`, "GET");
        if (!mounted.current || generation.current !== attempt) return;
        measurement.current = refreshMockCameraPolicy(config.criteria);
        setDefinition(measurement.current);
      }
      await runtimeDisposal.current;
      if (!mounted.current || generation.current !== attempt) return;
      runtime.current = openPoseRuntime(video.current!, result => { if (generation.current === attempt) frame(result); }, status => { if (!mounted.current || generation.current !== attempt) return; setModelStatus(status); if (status === "error") { pauseLocally(); setPanelCollapsed(false); setError("โหลดหรือประมวลผลการตรวจท่าไม่ได้ กรุณาปิดกล้องแล้วลองใหม่"); } }, selectedModel.current);
      acquired.getVideoTracks()[0].onended = closeCamera;
      sound.setPaused(false);
      if (audioSupported) {
        await Promise.race([unlockTask, new Promise(resolve => setTimeout(resolve, 250))]);
        if (!mounted.current || generation.current !== attempt) return;
        sound.playPressStartPrompt();
      }
    } catch (cause) {
      if (generation.current === attempt) { closeCamera(); if (mounted.current) setError(cause instanceof Error && cause.message === "CAMERA_HTTPS" ? "กล้องต้องใช้ HTTPS หรือ localhost บนมือถือ/iPad ให้เปิด URL HTTPS ที่เชื่อถือใบรับรองแล้ว" : cause instanceof DOMException && cause.name === "NotAllowedError" ? "ไม่ได้รับสิทธิ์กล้อง กรุณาอนุญาตกล้องใน browser" : cause instanceof DOMException && cause.name === "NotFoundError" ? "ไม่พบกล้อง กรุณาตรวจอุปกรณ์กล้อง" : cause instanceof DOMException && cause.name === "NotReadableError" ? "กล้องถูกใช้งานหรือเปิดไม่ได้ กรุณาปิดแอปอื่นที่ใช้กล้อง" : cause instanceof Error ? cause.message : "เปิดกล้องไม่ได้ กรุณาตรวจอุปกรณ์และลองใหม่"); }
    } finally { if (mounted.current) setOpening(false); }
  }
  async function changeModel(value: PoseModel) {
    if (!developer || active.current || pending.current || opening || value === selectedModel.current) return;
    pending.current = true; setBusy(true); sound.setPaused(true); sound.reset();
    const attempt = ++generation.current;
    const old = runtime.current; runtime.current = null;
    try {
      await (old?.dispose() ?? runtimeDisposal.current);
      if (!mounted.current || generation.current !== attempt) return;
      selectedModel.current = value; setModel(value); resetChain();
      trackingQuality.current.reset(); filters.image.reset(); filters.world.reset(); preparation.current = null;
      cycle.current?.interrupt(); overlay.current = null; modelStats.current = { frames: 0, detected: 0 }; developerFrameAt.current = null; setDeveloperView(null); setDetectionRate(null); setCurrentAngle(null); setPreparationView(null);
      if (stream.current && video.current) runtime.current = openPoseRuntime(video.current, result => { if (generation.current === attempt) frame(result); }, status => {
        if (!mounted.current || generation.current !== attempt) return;
        setModelStatus(status); if (status === "error") { pauseLocally(); setError("โหลดโมเดลไม่ได้ ตรวจไฟล์โมเดลแล้วลองเปิดกล้องใหม่"); }
      }, value);
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  async function toggle() {
    const unlockTask = audioSupported ? sound.player.unlock() : Promise.resolve();
    if (testToolsStopped.current || pending.current || frozen.current || summaryOpen.current) return;
    if (active.current) {
      pauseLocally(); pending.current = true; setBusy(true);
      try { if (!developer && slot.current) await request(`/api/patient/training/sets/${slot.current.setId}`, "PATCH", { action: "pause", elapsedSeconds: elapsedSeconds() }); }
      catch { if (mounted.current) setError("หยุดนับแล้ว แต่แจ้งสถานะพักไม่สำเร็จ ผลปัจจุบันยังอยู่"); }
      finally { pending.current = false; if (mounted.current) setBusy(false); }
      return;
    }
    if ((!simulated.current && (!camera || modelStatus !== "ready")) || !side) return;
    pending.current = true; setBusy(true); setError("");
    try {
      const result = await request<{ criteria: PoseCriteria }>(developer ? `/api/developer/criteria?side=${side}` : `/api/patient/training/daily/${assignment.id}/recording?side=${side}`, "GET");
      result.criteria = refreshMockCameraPolicy(result.criteria);
      if (criteria.current) criteria.current = refreshMockCameraPolicy(criteria.current);
      if (criteria.current && cameraCriteriaSignature(criteria.current) !== cameraCriteriaSignature(result.criteria)) throw new Error("เกณฑ์เปลี่ยนแล้ว กรุณาบันทึกหรือติดต่อทีมรักษา");
      criteria.current = result.criteria; cycle.current ??= poseEngine(result.criteria).createCounter(result.criteria); cycle.current.interrupt();
      setDefinition(result.criteria);
      if (!developer && !slot.current) {
        const allocated = await request<RecordingSlot>(`/api/patient/training/daily/${assignment.id}/recording`, "POST", { side });
        slot.current = allocated; savedBase.current = allocated.baseReps ?? 0;
        cycle.current.repetitions.length = 0;
        cycle.current.repetitions.push(...(allocated.repetitions ?? []));
        elapsed.current = (allocated.elapsedSeconds ?? 0) * 1000;
        setPlanSetNumber(allocated.setNumber); setReps(cycle.current.repetitions.length);
        setCorrectReps(cycle.current.repetitions.filter(rep => poseEngine(result.criteria).correct(rep, result.criteria)).length);
        setSeconds(allocated.elapsedSeconds ?? 0);
      }
      else if (!developer && slot.current) await request(`/api/patient/training/sets/${slot.current.setId}`, "PATCH", { action: "resume", elapsedSeconds: elapsedSeconds() });
      if (testToolsStopped.current || !mounted.current || document.hidden || (!simulated.current && !stream.current)) return;
      await Promise.race([unlockTask, new Promise(resolve => setTimeout(resolve, 250))]);
      if (testToolsStopped.current || !mounted.current || document.hidden || (!simulated.current && !stream.current)) return;
      setHasSlot(true);
      preparation.current = null;
      const resumedReps = cycle.current?.repetitions.length ?? 0;
      sound.reset(resumedReps, assignment.targetReps);
      sound.setPaused(false);
      if (audioSupported && resumedReps === 0) sound.playExerciseIntro();
      active.current = true; activeSince.current = monotonicNow(); setPaused(false); setRunning(true); setSideNotice("");
      if (!developer) setPanelCollapsed(true);
    } catch (cause) { if (mounted.current) { setPanelCollapsed(false); setError(cause instanceof Error ? cause.message : "เริ่มฝึกไม่ได้"); } }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  async function simulate() {
    if (!demo || !simulated.current || !active.current || simulationJob.current || !cycle.current || !criteria.current) return;
    simulationJob.current = true; setSimulating(true);
    const current = cycle.current;
    const job = simulationGeneration.current;
    try {
      const startAngle = (criteria.current.start.min + criteria.current.start.max) / 2;
      const targetAngle = (criteria.current.correctPeak.min + criteria.current.correctPeak.max) / 2;
      for (const angle of [startAngle, startAngle, startAngle, targetAngle, targetAngle, targetAngle, startAngle, startAngle, startAngle]) {
        if (!mounted.current || !active.current || cycle.current !== current || job !== simulationGeneration.current) break;
        current.sample(angle, Date.now(), 1);
        const count = current.repetitions.length; setReps(count);
        setCorrectReps(current.repetitions.filter(rep => poseEngine(criteria.current!).correct({ ...rep, peakAngle: Number(rep.peakAngle.toFixed(2)) }, criteria.current!)).length);
        await new Promise(resolve => setTimeout(resolve, 120));
      }
    } finally { simulationJob.current = false; if (mounted.current) setSimulating(false); }
  }
  async function save() {
    if (testToolsStopped.current || developer || pending.current || summaryOpen.current || !slot.current || !criteria.current) return;
    pauseLocally(); pending.current = true; setBusy(true); setError("");
    frozen.current ??= { side: side as Side, metricId: criteria.current.metricId, definitionVersion: criteria.current.definitionVersion, criteriaVersion: criteria.current.criteriaVersion, baseReps: savedBase.current, elapsedSeconds: elapsedSeconds(), repetitions: structuredClone(cycle.current?.repetitions || []) };
    setSaveUncertain(true);
    try {
      const result = await request<SavedSet>(`/api/patient/training/sets/${slot.current.setId}`, "POST", frozen.current);
      if (testToolsStopped.current || !mounted.current) return;
      savedBase.current = result.reps; frozen.current = null; setHasSlot(false); setSaveUncertain(false); summaryOpen.current = true; setSummary(result); setPlanSetNumber(result.setNumber); setPaused(false); setPanelCollapsed(false);
      if (result.setCompleted && (side === "left" || side === "right")) {
        setSideCounts(prev => ({ ...prev, [side]: Math.min(perSideTarget, Math.max(prev[side], result.setNumber)) }));
      }
      // Refreshing a completed camera route would replace its summary with the eligibility guard.
      dialog.current?.showModal();
    } catch { if (mounted.current) { setPanelCollapsed(false); setError("ยังยืนยันการบันทึกไม่ได้ ผลเซตยังอยู่ กรุณากดบันทึกเพื่อลองอีกครั้ง"); } }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  function continueAfterSave() {
    if (!summary || busy) return;
    dialog.current?.close(); summaryOpen.current = false;
    if (!summary.setCompleted) {
      setSummary(null); setHasSlot(true); setPaused(false); setPreparationView(null);
      // Saved prefix remains in memory. Resume requires a fresh user Start.
      sound.reset(summary.reps); sound.setPaused(true);
      return;
    }
    void discard(false, true);
  }
  async function viewProgress() {
    if (progressNavigating.current) return;
    progressNavigating.current = true; setBusy(true);
    const current = runtime.current;
    closeCamera();
    await current?.dispose();
    window.location.href = new URL(`/patient/progress/exercises/${assignment.id}#progress-results`, window.location.origin).href;
  }
  async function discard(exit: boolean, confirmed = false) {
    if (pending.current || frozen.current) return;
    if (slot.current && !confirmed) { pauseLocally(); setPendingDiscard(exit ? "exit" : "reset"); return; }
    pauseLocally(); pending.current = true; setBusy(true); setError("");
    try {
      if (!developer && slot.current && !summary) await request(`/api/patient/training/sets/${slot.current.setId}`, "PATCH", { action: exit ? "exit" : "restart", elapsedSeconds: elapsedSeconds() });
      const previewCriteria = criteria.current ?? measurement.current;
      slot.current = null; savedBase.current = 0; criteria.current = null; cycle.current = null; elapsed.current = 0; setHasSlot(false); setReps(0); setCorrectReps(0); setSeconds(0); setPaused(false); setSummary(null);
      // Reset the draft, retaining the live stream, loaded worker and preview config.
      measurement.current = exit ? null : previewCriteria; setDefinition(measurement.current); setCurrentAngle(null);
      overlay.current = null; setDebugView(null); setDeveloperView(null); developerFrameAt.current = null;
      preparation.current = null; setPreparationView(null); lastViewAt.current = -Infinity;
      resetChain();
      if (!exit) {
        sound.resetForNewSet(!!stream.current);
        if (audioSupported && stream.current) sound.playPressStartPrompt();
      }
      if (!exit && isBilateral && (side === "left" || side === "right")) {
        setPlanSetNumber(null);
        const currentDone = sideCounts[side];
        const otherSide: Side = side === "left" ? "right" : "left";
        if (currentDone >= perSideTarget && sideCounts[otherSide] < perSideTarget) {
          void chooseSide(otherSide);
          setSideNotice(`ข้าง${side === "left" ? "ซ้าย" : "ขวา"}ครบ ${perSideTarget} เซตแล้ว เปลี่ยนเป็นข้าง${otherSide === "left" ? "ซ้าย" : "ขวา"}อัตโนมัติ`);
        }
      } else if (!exit) {
        setPlanSetNumber(null);
      }
      if (exit) { closeCamera(); router.push(developer ? "/developer" : "/patient"); }
    } catch { setError("ยกเลิกเซตไม่สำเร็จ ผลที่ยังไม่บันทึกยังอยู่ กรุณาลองใหม่"); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  const activeSide: Side | "" = side === "left" || side === "right" ? side : "";
  const currentSideDone = activeSide ? sideCounts[activeSide] : 0;
  const displayedSetNumber = planSetNumber ?? (isBilateral && activeSide ? Math.min(perSideTarget, currentSideDone + 1) : Math.min(assignment.targetSets, (assignment.completedSets ?? 0) + 1));
  const displayedTargetSets = isBilateral ? perSideTarget : assignment.targetSets;
  const startDisabled = busy || saveUncertain || !!summary || (!running && (!approvalAvailable || (!simulation && (modelStatus !== "ready" || !camera)) || !side || (isBilateral && !!activeSide && sideCounts[activeSide] >= perSideTarget)));
  const canPickSide = isBilateral || !assignment.side || assignment.side === "none";
  const formatClock = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  const repPct = assignment.targetReps > 0 ? Math.min(100, Math.round((reps / assignment.targetReps) * 100)) : 0;
  const setTargetReached = assignment.targetReps > 0 && reps >= assignment.targetReps;
  const sessionState: "running" | "paused" | "ready" = running ? "running" : paused ? "paused" : "ready";
  const stateLabel = running ? (inspectRequired && !chainConfirmed ? "กำลังตรวจท่าเตรียม" : "กำลังฝึก") : paused ? "พักการฝึก" : "พร้อมเริ่ม";
  const statusLine = opening
    ? "กำลังเปิดกล้อง…"
    : modelStatus === "loading"
      ? "กำลังเตรียมระบบตรวจจับท่า…"
      : modelStatus === "error"
        ? "ระบบตรวจจับท่าไม่พร้อมใช้งาน"
        : running && tracking && tracking !== "พร้อมเริ่ม"
          ? tracking
          : !camera && !developer
            ? ""
            : modelStatus === "ready" && !running && !paused
              ? "กล้องพร้อมแล้ว กด \"เริ่ม\" เพื่อเริ่มนับอัตโนมัติ"
              : "";
  const showSecondary = Boolean(statusLine || sideNotice || !approvalAvailable || error || paused || developer);

  return <div className="pose-session" data-inspecting={inspectRequired && camera && !chainConfirmed}>
      <div className="pose-camera-stage"><div className="pose-camera-frame">
        <div className="camera-view pose-preview"><video ref={video} playsInline muted aria-label="ภาพกล้องสด" /><canvas ref={canvas} aria-hidden="true" /></div>
      </div></div>

      <header className="pose-session-header">
        <div className="pose-hud-left">
          <button
            type="button"
            className="pose-hud-btn is-icon-mobile"
            aria-label="ออก"
            title="กลับหน้าหลัก"
            disabled={busy || saveUncertain}
            onClick={() => discard(true)}
          >
            <ArrowLeft size={18} strokeWidth={2.2} aria-hidden="true" />
            <span>ออก</span>
          </button>
          <div className="pose-session-title">
            <h1>{assignment.exercise.name}</h1>
            <p>{activeSide ? `ข้าง${activeSide === "left" ? "ซ้าย" : "ขวา"} · ` : ""}เซต {displayedSetNumber} / {displayedTargetSets}</p>
          </div>
        </div>
        <div className="pose-session-tools">
          {camera && (
            <button
              type="button"
              className="pose-hud-btn is-camera-on"
              disabled={opening || busy || saveUncertain}
              onClick={closeCamera}
            >
              <CameraOff size={17} strokeWidth={2.1} aria-hidden="true" />
              <span>ปิดกล้อง</span>
            </button>
          )}
          <button
            type="button"
            className="pose-hud-btn is-icon-mobile"
            aria-label="รายละเอียดท่า"
            title="รายละเอียดท่า"
            disabled={busy || saveUncertain}
            onClick={async () => { if (running) await toggle(); details.current?.showModal(); }}
          >
            <Info size={18} strokeWidth={2.1} aria-hidden="true" />
            <span>รายละเอียดท่า</span>
          </button>
        </div>
      </header>

      {!camera && (
        <div className="pose-empty-stage">
          <div className="pose-empty-preview">
            <ExerciseMedia mediaKey={assignment.exercise.mediaKey} name={assignment.exercise.name} variant="card" />
            <span className="pose-empty-cam-badge" aria-hidden="true">
              <Camera size={18} strokeWidth={2.2} />
            </span>
          </div>
          <div className="pose-empty-copy">
            <strong>เตรียมพร้อมก่อนเปิดกล้อง</strong>
            <p>{assignment.exercise.view ? `มุมกล้อง: ${assignment.exercise.view} · ให้เห็นข้อต่อข้างที่ฝึกชัดเจน` : "วางอุปกรณ์ให้เห็นช่วงลำตัวและข้อต่อข้างที่ฝึกชัดเจน"}</p>
          </div>
          <button
            type="button"
            className="pose-empty-cta"
            disabled={opening || busy || saveUncertain}
            onClick={openCamera}
          >
            <Camera size={20} strokeWidth={2.2} aria-hidden="true" />
            <span>{opening ? "กำลังเปิดกล้อง…" : "เปิดกล้อง"}</span>
          </button>
        </div>
      )}

      {camera && !running && !paused && !summary && modelStatus === "ready" && (
        <aside className="pose-prestart-card" role="status" aria-live="polite" aria-label="คำแนะนำก่อนเริ่มฝึก">
          <span className="pose-hud-medallion is-emerald" aria-hidden="true">
            <Play size={16} strokeWidth={2.4} />
          </span>
          <div className="pose-hud-copy">
            <strong>กดปุ่ม &quot;เริ่ม&quot; ก่อน แล้วจึงจัดท่าเตรียม</strong>
            <p>เมื่อกดเริ่ม ระบบจะบอกวิธีจัดท่าและนับถอยหลังอัตโนมัติ</p>
          </div>
        </aside>
      )}
      {camera && lightingQuality === "glare" && !summary && !setTargetReached && (
        <aside className="pose-lighting-pill" role="status" aria-live="polite" aria-label="คำแนะนำแสงสว่าง">
          <Sun size={15} strokeWidth={2.2} aria-hidden="true" />
          <span>แสงจ้า / ย้อนแสง · ปรับภาพอัตโนมัติแล้ว (แนะนำหลบแสงหลังตัว)</span>
        </aside>
      )}
      {camera && running && !summary && setTargetReached && (
        <aside className="pose-goal-banner" role="status" aria-live="polite" aria-label="ครบจำนวนครั้งเป้าหมายแล้ว">
          <span className="pose-goal-seal" aria-hidden="true">
            <Check size={14} strokeWidth={3} />
          </span>
          <span>ครบเป้าหมาย {assignment.targetReps} ครั้งแล้ว · กดหยุดและบันทึกเซตได้เลย</span>
        </aside>
      )}
      {inspectRequired && camera && running && !summary && !chainConfirmed && !guideDismissed && (
        <aside className="pose-chain-check" aria-label="ตรวจท่าเตรียมอัตโนมัติ">
          <div className="pose-chain-pill-row">
            <span className="pose-hud-medallion is-amber" aria-hidden="true">
              <AlertTriangle size={16} strokeWidth={2.3} />
            </span>
            <span className="pose-chain-pill-text">
              {running ? (preparationView?.message && !developer && preparationView.message.includes("°") ? "นั่งบนเก้าอี้ให้มั่นคง หลังตรง และไม่โยกลำตัว" : preparationView?.message) || "กำลังตรวจท่าเตรียม · ให้เห็นสะโพก เข่า ข้อเท้า" : "กดเริ่ม แล้วนั่งเข้าท่าเตรียม"}
            </span>
            <div className="pose-chain-pill-actions">
              <button
                type="button"
                className="pose-chain-pill-btn"
                aria-expanded={guideExpanded}
                onClick={() => setGuideExpanded(v => !v)}
              >
                <span>วิธีจัดท่า</span>
                {guideExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="pose-chain-pill-btn is-icon"
                aria-label="ซ่อนคำแนะนำ"
                title="ซ่อนคำแนะนำ"
                onClick={() => setGuideDismissed(true)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
          {guideExpanded && (
            <p className="pose-chain-pill-tips">
              หันด้านข้างให้กล้อง ถอยห่างเล็กน้อยให้เห็นสะโพก เข่า และข้อเท้าข้างที่ฝึกชัดเจน แยกขาไม่ให้ซ้อนกัน ใช้แสงสม่ำเสมอ และจัดชายกางเกงไม่ให้บังข้อเท้า
            </p>
          )}
        </aside>
      )}
      {camera && running && !summary && (!inspectRequired || chainConfirmed) && modelStatus === "ready" && ((preparationView && (!preparationView.ready || preparationView.countdownRemaining !== undefined)) || trackingUnreliable || tracking === "ไม่พบร่างกาย / tracking ขาดหาย") && (
        <aside className="pose-tracking-card" data-ready={preparationView?.ready || false} role="alert" aria-live="polite" aria-label="คำแนะนำจัดตำแหน่งกล้อง">
          <span className={`pose-hud-medallion ${preparationView?.ready ? "is-emerald" : "is-amber"}`} aria-hidden="true">
            {preparationView?.ready ? <CheckCircle2 size={18} strokeWidth={2.4} /> : <AlertTriangle size={17} strokeWidth={2.3} />}
          </span>
          <div className="pose-hud-copy">
            <strong>
              {inspectRequired && chainConfirmed && trackingUnreliable
                ? (chainReason === "ankle-geometry" ? "ให้กล้องเห็นข้อเท้าข้างที่ฝึกชัดเจน" : "ตรวจจับข้างที่ฝึกไม่ชัด กรุณาจัดตำแหน่งใหม่")
                : (preparationView?.message && (!developer && preparationView.message.includes("°") ? "นั่งบนเก้าอี้ให้มั่นคง หลังตรง และไม่โยกลำตัว" : preparationView.message))
                  || (tracking === "จุดวัดไม่ชัดเจน กรุณาจัดกล้องใหม่" ? "จุดวัดไม่ชัดเจน" : "ไม่พบร่างกาย · กรุณาถอยห่างจากกล้องเล็กน้อย")}
            </strong>
            {developer && preparationView
              ? <p>เข่า {preparationView.knee === null ? "—" : `${Math.round(preparationView.knee)}°`} · ลำตัว {preparationView.torso === null ? "—" : `${Math.round(preparationView.torso)}°`}</p>
              : <p>ถอยห่างหรือปรับมุมกล้องให้เห็นข้อต่อข้างที่ฝึกครบและไม่ถูกบัง</p>}
            {developer && !preparationView && landmarkTracking.length > 0 && (
              <p className="pose-tracking-points">{landmarkTracking.map(label => `${label.name}: ${Math.round(label.confidence * 100)}% vis`).join(" · ")}</p>
            )}
          </div>
        </aside>
      )}
      <section className="pose-control-card" data-collapsed={panelCollapsed} aria-label="เมนูฝึก">
      <div
        className="pose-sheet-handle"
        onPointerDown={event => { dragStartY.current = event.clientY; }}
        onPointerUp={event => {
          if (dragStartY.current === null) return;
          const deltaY = event.clientY - dragStartY.current;
          dragStartY.current = null;
          if (deltaY > 36) setPanelCollapsed(true);
          else if (deltaY < -36) setPanelCollapsed(false);
        }}
        onPointerCancel={() => { dragStartY.current = null; }}
      >
        <div className="pose-sheet-status-group">
          <span className="pose-state-pill" data-state={sessionState}>
            <span className="pose-state-dot" aria-hidden="true" />
            <span>{stateLabel}</span>
          </span>
          {(seconds > 0 || running) && (
            <span className="pose-timer-chip" aria-label={`เวลาฝึก ${seconds} วินาที`}>
              <Clock size={14} aria-hidden="true" />
              <span>{formatClock(seconds)}</span>
            </span>
          )}
        </div>
        <span className="pose-sheet-grip" aria-hidden="true" />
        <div className="pose-sheet-utilities">
          {!panelCollapsed && (
            <button
              type="button"
              className="pose-icon-utility"
              aria-label="รีเซ็ตเซต"
              title="รีเซ็ตเซตนี้"
              disabled={busy || saveUncertain || (!hasSlot && reps === 0 && seconds === 0 && !paused)}
              onClick={() => discard(false)}
            >
              <RotateCcw size={16} strokeWidth={2.1} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="pose-sheet-toggle"
            aria-expanded={!panelCollapsed}
            aria-label={panelCollapsed ? "แสดงแผงควบคุม" : "ซ่อนแผงควบคุม"}
            title={panelCollapsed ? "แสดงแผงควบคุม" : "ซ่อนแผงควบคุม (หรือปัดลง)"}
            onClick={() => setPanelCollapsed(v => !v)}
          >
            {panelCollapsed ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
            <span>{panelCollapsed ? "แสดงแผง" : "ซ่อนแผง"}</span>
          </button>
        </div>
      </div>
      {panelCollapsed ? (
        <div className="pose-mini-bar">
          <div className="pose-mini-metrics">
            {activeSide && <span className="pose-mini-side">ข้าง{activeSide === "left" ? "ซ้าย" : "ขวา"}</span>}
            <span className="pose-mini-reps">{reps} / {assignment.targetReps} ครั้ง</span>
            <span className="pose-mini-time">{formatClock(seconds)}</span>
          </div>
          <div className="pose-mini-actions">
            <button
              type="button"
              className="pose-action-btn"
              data-tone={running ? "pause" : "primary"}
              disabled={startDisabled}
              onClick={toggle}
            >
              {running ? <Pause size={17} /> : <Play size={17} />}
              <span>{running ? "หยุด" : "เริ่ม"}</span>
            </button>
            {!developer && hasSlot && !running && (
              <button
                type="button"
                className="pose-action-btn"
                data-tone={setTargetReached ? "save-gold" : "save-partial"}
                disabled={busy || !!summary}
                onClick={save}
              >
                <Save size={17} />
                <span>บันทึก</span>
              </button>
            )}
          </div>
        </div>
      ) : (
      <>
      <div className="pose-session-metrics">
      {canPickSide ? (
        <div className="pose-side-control" role="group" aria-label="เลือกข้างที่ฝึก">
          <div className="pose-side-buttons">
            {(["left", "right"] as const).map(value => {
              const done = sideCounts[value];
              const sideComplete = isBilateral && done >= perSideTarget;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={side === value}
                  data-complete={sideComplete}
                  disabled={running || paused || hasSlot || busy || saveUncertain || sideComplete}
                  onClick={() => chooseSide(value)}
                >
                  <span className="side-btn-name">ข้าง{value === "left" ? "ซ้าย" : "ขวา"}</span>
                  {isBilateral && (
                    <span className="side-btn-progress">
                      {sideComplete ? <><Check size={12} strokeWidth={2.8} aria-hidden="true" />ครบแล้ว</> : `${done}/${perSideTarget} เซต`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="pose-side-static">
          <span>ข้างที่ฝึก</span>
          <strong className="pose-side-value">{side === "left" ? "ข้างซ้าย" : "ข้างขวา"}</strong>
        </div>
      )}
      <section className="camera-summary" aria-label="ตัวนับเซตปัจจุบัน">
        <div className="pose-kpi-tile" data-complete={setTargetReached}>
          <strong>{reps} / {assignment.targetReps}</strong>
          <p>ครั้งในเซตนี้</p>
          <div className="pose-kpi-bar" aria-hidden="true"><span style={{ width: `${repPct}%` }} /></div>
        </div>
        <div className="pose-kpi-tile" data-accent="emerald">
          <strong>{correctReps}</strong>
          <p>ทำถูกท่า{developer ? " (ทดสอบ)" : ""}</p>
        </div>
      </section>
      </div>
      {showSecondary && (
      <div className="pose-secondary-scroll">
        <div className="pose-session-status">
          {developer && <p className="pose-inline-status">มุมปัจจุบัน: {currentAngle === null ? "—" : `${currentAngle.toFixed(1)}°`}{definition && <> · เป้าหมาย {definition.correctPeak.min}–{definition.correctPeak.max}°</>} · {seconds} วินาที</p>}
          {statusLine && <p className="pose-inline-status" role="status">{statusLine}</p>}
          {sideNotice && <p className="pose-inline-status" data-tone="info" role="status">{sideNotice}</p>}
          {!approvalAvailable && <p className="pose-inline-status" data-tone="info">เกณฑ์ท่านี้ยังไม่ยืนยัน เปิดกล้องได้ แต่ยังไม่นับหรือบันทึกผล</p>}
          {error && <p className="pose-inline-status" data-tone="error" role="alert">{error}</p>}
        </div>
      {developer && <section className="developer-controls"><label>โมเดลทดสอบ <select value={model} disabled={running || busy || opening} onChange={event => void changeModel(event.target.value as PoseModel)}><option value="full">Full (ค่าเริ่มต้น)</option><option value="heavy">Heavy</option></select></label><LogoutButton /><DisplaySettings /><p>Developer · ผลอยู่ในหน่วยความจำ ไม่บันทึกลงฐานข้อมูล</p><p>กล้อง: {opening ? "loading" : camera ? "ready" : error ? "error" : "ยังไม่เปิด"} · model: {modelStatus} · ข้าง: {side || "ไม่มีข้อมูล"}</p><div className="action-row"><button type="button" className="command" disabled={running || paused || camera} onClick={() => chooseSide(side === "left" ? "right" : "left")}>เปลี่ยนข้าง</button><button type="button" className="command" onClick={() => discard(false, true)}>รีเซ็ตผลทดสอบ</button>{(["skeleton", "ids", "angles"] as const).map(key => <label key={key}><input type="checkbox" defaultChecked={key !== "ids"} onChange={event => { developerOverlay.current[key] = event.target.checked; }} />{key === "skeleton" ? "Skeleton" : key === "ids" ? "landmark ID" : "เส้น/มุม"}</label>)}</div>{debugEnabled && <><p>โมเดล {model} + RTMPose ({refinerState}) · แสง {lightingQuality} · อัตราพบ pose {detectionRate === null ? "ไม่มีข้อมูล" : `${(detectionRate * 100).toFixed(1)}%`} · guard {chainReason} · FPS {developerView?.fps?.toFixed(1) ?? "ไม่มีข้อมูล"} · inference {developerView?.inferenceMs?.toFixed(2) ?? "ไม่มีข้อมูล"} ms · peak รอบปัจจุบัน {developerView?.peak?.toFixed(2) ?? "ไม่มีข้อมูล"} · feedback engine: {developerView?.feedback ?? "ไม่มีข้อมูล"}</p><p>พิกัด raw image normalized: x/y 0–1, z ความลึกสัมพัทธ์; มุม image-2d ใช้ x×videoWidth, y×videoHeight, ไม่ใช้ z · เข่า hip–knee–ankle · ลำตัว shoulder–hip–knee</p><div className="table-scroll"><table><thead><tr><th>ID</th><th>x</th><th>y</th><th>z</th><th>visibility</th></tr></thead><tbody>{developerView?.points.map(({id,point}) => <tr key={id}><td>{id}</td>{[point?.x,point?.y,point?.z,point?.visibility].map((value,index)=><td key={index}>{value?.toFixed(4) ?? "ไม่มีข้อมูล"}</td>)}</tr>)}</tbody></table></div></>}</section>}
      {developer && <><button type="button" className="command" aria-expanded={debugEnabled} aria-controls="pose-test-debug" onClick={() => setDebugEnabled(value => !value)}>Debug ท่าทดสอบ</button>{debugEnabled && <section id="pose-test-debug" aria-label="Debug ท่าทดสอบ">
        {!camera || !definition ? <p>เปิดกล้องและเลือกข้างเพื่อดูข้อมูลสด</p> : <>
          <p>exercise: {definition.exerciseCode} · definition {definition.definitionVersion} / criteria {definition.criteriaVersion} · ข้าง {side}</p>
          <p>กล้อง {camera ? "เปิด" : "ปิด"} · model {modelStatus} · {running ? "เริ่มฝึกแล้ว" : paused ? "พัก" : "ยังไม่กดเริ่ม"} · acquisition {debugView?.trusted ? "ผ่าน" : "ไม่ผ่าน"}</p>
          <p>Raw เข่า {debugView?.rawKnee?.toFixed(3) ?? "ไม่มีข้อมูล"}° / ลำตัว {debugView?.rawTorso?.toFixed(3) ?? "ไม่มีข้อมูล"}° · Filtered ที่ engine ใช้ {debugView?.filteredKnee?.toFixed(3) ?? "ไม่มีข้อมูล"}° / {debugView?.filteredTorso?.toFixed(3) ?? "ไม่มีข้อมูล"}°</p>
          <p>หน้าจอปัดเศษเพื่อแสดงผลเท่านั้น ตรวจและนับจาก filtered แบบไม่ปัดเศษ รวมขอบ min/max</p>
          {debugView?.preparation?.checks.map(check => <p key={check.name}>{check.name}: {check.passed ? "ผ่าน" : "ไม่ผ่าน"} · {check.value?.toFixed(3) ?? "ไม่มีข้อมูล"}{check.min !== undefined ? ` / ≥${check.min}` : ""}{check.max !== undefined ? ` และ ≤${check.max}` : ""}</p>)}
          <p>รอบที่จบล่าสุด: {debugView?.lastCompleted ? `มุม ณ จุดเหยียดสุด ${debugView.lastCompleted.peak.toFixed(2)}° · ${debugView.lastCompleted.correct ? "ถูก" : "ไม่ถูก"} / เป้าหมาย ${definition.correctPeak.min}–${definition.correctPeak.max}°` : "ยังไม่มีรอบที่จบ ต้องเหยียดแล้วกลับครบก่อน"}</p>
          <p>Blockers: {debugView?.preparation?.blockers.join(" · ") || "ไม่มี"} · นับถอยหลัง {preparationView?.countdownRemaining ?? "ไม่มีข้อมูล"}</p>
          <p>เกณฑ์รุ่น {definition.criteriaVersion} · เข่า {currentAngle?.toFixed(1) ?? "ไม่มีข้อมูล"}° / เริ่ม {definition.start.min}–{definition.start.max}° · ออก {isKneeFlexion(definition) ? "≤" : "≥"}{definition.departureMin}° · กลับ {(definition.returned ?? definition.start).min}–{(definition.returned ?? definition.start).max}°</p>
          <p>ลำตัว {preparationView?.torso?.toFixed(1) ?? "ไม่มีข้อมูล"}° / {definition.preparation?.torsoThigh.min}–{definition.preparation?.torsoThigh.max}° · visibility ≥{definition.minVisibility}</p>
          <p>สถานะ: {!debugView?.preparation?.locked ? "รอจัดท่า" : debugView.counter?.state} · ท่าเตรียมนิ่ง {debugView?.preparation ? Math.round(debugView.preparation.stableMs) : "ไม่มีข้อมูล"}/{debugView?.preparation?.requiredMs ?? 400} ms · รอบนิ่ง {debugView?.counter ? Math.round(debugView.counter.stableMs) : "ไม่มีข้อมูล"}/{debugView?.counter?.requiredMs ?? definition.stableMs} ms</p>
          <p>ทิศทางข้างที่เลือก: {debugView?.preparation?.orientation ?? "ยังตรวจไม่ได้"} · ล็อกข้าง: {debugView?.preparation?.locked ? "ใช่" : "ยังไม่ยืนยัน"}</p>
          <p>เปรียบเทียบความลึก: {debugView?.preparation?.depth ?? "ไม่สามารถยืนยัน"} (ข้อมูลประกอบ ไม่บังคับผ่าน)</p>
          {definition.preparation?.singleSideOrientation && <p>ใช้ข้างที่เลือกเท่านั้น ไม่บังคับเห็นขาอีกข้าง · ค่า Δz เป็นข้อมูลประกอบ ไม่ใช้ยืนยันข้างใกล้กล้อง</p>}
          <p>heel→foot {debugView?.preparation?.direction.foot?.toFixed(3) ?? "ไม่มีข้อมูล"} · hip→knee {debugView?.preparation?.direction.thigh?.toFixed(3) ?? "ไม่มีข้อมูล"} / ≥{definition.preparation?.minDirection} · Δz hip {debugView?.preparation?.direction.hipDepth?.toFixed(3) ?? "ไม่มีข้อมูล"} · Δz knee {debugView?.preparation?.direction.kneeDepth?.toFixed(3) ?? "ไม่มีข้อมูล"} / &gt;{definition.preparation?.minDepthDelta}</p>
          <p>ท่าเตรียม: {debugView?.preparation?.reason ?? "รอข้อมูล"} · รอบ: {debugView?.counter?.reason ?? "รอข้อมูล"}</p>
          {debugView?.preparation?.postureAdvice && <p>คำแนะนำ: นั่งหลังตรงและวางต้นขาให้ได้ระดับ</p>}
          <p>{debugView?.preparation?.landmarks.map(point => `${landmarkLabel(point.index)}: ${Math.round(point.confidence * 100)}%`).join(" · ")}</p>
        </>}
      </section>}</>}
      {paused && <section className="pause-panel" aria-label="พักการฝึก"><h2>ตั้งค่าการแสดงผลและเสียง</h2><DisplaySettings /></section>}
      </div>
      )}
      <div className="pose-primary-actions" data-single={developer || undefined}>
        <button
          type="button"
          className="pose-action-btn"
          data-tone={running ? "pause" : "primary"}
          disabled={startDisabled}
          onClick={toggle}
        >
          {running ? <Pause size={20} strokeWidth={2.2} aria-hidden="true" /> : <Play size={20} strokeWidth={2.2} aria-hidden="true" />}
          <span>{running ? "หยุด" : "เริ่ม"}</span>
        </button>
        {!developer && (
          <button
            type="button"
            className="pose-action-btn"
            data-tone={!hasSlot ? "secondary" : setTargetReached ? "save-gold" : "save-partial"}
            disabled={busy || !hasSlot || !!summary}
            onClick={save}
          >
            <Save size={20} strokeWidth={2.1} aria-hidden="true" />
            <span>{busy ? "กำลังบันทึก…" : saveUncertain ? "ลองบันทึกอีกครั้ง" : "บันทึกเซต"}</span>
          </button>
        )}
      </div>
      {developer && demo && !cameraTest && <fieldset className="action-row demo-source" disabled={running || paused || hasSlot || busy || simulating || !!summary}><legend>แหล่งข้อมูล Demo</legend><label><input type="radio" name="demo-source" checked={!simulation} onChange={() => { setSimulation(false); simulated.current = false; }} />กล้องทดลอง</label><label><input type="radio" name="demo-source" checked={simulation} onChange={() => { setSimulation(true); simulated.current = true; }} />รอบจำลอง (ไม่ใช่ AI)</label></fieldset>}
        {developer && demo && !cameraTest && simulation && <button className="command" disabled={!running || busy || simulating} onClick={simulate}><Play size={18} />{simulating ? "กำลังจำลองรอบ" : "รอบจำลอง"}</button>}
      </>
      )}
      </section>
    {!developer && <SkeletonColorGuide />}
    <dialog
      ref={confirmation}
      className="app-dialog pose-confirm-dialog"
      aria-labelledby="pose-discard-title"
      onCancel={() => setPendingDiscard(null)}
      onClick={event => { if (event.target === event.currentTarget) setPendingDiscard(null); }}
    >
      <div className="pose-confirm-body">
        <span className="pose-confirm-medallion" aria-hidden="true">
          <AlertTriangle size={24} strokeWidth={2.2} />
        </span>
        <h2 id="pose-discard-title">{pendingDiscard === "exit" ? "ออกโดยไม่บันทึกเซตนี้?" : "รีเซ็ตเซตปัจจุบัน?"}</h2>
        <p>ผลของเซตที่ยังไม่บันทึกจะถูกล้างออก ส่วนผลเซตที่บันทึกไว้ก่อนหน้านี้จะยังคงอยู่เหมือนเดิม</p>
      </div>
      <div className="pose-confirm-actions">
        <button type="button" autoFocus className="pose-modal-btn is-secondary" onClick={() => setPendingDiscard(null)}>
          ยกเลิก
        </button>
        <button
          type="button"
          className="pose-modal-btn is-danger"
          onClick={() => { const exit = pendingDiscard === "exit"; setPendingDiscard(null); discard(exit, true); }}
        >
          {pendingDiscard === "exit" ? "ออกโดยไม่บันทึก" : "ยืนยันรีเซ็ต"}
        </button>
      </div>
    </dialog>
    <dialog
      ref={details}
      className="app-dialog pose-details-dialog"
      aria-labelledby="pose-details-title"
      onClick={event => { if (event.target === event.currentTarget) details.current?.close(); }}
    >
      <div className="pose-dialog-header">
        <div className="pose-dialog-heading">
          <h2 id="pose-details-title">{assignment.exercise.name}</h2>
          <p>{activeSide ? `ข้าง${activeSide === "left" ? "ซ้าย" : "ขวา"} · ` : ""}เซต {displayedSetNumber} / {displayedTargetSets} · เป้าหมาย {assignment.targetReps} ครั้ง</p>
        </div>
        <button type="button" className="pose-dialog-close" aria-label="ปิดรายละเอียด" onClick={() => details.current?.close()}>
          <X size={18} strokeWidth={2.3} aria-hidden="true" />
        </button>
      </div>
      <div className="pose-dialog-body">
        {!developer && (
          <section className="pose-dialog-card" aria-labelledby="pose-color-details-title">
            <h3 id="pose-color-details-title" className="pose-dialog-section-title">ความหมายของสีโครงร่าง</h3>
            <SkeletonColorLegend />
          </section>
        )}
        <div className="exercise-guide-page">
          <ExerciseInstructions code={assignment.exercise.code} name={assignment.exercise.name} mediaKey={assignment.exercise.mediaKey} tutorial={assignment.exercise.tutorial} instructions={assignment.instructions} targetSets={assignment.targetSets} targetReps={assignment.targetReps} />
        </div>
      </div>
      <div className="pose-dialog-footer">
        <button type="button" className="pose-modal-btn is-primary" onClick={() => details.current?.close()}>
          ปิดรายละเอียด
        </button>
      </div>
    </dialog>
    <dialog ref={dialog} className={`app-dialog ${savedSetDialogClass}`} aria-labelledby="saved-set-title" onClose={() => { summaryOpen.current = false; }} onCancel={event => { event.preventDefault(); if (summary?.dayCompleted || summary?.exerciseCompleted) { dialog.current?.close(); router.push("/patient"); } else continueAfterSave(); }}><SavedSetSummary summary={summary} targetReps={assignment.targetReps} targetSets={assignment.targetSets} resultHref={`/patient/progress/exercises/${assignment.id}#progress-results`} onContinue={continueAfterSave} onProgress={viewProgress} /></dialog>
  </div>;
}
