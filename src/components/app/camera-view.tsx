"use client";

import "./pose-camera.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, CameraOff, ChevronDown, ChevronUp, Clock, Info, Pause, Play, Plus, RotateCcw, Save, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { exercises, demoDate, type ExerciseId } from "@/lib/demo-data";
import { useDemo } from "./demo-provider";
import { PageHeading, EmptyState } from "./shell";
import { DisplaySettings } from "./display-settings";
import { ExerciseInstructions } from "./knee-exercise-guide";
import { ExerciseMedia } from "../ui/exercise-media";
import { trainingHref, type DailyTrainingItem } from "@/lib/training-types";

const formatClock = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;

export function CameraView({ id, resultOnly = false, assignment }: { id: string; resultOnly?: boolean; assignment?: DailyTrainingItem }) {
  const router = useRouter();
  const { dailyPlans, sets, saveSet } = useDemo();
  const plan = assignment
    ? { selected_side: assignment.side, target_sets: assignment.targetSets, target_reps_per_set: assignment.targetReps }
    : dailyPlans["1"].find(p => p.exercise_id === id);
  const exercise = assignment
    ? {
        id,
        name: assignment.exercise.name,
        view: assignment.exercise.view || "จัดวางอุปกรณ์ให้เห็นช่วงการเคลื่อนไหวชัดเจน",
        side: assignment.exercise.supportsSide,
        mediaKey: assignment.exercise.mediaKey,
        tutorial: assignment.exercise.tutorial,
        instructions: assignment.instructions,
      }
    : (() => {
        const found = exercises.find(e => e.id === id)!;
        return {
          id,
          name: found.name,
          view: found.view,
          side: found.side,
          mediaKey: null as string | null,
          tutorial: null as string | null,
          instructions: null as string | null,
        };
      })();

  const [verifiedSaved, setVerifiedSaved] = useState(assignment?.savedSets);
  const saved = verifiedSaved ?? sets.filter(s => s.patient_id === "1" && s.exercise_id === id && s.local_date === demoDate).length;
  const [running, setRunning] = useState(false);
  const [reps, setReps] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [camera, setCamera] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [draftSaved, setDraftSaved] = useState(false);
  const [paused, setPaused] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [side, setSide] = useState<"left" | "right" | "">(() => {
    if (plan?.selected_side === "left" || plan?.selected_side === "right") return plan.selected_side;
    return exercise.side ? "left" : "";
  });
  const [starting, setStarting] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeRef = useRef(true);
  const generation = useRef(0);
  const savedRef = useRef(false);
  const sessionRef = useRef("");
  const dragStartY = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const detailsRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      streamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);

  async function openCamera() {
    setError("");
    setOpening(true);
    const attempt = ++generation.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("unavailable");
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      if (!activeRef.current || attempt !== generation.current) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      streamRef.current?.getTracks().forEach(t => t.stop());
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamera(true);
    } catch {
      streamRef.current?.getTracks().forEach(t => t.stop());
      setCamera(false);
      if (activeRef.current) setError("เปิดกล้องไม่ได้ กรุณาตรวจสิทธิ์กล้องและลองอีกครั้ง");
    } finally {
      if (activeRef.current) setOpening(false);
    }
  }

  function stopCamera() {
    generation.current++;
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    setCamera(false);
  }

  function exitCamera() {
    stopCamera();
    router.push("/patient");
  }

  function saveDemo() {
    if (assignment || !plan || savedRef.current || saved >= plan.target_sets) return;
    savedRef.current = true;
    setDraftSaved(true);
    setRunning(false);
    if (!sessionRef.current) sessionRef.current = crypto.randomUUID();
    saveSet(
      {
        id: crypto.randomUUID(),
        patient_id: "1",
        exercise_id: id as ExerciseId,
        local_date: demoDate,
        session_id: sessionRef.current,
        target_reps: plan.target_reps_per_set,
        reps,
        elapsed_seconds: seconds,
      },
      plan.target_sets,
    );
    dialogRef.current?.showModal();
  }

  async function toggleTraining() {
    if (running) {
      setRunning(false);
      setPaused(true);
      return;
    }
    if (starting) return;
    if (assignment && exercise.side && !side) {
      setError("กรุณาเลือกข้างที่ฝึก");
      return;
    }
    setStarting(true);
    setError("");
    try {
      if (assignment) {
        const response = await fetch(`/api/patient/training/daily/${assignment.id}`, { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "ไม่สามารถเริ่มฝึกได้");
        if (result.assignment.targetSets !== assignment.targetSets || result.assignment.targetReps !== assignment.targetReps) {
          throw new Error("เป้าหมายเปลี่ยนแล้ว กรุณาเปิดแผนวันนี้ใหม่");
        }
        setVerifiedSaved(result.assignment.savedSets);
      }
      setPaused(false);
      setRunning(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ไม่สามารถเริ่มฝึกได้");
    } finally {
      setStarting(false);
    }
  }

  function resetSet() {
    setRunning(false);
    setPaused(false);
    setReps(0);
    setSeconds(0);
  }

  if (!plan) {
    return (
      <>
        <PageHeading title={exercise.name} back="/patient" />
        <EmptyState title="ท่านี้ยังไม่ได้อยู่ในแผนฝึก">
          <Link className="command" href="/patient/plan">ดูแผนฝึก</Link>
        </EmptyState>
      </>
    );
  }

  if (resultOnly) {
    return (
      <>
        <PageHeading title="ผลการฝึก" back="/patient" />
        <section className="summary-band">
          <div><strong>{saved} / {plan.target_sets}</strong><p>เซตที่บันทึก</p></div>
          {!assignment && (
            <div>
              <strong>{sets.filter(s => s.patient_id === "1" && s.exercise_id === id && s.local_date === demoDate).reduce((sum, s) => sum + s.reps, 0)}</strong>
              <p>จำนวนครั้งรวม</p>
            </div>
          )}
        </section>
        <div className="action-row">
          <Link className="command primary" href={assignment ? trainingHref(assignment, "camera") : `/patient/exercises/${id}/camera`}>กลับไปฝึก</Link>
          <Link className="command" href="/patient/exercises">ดูแผนวันนี้</Link>
        </div>
      </>
    );
  }

  const canSwitchSide = exercise.side && (!assignment?.side || assignment.side === "both");
  const isSelfPractice = Boolean(assignment);
  const stateType = running ? "running" : paused ? "paused" : "self";
  const stateText = running ? "กำลังฝึกด้วยตนเอง" : paused ? "พักการฝึก" : "โหมดฝึกด้วยตนเอง";

  return (
    <div className="pose-session">
      <div className="pose-camera-stage">
        <div className="pose-camera-frame">
          <div className="camera-view pose-preview">
            <video ref={videoRef} playsInline muted aria-label="ภาพกล้องสด" />
          </div>
        </div>
      </div>

      <header className="pose-session-header">
        <div className="pose-hud-left">
          <button
            type="button"
            className="pose-hud-btn is-icon-mobile"
            aria-label="ออก"
            title="กลับหน้ารายการฝึก"
            onClick={exitCamera}
          >
            <ArrowLeft size={18} strokeWidth={2.2} aria-hidden="true" />
            <span>ออก</span>
          </button>
          <div className="pose-session-title">
            <h1>{exercise.name}</h1>
            <p>
              {side ? `ข้าง${side === "left" ? "ซ้าย" : "ขวา"} · ` : ""}
              เป้า {plan.target_reps_per_set} ครั้ง · {plan.target_sets} เซต
            </p>
          </div>
        </div>
        <div className="pose-session-tools">
          {camera && (
            <button
              type="button"
              className="pose-hud-btn is-camera-on"
              disabled={opening}
              onClick={stopCamera}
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
            onClick={() => {
              if (running) {
                setRunning(false);
                setPaused(true);
              }
              detailsRef.current?.showModal();
            }}
          >
            <Info size={18} strokeWidth={2.1} aria-hidden="true" />
            <span>รายละเอียดท่า</span>
          </button>
        </div>
      </header>

      {!camera && (
        <div className="pose-empty-stage">
          <div className="pose-empty-preview">
            <ExerciseMedia mediaKey={exercise.mediaKey} name={exercise.name} variant="card" />
            <span className="pose-empty-cam-badge" aria-hidden="true">
              <Camera size={18} strokeWidth={2.2} />
            </span>
          </div>
          <div className="pose-empty-copy">
            <strong>โหมดฝึกด้วยตนเองพร้อมกระจกกล้อง</strong>
            <p>{exercise.view}</p>
          </div>
          <button
            type="button"
            className="pose-empty-cta"
            disabled={opening}
            onClick={openCamera}
          >
            <Camera size={20} strokeWidth={2.2} aria-hidden="true" />
            <span>{opening ? "กำลังเปิดกล้อง…" : "เปิดกล้อง"}</span>
          </button>
        </div>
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
            <span className="pose-state-pill" data-state={stateType}>
              <span className="pose-state-dot" aria-hidden="true" />
              <span>{stateText}</span>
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
                title="เริ่มจับเวลาใหม่"
                disabled={draftSaved || (seconds === 0 && reps === 0 && !paused)}
                onClick={resetSet}
              >
                <RotateCcw size={16} strokeWidth={2.1} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="pose-sheet-toggle"
              aria-expanded={!panelCollapsed}
              aria-label={panelCollapsed ? "แสดงแผงควบคุม" : "ซ่อนแผงควบคุม"}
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
              {side && <span className="pose-mini-side">ข้าง{side === "left" ? "ซ้าย" : "ขวา"}</span>}
              <span className="pose-mini-reps">{formatClock(seconds)}</span>
              <span className="pose-mini-time">เป้า {plan.target_reps_per_set} ครั้ง</span>
            </div>
            <div className="pose-mini-actions">
              <button
                type="button"
                className="pose-action-btn"
                data-tone={running ? "pause" : "primary"}
                disabled={starting || draftSaved}
                onClick={toggleTraining}
              >
                {running ? <Pause size={17} /> : <Play size={17} />}
                <span>{running ? "หยุด" : "เริ่ม"}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="pose-session-metrics" data-single-column={!exercise.side || undefined}>
              {exercise.side && (
                canSwitchSide ? (
                  <div className="pose-side-control" role="group" aria-label="เลือกข้างที่ฝึก">
                    <div className="pose-side-buttons">
                      {(["left", "right"] as const).map(value => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={side === value}
                          disabled={running}
                          onClick={() => setSide(value)}
                        >
                          <span className="side-btn-name">ข้าง{value === "left" ? "ซ้าย" : "ขวา"}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="pose-side-static">
                    <span>ข้างที่ฝึก</span>
                    <strong className="pose-side-value">{side === "left" ? "ข้างซ้าย" : "ข้างขวา"}</strong>
                  </div>
                )
              )}
              <section className="camera-summary" aria-label="เป้าหมายและเวลาฝึก">
                <div className="pose-kpi-tile">
                  <strong>{isSelfPractice ? `${plan.target_reps_per_set} ครั้ง` : `${reps} / ${plan.target_reps_per_set}`}</strong>
                  <p>{isSelfPractice ? `เป้าหมาย (${plan.target_sets} เซต)` : "ครั้งในเซตนี้"}</p>
                </div>
                <div className="pose-kpi-tile" data-accent="emerald">
                  <strong>{formatClock(seconds)}</strong>
                  <p>เวลาฝึก</p>
                </div>
              </section>
            </div>

            <div className="pose-secondary-scroll">
              <div className="pose-session-status">
                <p className="pose-inline-status" data-tone="info" role="status">
                  {isSelfPractice
                    ? "ระบบ AI ตรวจจับท่านี้กำลังพัฒนา คุณสามารถเปิดกล้องดูท่าทางและจับเวลาฝึกด้วยตนเองได้ (ยังไม่บันทึกผลอัตโนมัติ)"
                    : "โหมดฝึกตัวอย่าง · ยังไม่มีการตรวจจับท่าทางด้วย AI"}
                </p>
                {error && <p className="pose-inline-status" data-tone="error" role="alert">{error}</p>}
              </div>
              {paused && !draftSaved && (
                <section className="pause-panel" aria-label="พักการฝึก">
                  <h2>ตั้งค่าการแสดงผลและเสียง</h2>
                  <DisplaySettings />
                </section>
              )}
            </div>

            {isSelfPractice ? (
              <div className="pose-primary-actions" data-single="true">
                <button
                  type="button"
                  className="pose-action-btn"
                  data-tone={running ? "pause" : "primary"}
                  disabled={starting}
                  onClick={toggleTraining}
                >
                  {running ? <Pause size={20} strokeWidth={2.2} aria-hidden="true" /> : <Play size={20} strokeWidth={2.2} aria-hidden="true" />}
                  <span>{starting ? "กำลังเตรียม…" : running ? "หยุดจับเวลา" : seconds > 0 ? "จับเวลาต่อ" : "เริ่มจับเวลาฝึก"}</span>
                </button>
              </div>
            ) : (
              <div className="pose-primary-actions">
                <button
                  type="button"
                  className="pose-action-btn"
                  data-tone={running ? "pause" : "primary"}
                  disabled={starting || saved >= plan.target_sets || draftSaved}
                  onClick={toggleTraining}
                >
                  {running ? <Pause size={20} /> : <Play size={20} />}
                  <span>{running ? "หยุด" : "เริ่ม"}</span>
                </button>
                <button
                  type="button"
                  className="pose-action-btn"
                  data-tone="secondary"
                  disabled={!running || reps >= plan.target_reps_per_set}
                  onClick={() => setReps(n => n + 1)}
                >
                  <Plus size={18} />
                  <span>เพิ่มครั้ง ({reps})</span>
                </button>
                <button
                  type="button"
                  className="pose-action-btn"
                  data-tone="primary"
                  disabled={saved >= plan.target_sets || draftSaved}
                  onClick={saveDemo}
                  style={{ gridColumn: "1 / -1" }}
                >
                  <Save size={18} />
                  <span>บันทึกเซตตัวอย่าง</span>
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <dialog ref={detailsRef} className="app-dialog pose-details-dialog" aria-labelledby="camera-details-title">
        <div className="pose-dialog-header">
          <h2 id="camera-details-title">{exercise.name}</h2>
          <button type="button" className="pose-dialog-close" aria-label="ปิดรายละเอียด" onClick={() => detailsRef.current?.close()}>
            <X size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
        <div className="pose-dialog-body">
          <div className="exercise-guide-page">
            <ExerciseInstructions
              code={id}
              name={exercise.name}
              mediaKey={exercise.mediaKey}
              tutorial={exercise.tutorial}
              instructions={exercise.instructions}
              targetSets={plan.target_sets}
              targetReps={plan.target_reps_per_set}
            />
          </div>
          <button type="button" className="command pose-dialog-footer-btn" onClick={() => detailsRef.current?.close()}>ปิดรายละเอียด</button>
        </div>
      </dialog>

      <dialog ref={dialogRef} className="app-dialog">
        <h2>บันทึกเซตตัวอย่างแล้ว</h2>
        <p>{reps} / {plan.target_reps_per_set} ครั้ง · {formatClock(seconds)}</p>
        <p>{saved} / {plan.target_sets} เซตที่บันทึก</p>
        <div className="action-row">
          {saved < plan.target_sets && (
            <button
              type="button"
              className="command primary"
              onClick={() => {
                savedRef.current = false;
                setDraftSaved(false);
                setPaused(false);
                setReps(0);
                setSeconds(0);
                dialogRef.current?.close();
              }}
            >
              เซตถัดไป
            </button>
          )}
          <Link className="command" href={`/patient/progress/${id}`}>ดูความก้าวหน้า</Link>
          <Link className="command" href="/patient">กลับหน้าหลัก</Link>
        </div>
        <button type="button" className="command" onClick={() => dialogRef.current?.close()}>ปิด</button>
      </dialog>
    </div>
  );
}
