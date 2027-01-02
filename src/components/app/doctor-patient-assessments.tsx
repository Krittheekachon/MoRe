"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Clock,
  Info,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Timer,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { staffPatientData } from "@/lib/doctor-service";
import { DoctorPatientHeader } from "./doctor-patient-header";
import styles from "./doctor-clinical.module.css";

type PatientData = Awaited<ReturnType<typeof staffPatientData>>;

const EXERCISE_CLINICAL_META: Record<
  string,
  { moduleNum: number; nameTh: string; nameEn: string }
> = {
  "seated-trunk": { moduleNum: 1, nameTh: "บริหารลำตัวขณะนั่ง", nameEn: "Seated Trunk Exercise" },
  "ankle-pump": { moduleNum: 1, nameTh: "กระดกข้อเท้า", nameEn: "Ankle Pumping" },
  "seated-leg-raise": { moduleNum: 2, nameTh: "ยกขาขณะนั่ง", nameEn: "Seated Leg Raise" },
  "sit-to-stand": { moduleNum: 2, nameTh: "ลุกยืนจากท่านั่ง", nameEn: "Sit to Stand" },
  bridging: { moduleNum: 2, nameTh: "ยกสะโพก", nameEn: "Bridging" },
  "demo-knee-extension": { moduleNum: 2, nameTh: "นั่งเหยียดขา (DEMO)", nameEn: "Demo Knee Extension" },
};

const PHASE_LABELS: Record<string, string> = {
  peak: "จุดเหยียดสุด (ไม่ถึงช่วงมุมเป้าหมาย)",
  torso: "มุมลำตัว (เอนตัวเกินเกณฑ์)",
  start: "ท่าเริ่มต้น (มุมเริ่มไม่ตรงเกณฑ์)",
  departure: "จังหวะออกตัว",
  return: "จังหวะกลับท่าเริ่มต้น",
  setup: "ตำแหน่งกล้อง",
};

const EXERCISE_SORT_ORDER = ["seated-trunk", "ankle-pump", "seated-leg-raise", "sit-to-stand", "bridging"];

function formatThaiDateShort(dateStr: string | null): string {
  if (!dateStr) return "-";
  const date = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    calendar: "buddhist",
    timeZone: "Asia/Bangkok",
  }).format(date);
}

function formatAxisDate(dateStr: string): string {
  const date = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Bangkok",
  }).format(date);
}

function formatHourMinute(iso: string): string | null {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find(p => p.type === "hour")?.value;
  const minute = parts.find(p => p.type === "minute")?.value;
  return hour && minute ? `${hour}:${minute} น.` : null;
}

function formatDurationThai(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds < 0) return "-";
  const secs = Math.round(totalSeconds);
  if (secs < 60) return `${secs} วินาที`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem > 0 ? `${mins} นาที ${rem} วิ` : `${mins} นาที`;
}

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function diffIsoDays(laterDate: string, earlierDate: string): number {
  const a = new Date(`${laterDate}T00:00:00Z`).getTime();
  const b = new Date(`${earlierDate}T00:00:00Z`).getTime();
  return Math.round((a - b) / 86400000);
}

function accuracyLevel(pct: number): "good" | "warn" | "danger" {
  if (pct >= 80) return "good";
  if (pct >= 60) return "warn";
  return "danger";
}

function accuracyLabelTh(pct: number): string {
  if (pct >= 80) return "เกณฑ์ดีเยี่ยม";
  if (pct >= 60) return "ควรติดตามต่อเนื่อง";
  return "ควรทบทวนท่าฝึก";
}

export function DoctorPatientAssessmentHistoryView({ data }: { data: PatientData }) {
  const { profile, sessions, plan, today, dailyAdherence } = data;

  // Map daily adherence by date for true plan completion metrics
  const adherenceByDate = useMemo(() => {
    const map = new Map<
      string,
      { requiredSets: number; completedSets: number; completedExercises: number; totalExercises: number; dayComplete: boolean }
    >();
    for (const row of dailyAdherence) {
      const current = map.get(row.date) ?? {
        requiredSets: 0,
        completedSets: 0,
        completedExercises: 0,
        totalExercises: 0,
        dayComplete: false,
      };
      current.requiredSets += row.requiredSets;
      current.completedSets += Math.min(row.completedSets, row.requiredSets);
      current.totalExercises += 1;
      if (row.completed) current.completedExercises += 1;
      map.set(row.date, current);
    }
    for (const entry of map.values()) {
      entry.dayComplete = entry.requiredSets > 0 && entry.completedSets >= entry.requiredSets;
    }
    return map;
  }, [dailyAdherence]);

  // Extract patient's prescribed Knee Flexion target band (0° = straight) if available in plan criteria
  const kneeTargetRange = useMemo(() => {
    const kneeItem = plan?.items.find(
      item =>
        (item.exercise.code === "seated-leg-raise" || item.exercise.code === "demo-knee-extension") &&
        item.criteria?.length,
    );
    const view = kneeItem?.criteria?.[0];
    if (!view) return null;
    return { min: view.peak.min, max: view.peak.max };
  }, [plan]);

  // Group sessions by date into chronological rounds (newest first for display)
  const rounds = useMemo(() => {
    const map = new Map<string, typeof sessions>();
    for (const s of sessions) {
      const list = map.get(s.date) ?? [];
      list.push(s);
      map.set(s.date, list);
    }

    const sortedDatesAsc = Array.from(map.keys()).sort();
    const list = sortedDatesAsc.map((dateStr, idx) => {
      const daySessions = map.get(dateStr)!;
      let earliestStartMs = Infinity;
      let latestEndMs = -Infinity;
      let elapsedSum = 0;
      let hasElapsed = false;
      let savedSetsCount = 0;
      let actualReps = 0;
      let correctReps = 0;
      const exerciseCodes = new Set<string>();
      const kneeLeftPeaks: number[] = [];
      const kneeRightPeaks: number[] = [];
      const kneeLeftExcursions: number[] = [];
      const kneeRightExcursions: number[] = [];

      for (const s of daySessions) {
        exerciseCodes.add(s.code);
        const sStart = Date.parse(s.startedAt);
        if (Number.isFinite(sStart) && sStart < earliestStartMs) earliestStartMs = sStart;
        for (const set of s.sets) {
          savedSetsCount += 1;
          actualReps += set.repetitions.length;
          if (typeof set.elapsed === "number" && Number.isFinite(set.elapsed)) {
            elapsedSum += set.elapsed;
            hasElapsed = true;
          }
          if (set.savedAt) {
            const ms = Date.parse(set.savedAt);
            if (Number.isFinite(ms) && ms > latestEndMs) latestEndMs = ms;
          }
          for (const rep of set.repetitions) {
            if (rep.correct) correctReps += 1;
            for (const m of rep.metrics) {
              if (m.angleConvention === "knee-flexion" && Number.isFinite(m.peak)) {
                const side = m.side ?? rep.side;
                if (side === "left") {
                  kneeLeftPeaks.push(m.peak);
                  if (m.excursion !== null && Number.isFinite(m.excursion)) kneeLeftExcursions.push(m.excursion);
                } else if (side === "right") {
                  kneeRightPeaks.push(m.peak);
                  if (m.excursion !== null && Number.isFinite(m.excursion)) kneeRightExcursions.push(m.excursion);
                }
              }
            }
          }
        }
      }

      const avg = (arr: number[]) =>
        arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null;

      const adh = adherenceByDate.get(dateStr);
      const accuracy = actualReps > 0 ? Math.round((correctReps / actualReps) * 100) : 0;

      return {
        roundNumber: idx + 1,
        date: dateStr,
        sessions: daySessions,
        representativeSessionId: daySessions[0].id,
        startedAt: Number.isFinite(earliestStartMs) ? new Date(earliestStartMs).toISOString() : null,
        endedAt: Number.isFinite(latestEndMs) ? new Date(latestEndMs).toISOString() : null,
        totalElapsedSeconds: hasElapsed ? elapsedSum : null,
        savedSetsCount,
        requiredSets: adh?.requiredSets ?? savedSetsCount,
        completedSets: adh?.completedSets ?? savedSetsCount,
        dayComplete: adh?.dayComplete ?? false,
        actualReps,
        correctReps,
        accuracy,
        exerciseCodes: Array.from(exerciseCodes),
        kneeLeftAvg: avg(kneeLeftPeaks),
        kneeLeftBest: kneeLeftPeaks.length ? Number(Math.min(...kneeLeftPeaks).toFixed(1)) : null,
        kneeRightAvg: avg(kneeRightPeaks),
        kneeRightBest: kneeRightPeaks.length ? Number(Math.min(...kneeRightPeaks).toFixed(1)) : null,
        kneeLeftExcursionAvg: avg(kneeLeftExcursions),
        kneeRightExcursionAvg: avg(kneeRightExcursions),
      };
    });

    return list.reverse();
  }, [sessions, adherenceByDate]);

  const allDatesAsc = useMemo(() => rounds.map(r => r.date).sort(), [rounds]);
  const defaultStartDate = allDatesAsc[0] ?? "";
  const defaultEndDate = allDatesAsc[allDatesAsc.length - 1] ?? "";

  const [preset, setPreset] = useState<"7d" | "30d" | "all" | "custom">("all");
  const [startDateFilter, setStartDateFilter] = useState(defaultStartDate);
  const [endDateFilter, setEndDateFilter] = useState(defaultEndDate);
  const [selectedModule, setSelectedModule] = useState<"all" | "1" | "2">("all");
  const [chartTab, setChartTab] = useState<"reps" | "rom" | "excursion" | "diagnostics">("reps");
  const [chartExerciseFilter, setChartExerciseFilter] = useState<string>("all");
  const [romHover, setRomHover] = useState<string | null>(null);

  const startDateInputRef = useRef<HTMLInputElement>(null);
  const endDateInputRef = useRef<HTMLInputElement>(null);

  function applyPreset(next: "7d" | "30d" | "all") {
    setPreset(next);
    if (next === "all") {
      setStartDateFilter(defaultStartDate);
      setEndDateFilter(defaultEndDate);
      return;
    }
    const anchor = defaultEndDate && defaultEndDate > today ? defaultEndDate : today;
    const daysBack = next === "7d" ? 6 : 29;
    setStartDateFilter(shiftIsoDate(anchor, -daysBack));
    setEndDateFilter(anchor);
  }

  const filteredRounds = useMemo(() => {
    return rounds.filter(r => {
      if (startDateFilter && r.date < startDateFilter) return false;
      if (endDateFilter && r.date > endDateFilter) return false;
      if (selectedModule !== "all") {
        const modNum = Number(selectedModule);
        const matches = r.sessions.some(s => (EXERCISE_CLINICAL_META[s.code]?.moduleNum ?? 1) === modNum);
        if (!matches) return false;
      }
      return true;
    });
  }, [rounds, startDateFilter, endDateFilter, selectedModule]);

  // Period KPI summary (including Latest Knee ROM for clinical actionability)
  const periodStats = useMemo(() => {
    let totalReps = 0;
    let totalCorrect = 0;
    let totalRequiredSets = 0;
    let totalCompletedSets = 0;
    let completedDays = 0;
    let latestKneeBest: number | null = null;
    let latestKneeAvg: number | null = null;
    let latestKneeExcursion: number | null = null;
    let latestKneeDate: string | null = null;

    for (const r of filteredRounds) {
      totalReps += r.actualReps;
      totalCorrect += r.correctReps;
      totalRequiredSets += r.requiredSets;
      totalCompletedSets += r.completedSets;
      if (r.dayComplete) completedDays += 1;

      if (latestKneeDate === null && (r.kneeLeftAvg !== null || r.kneeRightAvg !== null)) {
        latestKneeDate = r.date;
        const bests = [r.kneeLeftBest, r.kneeRightBest].filter((v): v is number => v !== null);
        const avgs = [r.kneeLeftAvg, r.kneeRightAvg].filter((v): v is number => v !== null);
        const excs = [r.kneeLeftExcursionAvg, r.kneeRightExcursionAvg].filter((v): v is number => v !== null);
        latestKneeBest = bests.length ? Math.min(...bests) : null;
        latestKneeAvg = avgs.length ? Number((avgs.reduce((a, b) => a + b, 0) / avgs.length).toFixed(1)) : null;
        latestKneeExcursion = excs.length ? Number((excs.reduce((a, b) => a + b, 0) / excs.length).toFixed(1)) : null;
      }
    }

    const overallAccuracy = totalReps > 0 ? Math.round((totalCorrect / totalReps) * 100) : null;
    const adherencePct =
      totalRequiredSets > 0 ? Math.min(100, Math.round((totalCompletedSets / totalRequiredSets) * 100)) : null;
    const latestOverallDate = allDatesAsc[allDatesAsc.length - 1] ?? null;
    const daysSinceLast = latestOverallDate ? Math.max(0, diffIsoDays(today, latestOverallDate)) : null;

    return {
      trainedDays: filteredRounds.length,
      completedDays,
      totalRequiredSets,
      totalCompletedSets,
      adherencePct,
      totalReps,
      totalCorrect,
      overallAccuracy,
      latestKneeBest,
      latestKneeAvg,
      latestKneeExcursion,
      latestKneeDate,
      latestOverallDate,
      daysSinceLast,
    };
  }, [filteredRounds, allDatesAsc, today]);

  // Exercise breakdown + clinical diagnostics
  const { exerciseCards, diagnostics } = useMemo(() => {
    const filteredSessions = filteredRounds
      .flatMap(r => r.sessions)
      .filter(s => selectedModule === "all" || (EXERCISE_CLINICAL_META[s.code]?.moduleNum ?? 1) === Number(selectedModule));

    type SideAcc = { reps: number; correct: number; sets: number; kneePeaks: number[] };
    type ExerciseAcc = {
      code: string;
      fallbackName: string;
      sets: number;
      reps: number;
      correct: number;
      left: SideAcc;
      right: SideAcc;
      kneePeaks: number[];
      kneeExcursions: number[];
      byDate: Map<string, { reps: number; correct: number }>;
    };
    const map = new Map<string, ExerciseAcc>();

    const phaseFailures = new Map<string, number>();
    let totalFailedReps = 0;
    let leftFailed = 0;
    let leftTotal = 0;
    let rightFailed = 0;
    let rightTotal = 0;

    for (const s of filteredSessions) {
      const entry: ExerciseAcc = map.get(s.code) ?? {
        code: s.code,
        fallbackName: s.exercise,
        sets: 0,
        reps: 0,
        correct: 0,
        left: { reps: 0, correct: 0, sets: 0, kneePeaks: [] },
        right: { reps: 0, correct: 0, sets: 0, kneePeaks: [] },
        kneePeaks: [],
        kneeExcursions: [],
        byDate: new Map(),
      };

      const dayBucket = entry.byDate.get(s.date) ?? { reps: 0, correct: 0 };

      for (const set of s.sets) {
        entry.sets += 1;
        const setSide = set.repetitions[0]?.side ?? null;
        if (setSide === "left") entry.left.sets += 1;
        else if (setSide === "right") entry.right.sets += 1;

        for (const rep of set.repetitions) {
          entry.reps += 1;
          dayBucket.reps += 1;
          if (rep.side === "left") {
            entry.left.reps += 1;
            leftTotal += 1;
            if (!rep.correct) leftFailed += 1;
          } else if (rep.side === "right") {
            entry.right.reps += 1;
            rightTotal += 1;
            if (!rep.correct) rightFailed += 1;
          }

          if (rep.correct) {
            entry.correct += 1;
            dayBucket.correct += 1;
            if (rep.side === "left") entry.left.correct += 1;
            else if (rep.side === "right") entry.right.correct += 1;
          } else {
            totalFailedReps += 1;
            const failedPhases = rep.checkpoints.filter(c => !c.passed).map(c => c.phase);
            if (failedPhases.length > 0) {
              for (const ph of new Set(failedPhases)) {
                phaseFailures.set(ph, (phaseFailures.get(ph) ?? 0) + 1);
              }
            } else {
              phaseFailures.set("peak", (phaseFailures.get("peak") ?? 0) + 1);
            }
          }

          for (const m of rep.metrics) {
            if (m.angleConvention === "knee-flexion" && Number.isFinite(m.peak)) {
              entry.kneePeaks.push(m.peak);
              if (m.excursion !== null && Number.isFinite(m.excursion)) {
                entry.kneeExcursions.push(m.excursion);
              }
              const side = m.side ?? rep.side;
              if (side === "left") entry.left.kneePeaks.push(m.peak);
              else if (side === "right") entry.right.kneePeaks.push(m.peak);
            }
          }
        }
      }

      entry.byDate.set(s.date, dayBucket);
      map.set(s.code, entry);
    }

    const cards = Array.from(map.values())
      .sort((a, b) => {
        const ia = EXERCISE_SORT_ORDER.indexOf(a.code);
        const ib = EXERCISE_SORT_ORDER.indexOf(b.code);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.code.localeCompare(b.code);
      })
      .map(item => {
        const meta = EXERCISE_CLINICAL_META[item.code] ?? {
          moduleNum: 1,
          nameTh: item.fallbackName,
          nameEn: item.code,
        };
        const accuracy = item.reps > 0 ? Math.round((item.correct / item.reps) * 100) : 0;
        const datedAcc = Array.from(item.byDate.entries())
          .filter(([, v]) => v.reps > 0)
          .sort(([da], [db]) => da.localeCompare(db))
          .map(([, v]) => Math.round((v.correct / v.reps) * 100));
        const trendDelta = datedAcc.length >= 2 ? datedAcc[datedAcc.length - 1] - datedAcc[0] : null;
        const hasBilateral = item.left.reps > 0 && item.right.reps > 0;
        const singleSide =
          !hasBilateral && item.left.reps > 0
            ? "ข้างซ้าย"
            : !hasBilateral && item.right.reps > 0
              ? "ข้างขวา"
              : hasBilateral
                ? "ทั้งสองข้าง"
                : null;
        const avg = (arr: number[]) =>
          arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null;

        return {
          ...item,
          meta,
          accuracy,
          level: accuracyLevel(accuracy),
          trendDelta,
          hasBilateral,
          singleSide,
          kneeAvg: avg(item.kneePeaks),
          kneeBest: item.kneePeaks.length ? Number(Math.min(...item.kneePeaks).toFixed(1)) : null,
          kneeExcursionAvg: avg(item.kneeExcursions),
          leftAcc: item.left.reps > 0 ? Math.round((item.left.correct / item.left.reps) * 100) : null,
          rightAcc: item.right.reps > 0 ? Math.round((item.right.correct / item.right.reps) * 100) : null,
          leftKneeAvg: avg(item.left.kneePeaks),
          rightKneeAvg: avg(item.right.kneePeaks),
        };
      });

    const failureBreakdown = Array.from(phaseFailures.entries())
      .map(([phase, count]) => ({
        phase,
        label: PHASE_LABELS[phase] || phase,
        count,
        pct: totalFailedReps > 0 ? Math.round((count / totalFailedReps) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      exerciseCards: cards,
      diagnostics: {
        totalFailedReps,
        failureBreakdown,
        leftTotal,
        leftFailed,
        leftErrorRate: leftTotal > 0 ? Math.round((leftFailed / leftTotal) * 100) : null,
        rightTotal,
        rightFailed,
        rightErrorRate: rightTotal > 0 ? Math.round((rightFailed / rightTotal) * 100) : null,
      },
    };
  }, [filteredRounds, selectedModule]);

  // Available exercise choices for isolating bars in the dual-bar chart
  const availableChartExercises = useMemo(
    () => exerciseCards.map(c => ({ code: c.code, nameTh: c.meta.nameTh })),
    [exerciseCards],
  );
  const activeExerciseFilter =
    chartExerciseFilter === "all" || availableChartExercises.some(e => e.code === chartExerciseFilter)
      ? chartExerciseFilter
      : "all";

  // Chronological bar chart points (respecting per-exercise filter!)
  const barSeries = useMemo(() => {
    const asc = [...filteredRounds].reverse();
    return asc
      .map(r => {
        const matchingSessions =
          activeExerciseFilter === "all"
            ? r.sessions
            : r.sessions.filter(s => s.code === activeExerciseFilter);
        let count = 0;
        let correct = 0;
        for (const s of matchingSessions) {
          for (const set of s.sets) {
            count += set.repetitions.length;
            correct += set.repetitions.filter(rep => rep.correct).length;
          }
        }
        return {
          date: r.date,
          label: formatThaiDateShort(r.date),
          shortLabel: formatAxisDate(r.date),
          count,
          correct,
          accuracy: count > 0 ? Math.round((correct / count) * 100) : 0,
        };
      })
      .filter(p => p.count > 0);
  }, [filteredRounds, activeExerciseFilter]);

  const romPoints = useMemo(
    () => [...filteredRounds].reverse().filter(p => p.kneeLeftAvg !== null || p.kneeRightAvg !== null),
    [filteredRounds],
  );
  const excursionPoints = useMemo(
    () =>
      [...filteredRounds]
        .reverse()
        .filter(p => p.kneeLeftExcursionAvg !== null || p.kneeRightExcursionAvg !== null),
    [filteredRounds],
  );

  const effectiveChartTab =
    (chartTab === "rom" && romPoints.length === 0) ||
    (chartTab === "excursion" && excursionPoints.length === 0)
      ? "reps"
      : chartTab;

  // Patient-style dual-bar geometry (Emerald total + Blue correct + bold value labels above each bar)
  const rawMaxReps = Math.max(0, ...barSeries.flatMap(p => [p.count, p.correct]));
  const repStep = rawMaxReps > 120 ? 40 : rawMaxReps > 60 ? 20 : rawMaxReps > 25 ? 10 : 5;
  const repCeil = Math.max(repStep * 2, Math.ceil(rawMaxReps / repStep) * repStep);
  const repTicks = Array.from({ length: repCeil / repStep + 1 }, (_, i) => i * repStep);
  const chartLeft = 46;
  const chartRight = 24;
  const chartTop = 36;
  const chartBottom = 212;
  const chartPlotH = chartBottom - chartTop;
  const minSlotW = barSeries.length <= 5 ? 112 : 86;
  const repSvgW = Math.max(540, chartLeft + chartRight + Math.max(barSeries.length, 1) * minSlotW);
  const repPlotW = repSvgW - chartLeft - chartRight;
  const repSlotW = repPlotW / Math.max(barSeries.length, 1);
  const repBarW = Math.min(28, Math.max(15, Math.floor((repSlotW - 26) / 2)));
  const repBarGap = 6;

  // ROM line chart geometry (0° = straight extension at bottom, plus shaded prescribed target zone!)
  const allRomVals = romPoints.flatMap(p => [p.kneeLeftAvg, p.kneeRightAvg].filter((v): v is number => v !== null));
  const romMaxRaw = Math.max(kneeTargetRange?.max ?? 20, allRomVals.length ? Math.max(...allRomVals) : 45);
  const romCeil = Math.min(140, Math.max(30, Math.ceil((romMaxRaw + 10) / 10) * 10));
  const romStep = romCeil > 80 ? 20 : 10;
  const romTicks = Array.from({ length: Math.floor(romCeil / romStep) + 1 }, (_, i) => i * romStep);
  const romSvgW = Math.max(540, chartLeft + chartRight + Math.max(romPoints.length, 1) * 98);
  const romPlotW = romSvgW - chartLeft - chartRight;
  const romX = (idx: number) =>
    romPoints.length <= 1 ? chartLeft + romPlotW / 2 : chartLeft + 26 + (idx / (romPoints.length - 1)) * (romPlotW - 52);
  const romY = (val: number) => chartBottom - (Math.min(romCeil, Math.max(0, val)) / romCeil) * chartPlotH;

  const leftRomCoords = romPoints
    .map((p, idx) => (p.kneeLeftAvg !== null ? { x: romX(idx), y: romY(p.kneeLeftAvg), p } : null))
    .filter((v): v is NonNullable<typeof v> => v !== null);
  const rightRomCoords = romPoints
    .map((p, idx) => (p.kneeRightAvg !== null ? { x: romX(idx), y: romY(p.kneeRightAvg), p } : null))
    .filter((v): v is NonNullable<typeof v> => v !== null);

  // Excursion chart geometry (higher degrees = wider active ROM)
  const allExcVals = excursionPoints.flatMap(p =>
    [p.kneeLeftExcursionAvg, p.kneeRightExcursionAvg].filter((v): v is number => v !== null),
  );
  const excCeil = Math.min(150, Math.max(40, Math.ceil(((allExcVals.length ? Math.max(...allExcVals) : 60) + 10) / 10) * 10));
  const excStep = excCeil > 90 ? 30 : 20;
  const excTicks = Array.from({ length: Math.floor(excCeil / excStep) + 1 }, (_, i) => i * excStep);
  const excSvgW = Math.max(540, chartLeft + chartRight + Math.max(excursionPoints.length, 1) * 104);
  const excPlotW = excSvgW - chartLeft - chartRight;
  const excSlotW = excPlotW / Math.max(excursionPoints.length, 1);
  const excBarW = Math.min(28, Math.max(15, Math.floor((excSlotW - 26) / 2)));

  const recencyText =
    periodStats.daysSinceLast === null
      ? "ยังไม่มีบันทึก"
      : periodStats.daysSinceLast === 0
        ? "ฝึกวันนี้"
        : periodStats.daysSinceLast === 1
          ? "ฝึกเมื่อวาน"
          : `เว้นการฝึก ${periodStats.daysSinceLast} วัน`;
  const recencyTone =
    periodStats.daysSinceLast === null
      ? undefined
      : periodStats.daysSinceLast <= 1
        ? "emerald"
        : periodStats.daysSinceLast <= 3
          ? "blue"
          : periodStats.daysSinceLast <= 6
            ? "warn"
            : "danger";

  return (
    <div className={styles.page}>
      <DoctorPatientHeader profile={profile} plan={plan} treatmentStatus={data.treatmentStatus} activeTab="assessments" />

      {/* 4 Treatment-Actionable Clinical KPI Cards */}
      <section className={styles.kpiGrid} aria-label="สรุปตัวชี้วัดการฟื้นฟู">
        <article
          className={styles.kpiCard}
          data-tone={
            periodStats.overallAccuracy === null
              ? undefined
              : periodStats.overallAccuracy >= 80
                ? "emerald"
                : periodStats.overallAccuracy >= 60
                  ? "warn"
                  : "danger"
          }
        >
          <div className={styles.kpiHead}>
            <span className={styles.kpiLabel}>ความถูกต้องของท่าโดยรวม</span>
            <span className={styles.kpiIcon} aria-hidden="true">
              <Target size={16} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <strong className={styles.kpiValue}>
              {periodStats.overallAccuracy !== null ? `${periodStats.overallAccuracy}%` : "—"}
            </strong>
          </div>
          <p className={styles.kpiSub}>
            {periodStats.totalReps > 0
              ? `ถูก ${periodStats.totalCorrect}/${periodStats.totalReps} ครั้ง · ${accuracyLabelTh(periodStats.overallAccuracy ?? 0)}`
              : "รอการบันทึกผลการฝึก"}
          </p>
        </article>

        <article
          className={styles.kpiCard}
          data-tone={
            periodStats.adherencePct !== null && periodStats.adherencePct >= 80
              ? "gold"
              : periodStats.trainedDays > 0
                ? "blue"
                : undefined
          }
        >
          <div className={styles.kpiHead}>
            <span className={styles.kpiLabel}>ความสม่ำเสมอตามแผน</span>
            <span className={styles.kpiIcon} aria-hidden="true">
              <CalendarCheck2 size={16} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <strong className={styles.kpiValue}>
              {periodStats.adherencePct !== null ? `${periodStats.adherencePct}%` : "—"}
            </strong>
            {periodStats.trainedDays > 0 && <span className={styles.kpiUnit}>({periodStats.trainedDays} วัน)</span>}
          </div>
          <p className={styles.kpiSub}>
            {periodStats.totalRequiredSets > 0
              ? `ครบ ${periodStats.totalCompletedSets}/${periodStats.totalRequiredSets} เซต · ครบแผน ${periodStats.completedDays} วัน`
              : "ยังไม่มีบันทึกในช่วงที่เลือก"}
          </p>
        </article>

        <article className={styles.kpiCard} data-tone={periodStats.latestKneeBest !== null ? "emerald" : undefined}>
          <div className={styles.kpiHead}>
            <span className={styles.kpiLabel}>มุมเหยียดเข่าล่าสุด (ROM)</span>
            <span className={styles.kpiIcon} aria-hidden="true">
              <Activity size={16} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <strong className={styles.kpiValue}>
              {periodStats.latestKneeBest !== null ? `${periodStats.latestKneeBest}°` : "—"}
            </strong>
            {periodStats.latestKneeBest !== null && <span className={styles.kpiUnit}>เหยียดตรงสุด</span>}
          </div>
          <p className={styles.kpiSub}>
            {periodStats.latestKneeAvg !== null
              ? `เฉลี่ย ${periodStats.latestKneeAvg}°${periodStats.latestKneeExcursion !== null ? ` · ช่วง ${periodStats.latestKneeExcursion}°` : ""}`
              : "ยังไม่มีข้อมูลวัดมุมจากกล้อง"}
          </p>
        </article>

        <article className={styles.kpiCard} data-tone={recencyTone}>
          <div className={styles.kpiHead}>
            <span className={styles.kpiLabel}>ความเคลื่อนไหวล่าสุด</span>
            <span className={styles.kpiIcon} aria-hidden="true">
              <Clock size={16} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <strong className={styles.kpiValue}>
              {periodStats.latestOverallDate ? formatThaiDateShort(periodStats.latestOverallDate) : "—"}
            </strong>
          </div>
          <p className={styles.kpiSub}>{recencyText}</p>
        </article>
      </section>

      {/* Date Range Presets + Custom Pickers + Module Filter */}
      {rounds.length > 0 && (
        <section className={styles.filterCard} aria-label="ตัวกรองช่วงวันที่และหมวดท่าฝึก">
          <div className={styles.filterGroup}>
            <span className={styles.filterLabel}>ช่วงเวลา</span>
            <div className={styles.segmented} role="group" aria-label="ช่วงเวลาด่วน">
              <button type="button" aria-pressed={preset === "7d"} onClick={() => applyPreset("7d")}>
                7 วันล่าสุด
              </button>
              <button type="button" aria-pressed={preset === "30d"} onClick={() => applyPreset("30d")}>
                30 วันล่าสุด
              </button>
              <button type="button" aria-pressed={preset === "all"} onClick={() => applyPreset("all")}>
                ทั้งหมด
              </button>
            </div>

            <label
              className={styles.datePickerPill}
              htmlFor="start-date-filter-input"
              onClick={() => {
                try {
                  startDateInputRef.current?.showPicker?.();
                } catch {}
              }}
            >
              <Calendar size={14} aria-hidden="true" />
              <span>{formatThaiDateShort(startDateFilter)}</span>
              <input
                ref={startDateInputRef}
                id="start-date-filter-input"
                type="date"
                className={styles.nativeDateInput}
                value={startDateFilter}
                max={endDateFilter || undefined}
                aria-label="วันที่เริ่มต้น"
                onChange={e => {
                  if (e.target.value) {
                    setPreset("custom");
                    setStartDateFilter(e.target.value);
                  }
                }}
              />
            </label>

            <span className={styles.filterLabel}>ถึง</span>

            <label
              className={styles.datePickerPill}
              htmlFor="end-date-filter-input"
              onClick={() => {
                try {
                  endDateInputRef.current?.showPicker?.();
                } catch {}
              }}
            >
              <Calendar size={14} aria-hidden="true" />
              <span>{formatThaiDateShort(endDateFilter)}</span>
              <input
                ref={endDateInputRef}
                id="end-date-filter-input"
                type="date"
                className={styles.nativeDateInput}
                value={endDateFilter}
                min={startDateFilter || undefined}
                aria-label="วันที่สิ้นสุด"
                onChange={e => {
                  if (e.target.value) {
                    setPreset("custom");
                    setEndDateFilter(e.target.value);
                  }
                }}
              />
            </label>

            {(preset !== "all" || selectedModule !== "all") && (
              <button
                type="button"
                className={styles.resetChip}
                onClick={() => {
                  applyPreset("all");
                  setSelectedModule("all");
                }}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>รีเซ็ต</span>
              </button>
            )}
          </div>

          <div className={styles.filterGroup}>
            <span className={styles.filterLabel}>หมวดท่าฝึก</span>
            <div className={styles.segmented} role="group" aria-label="กรองตามหมวดท่าฝึก">
              {(
                [
                  ["all", "ทั้งหมด"],
                  ["1", "หมวด 1"],
                  ["2", "หมวด 2"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={selectedModule === val}
                  onClick={() => setSelectedModule(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Clinical Multi-View Analytics Suite */}
      {filteredRounds.length > 0 && (
        <section className={styles.sectionCard} aria-labelledby="doctor-trend-heading">
          <div className={styles.sectionHead}>
            <div className={styles.sectionTitleGroup}>
              <div className={styles.sectionTitleRow}>
                <h2 id="doctor-trend-heading">
                  <TrendingUp size={19} aria-hidden="true" />
                  <span>กราฟวิเคราะห์ความก้าวหน้าและข้อมูลทางคลินิก</span>
                </h2>
                <span className={styles.countPill}>{filteredRounds.length} วันที่มีบันทึก</span>
              </div>
              <p className={styles.sectionSub}>
                {effectiveChartTab === "reps"
                  ? "เปรียบเทียบจำนวนครั้งที่ทำทั้งหมดกับจำนวนครั้งที่ทำถูกต้องรายวัน (เลือกดูแยกตามท่าฝึกได้)"
                  : effectiveChartTab === "rom"
                    ? "ติดตามมุมงอเข่า ณ จุดเหยียดสุด ซ้าย–ขวา เทียบกับช่วงเป้าหมายของแผน (0° = เหยียดตรง)"
                    : effectiveChartTab === "excursion"
                      ? "ติดตามช่วงการเคลื่อนไหวที่ทำได้จริงจากจุดเริ่มต้นถึงจุดเหยียดสุด (Active ROM Excursion)"
                      : "สรุปจุดที่ผู้ป่วยมักทำพลาดตามเกณฑ์ท่าฝึก เพื่อช่วยปรับคำแนะนำหรือเกณฑ์มุมเฉพาะราย"}
              </p>
            </div>

            <div className={styles.segmented} role="group" aria-label="มุมมองกราฟทางคลินิก">
              <button type="button" aria-pressed={effectiveChartTab === "reps"} onClick={() => setChartTab("reps")}>
                จำนวนครั้ง (กราฟแท่ง)
              </button>
              {romPoints.length > 0 && (
                <button type="button" aria-pressed={effectiveChartTab === "rom"} onClick={() => setChartTab("rom")}>
                  มุมงอเข่า (ROM)
                </button>
              )}
              {excursionPoints.length > 0 && (
                <button
                  type="button"
                  aria-pressed={effectiveChartTab === "excursion"}
                  onClick={() => setChartTab("excursion")}
                >
                  ช่วงเคลื่อนไหว (°)
                </button>
              )}
              <button
                type="button"
                aria-pressed={effectiveChartTab === "diagnostics"}
                onClick={() => setChartTab("diagnostics")}
              >
                วิเคราะห์จุดที่พลาด
              </button>
            </div>
          </div>

          {effectiveChartTab === "reps" && (
            <>
              <div className={styles.chartToolbar}>
                {availableChartExercises.length > 1 ? (
                  <div className={styles.segmented} role="group" aria-label="กรองท่าฝึกในกราฟ">
                    <button
                      type="button"
                      aria-pressed={activeExerciseFilter === "all"}
                      onClick={() => setChartExerciseFilter("all")}
                    >
                      รวมทุกท่า
                    </button>
                    {availableChartExercises.map(ex => (
                      <button
                        key={ex.code}
                        type="button"
                        aria-pressed={activeExerciseFilter === ex.code}
                        onClick={() => setChartExerciseFilter(ex.code)}
                      >
                        {ex.nameTh}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div />
                )}

                <div className={styles.chartLegend}>
                  <span className={styles.legendItem}>
                    <i className={styles.swatchEmerald} aria-hidden="true" />
                    ทำทั้งหมด
                  </span>
                  <span className={styles.legendItem}>
                    <i className={styles.swatchBlue} aria-hidden="true" />
                    ทำถูกต้อง
                  </span>
                </div>
              </div>

              <div className={styles.plotScroll}>
                <svg
                  viewBox={`0 0 ${repSvgW} 252`}
                  className={styles.chartSvg}
                  style={{ minWidth: barSeries.length > 5 ? `${repSvgW}px` : undefined }}
                  role="img"
                  aria-label="กราฟแท่งเปรียบเทียบจำนวนครั้งที่ทำทั้งหมดกับจำนวนครั้งที่ทำถูกต้อง"
                >
                  {repTicks.map(tick => {
                    const y = chartBottom - (tick / repCeil) * chartPlotH;
                    return (
                      <g key={tick}>
                        <line
                          x1={chartLeft}
                          x2={repSvgW - chartRight}
                          y1={y}
                          y2={y}
                          className={tick === 0 ? styles.axisLine : styles.gridLine}
                        />
                        <text x={chartLeft - 10} y={y + 4} textAnchor="end" className={styles.axisTickText}>
                          {tick}
                        </text>
                      </g>
                    );
                  })}

                  {barSeries.map((p, idx) => {
                    const cx = chartLeft + repSlotW * idx + repSlotW / 2;
                    const countH = Math.max(p.count > 0 ? 4 : 0, (p.count / repCeil) * chartPlotH);
                    const correctH = Math.max(p.correct > 0 ? 4 : 0, (p.correct / repCeil) * chartPlotH);
                    const countX = cx - repBarGap / 2 - repBarW;
                    const correctX = cx + repBarGap / 2;
                    const countY = chartBottom - countH;
                    const correctY = chartBottom - correctH;
                    return (
                      <g key={p.date}>
                        <rect
                          x={countX}
                          y={countY}
                          width={repBarW}
                          height={countH}
                          rx={6}
                          className={styles.barCountPatient}
                        />
                        <text
                          x={countX + repBarW / 2}
                          y={Math.max(16, countY - 7)}
                          textAnchor="middle"
                          className={styles.barValuePrimary}
                        >
                          {p.count}
                        </text>

                        <rect
                          x={correctX}
                          y={correctY}
                          width={repBarW}
                          height={correctH}
                          rx={6}
                          className={styles.barCorrectPatient}
                        />
                        <text
                          x={correctX + repBarW / 2}
                          y={Math.max(16, correctY - 7)}
                          textAnchor="middle"
                          className={styles.barValueBlue}
                        >
                          {p.correct}
                        </text>

                        <text x={cx} y={chartBottom + 24} textAnchor="middle" className={styles.axisLabelText}>
                          {p.shortLabel}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </>
          )}

          {effectiveChartTab === "rom" && (
            <>
              <div className={styles.chartNoteBanner}>
                <Info size={15} aria-hidden="true" />
                <span>
                  มุมงอเข่า (Knee Flexion): <strong>0° = เหยียดเข่าตรง</strong> · ค่าต่ำกว่าแสดงว่าเหยียดเข่าได้ตรงขึ้น
                  {kneeTargetRange
                    ? ` · แถบสีเขียวคือช่วงเกณฑ์เป้าหมายปัจจุบัน (${kneeTargetRange.min}°–${kneeTargetRange.max}°)`
                    : ""}
                </span>
              </div>

              <div className={styles.chartToolbar}>
                <div className={styles.chartLegend}>
                  {leftRomCoords.length > 0 && (
                    <span className={styles.legendItem}>
                      <i className={styles.swatchLineEmerald} aria-hidden="true" />
                      ข้างซ้าย (เฉลี่ย°)
                    </span>
                  )}
                  {rightRomCoords.length > 0 && (
                    <span className={styles.legendItem}>
                      <i className={styles.swatchLineBlue} aria-hidden="true" />
                      ข้างขวา (เฉลี่ย°)
                    </span>
                  )}
                  {kneeTargetRange && (
                    <span className={styles.legendItem}>
                      <i className={styles.swatchEmerald} style={{ opacity: 0.28 }} aria-hidden="true" />
                      ช่วงเป้าหมาย ({kneeTargetRange.min}°–{kneeTargetRange.max}°)
                    </span>
                  )}
                </div>
                {romHover && <span className={styles.hoverBanner}>{romHover}</span>}
              </div>

              <div className={styles.plotScroll}>
                <svg
                  viewBox={`0 0 ${romSvgW} 252`}
                  className={styles.chartSvg}
                  style={{ minWidth: romPoints.length > 5 ? `${romSvgW}px` : undefined }}
                  role="img"
                  aria-label="กราฟพัฒนาการมุมงอเข่า ซ้ายและขวา รายวัน เทียบช่วงเป้าหมาย"
                >
                  {kneeTargetRange && (
                    <>
                      <rect
                        x={chartLeft}
                        y={romY(kneeTargetRange.max)}
                        width={romPlotW}
                        height={Math.max(4, romY(kneeTargetRange.min) - romY(kneeTargetRange.max))}
                        className={styles.targetZoneBand}
                      />
                      <text
                        x={chartLeft + romPlotW - 8}
                        y={romY(kneeTargetRange.max) + 14}
                        textAnchor="end"
                        className={styles.targetZoneLabel}
                      >
                        เกณฑ์เป้าหมาย {kneeTargetRange.min}°–{kneeTargetRange.max}°
                      </text>
                    </>
                  )}

                  {romTicks.map(tick => {
                    const y = romY(tick);
                    return (
                      <g key={tick}>
                        <line
                          x1={chartLeft}
                          x2={romSvgW - chartRight}
                          y1={y}
                          y2={y}
                          className={tick === 0 ? styles.axisLine : styles.gridLine}
                        />
                        <text x={chartLeft - 8} y={y + 4} textAnchor="end" className={styles.axisTickText}>
                          {tick}°
                        </text>
                      </g>
                    );
                  })}

                  {romPoints.map((p, idx) => (
                    <text key={p.date} x={romX(idx)} y={chartBottom + 24} textAnchor="middle" className={styles.axisLabelText}>
                      {formatAxisDate(p.date)}
                    </text>
                  ))}

                  {leftRomCoords.length > 1 && (
                    <polyline points={leftRomCoords.map(c => `${c.x},${c.y}`).join(" ")} className={styles.lineLeft} />
                  )}
                  {rightRomCoords.length > 1 && (
                    <polyline points={rightRomCoords.map(c => `${c.x},${c.y}`).join(" ")} className={styles.lineRight} />
                  )}

                  {leftRomCoords.map(c => (
                    <g key={`l-${c.p.date}`}>
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={5}
                        className={styles.pointLeft}
                        onMouseEnter={() =>
                          setRomHover(
                            `${formatAxisDate(c.p.date)} · ข้างซ้าย เฉลี่ย ${c.p.kneeLeftAvg}° (เหยียดตรงสุด ${c.p.kneeLeftBest}°)`,
                          )
                        }
                        onMouseLeave={() => setRomHover(null)}
                      >
                        <title>{`${formatAxisDate(c.p.date)} · ข้างซ้าย เฉลี่ย ${c.p.kneeLeftAvg}°`}</title>
                      </circle>
                      <text x={c.x} y={Math.max(16, c.y - 10)} textAnchor="middle" className={styles.barValuePrimary}>
                        {c.p.kneeLeftAvg}°
                      </text>
                    </g>
                  ))}

                  {rightRomCoords.map(c => (
                    <g key={`r-${c.p.date}`}>
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={5}
                        className={styles.pointRight}
                        onMouseEnter={() =>
                          setRomHover(
                            `${formatAxisDate(c.p.date)} · ข้างขวา เฉลี่ย ${c.p.kneeRightAvg}° (เหยียดตรงสุด ${c.p.kneeRightBest}°)`,
                          )
                        }
                        onMouseLeave={() => setRomHover(null)}
                      >
                        <title>{`${formatAxisDate(c.p.date)} · ข้างขวา เฉลี่ย ${c.p.kneeRightAvg}°`}</title>
                      </circle>
                      <text x={c.x} y={Math.min(chartBottom - 6, c.y + 18)} textAnchor="middle" className={styles.barValueBlue}>
                        {c.p.kneeRightAvg}°
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            </>
          )}

          {effectiveChartTab === "excursion" && (
            <>
              <div className={styles.chartNoteBanner}>
                <Info size={15} aria-hidden="true" />
                <span>
                  ช่วงการเคลื่อนไหว (Active ROM Excursion): วัดระยะองศาจาก <strong>ท่าเริ่มต้น → จุดเหยียดสุด</strong> · ค่าที่มากขึ้นสะท้อนช่วงการเหยียดข้อเข่าที่กว้างขึ้น
                </span>
              </div>

              <div className={styles.chartToolbar}>
                <div className={styles.chartLegend}>
                  <span className={styles.legendItem}>
                    <i className={styles.swatchEmerald} aria-hidden="true" />
                    ข้างซ้าย (เฉลี่ย°)
                  </span>
                  <span className={styles.legendItem}>
                    <i className={styles.swatchBlue} aria-hidden="true" />
                    ข้างขวา (เฉลี่ย°)
                  </span>
                </div>
              </div>

              <div className={styles.plotScroll}>
                <svg
                  viewBox={`0 0 ${excSvgW} 252`}
                  className={styles.chartSvg}
                  style={{ minWidth: excursionPoints.length > 5 ? `${excSvgW}px` : undefined }}
                  role="img"
                  aria-label="กราฟช่วงการเคลื่อนไหวข้อเข่า ซ้ายและขวา รายวัน"
                >
                  {excTicks.map(tick => {
                    const y = chartBottom - (tick / excCeil) * chartPlotH;
                    return (
                      <g key={tick}>
                        <line
                          x1={chartLeft}
                          x2={excSvgW - chartRight}
                          y1={y}
                          y2={y}
                          className={tick === 0 ? styles.axisLine : styles.gridLine}
                        />
                        <text x={chartLeft - 8} y={y + 4} textAnchor="end" className={styles.axisTickText}>
                          {tick}°
                        </text>
                      </g>
                    );
                  })}

                  {excursionPoints.map((p, idx) => {
                    const cx = chartLeft + excSlotW * idx + excSlotW / 2;
                    const lVal = p.kneeLeftExcursionAvg;
                    const rVal = p.kneeRightExcursionAvg;
                    const both = lVal !== null && rVal !== null;
                    const lX = both ? cx - 3 - excBarW : cx - excBarW / 2;
                    const rX = both ? cx + 3 : cx - excBarW / 2;
                    const lH = lVal !== null ? Math.max(4, (lVal / excCeil) * chartPlotH) : 0;
                    const rH = rVal !== null ? Math.max(4, (rVal / excCeil) * chartPlotH) : 0;
                    return (
                      <g key={p.date}>
                        {lVal !== null && (
                          <>
                            <rect
                              x={lX}
                              y={chartBottom - lH}
                              width={excBarW}
                              height={lH}
                              rx={6}
                              className={styles.barCountPatient}
                            />
                            <text
                              x={lX + excBarW / 2}
                              y={Math.max(16, chartBottom - lH - 7)}
                              textAnchor="middle"
                              className={styles.barValuePrimary}
                            >
                              {lVal}°
                            </text>
                          </>
                        )}
                        {rVal !== null && (
                          <>
                            <rect
                              x={rX}
                              y={chartBottom - rH}
                              width={excBarW}
                              height={rH}
                              rx={6}
                              className={styles.barCorrectPatient}
                            />
                            <text
                              x={rX + excBarW / 2}
                              y={Math.max(16, chartBottom - rH - 7)}
                              textAnchor="middle"
                              className={styles.barValueBlue}
                            >
                              {rVal}°
                            </text>
                          </>
                        )}
                        <text x={cx} y={chartBottom + 24} textAnchor="middle" className={styles.axisLabelText}>
                          {formatAxisDate(p.date)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </>
          )}

          {effectiveChartTab === "diagnostics" && (
            <div className={styles.diagGrid}>
              <div className={styles.diagPanel}>
                <h3>สาเหตุที่ทำไม่ผ่านเกณฑ์ ({diagnostics.totalFailedReps} ครั้ง)</h3>
                {diagnostics.totalFailedReps === 0 ? (
                  <p className={styles.sectionSub}>
                    ผู้ป่วยทำผ่านเกณฑ์ทุกครั้งในช่วงเวลาที่เลือก — ไม่มีจุดผิดพลาดที่ต้องแก้ไข
                  </p>
                ) : (
                  <div className={styles.diagBarList}>
                    {diagnostics.failureBreakdown.map(row => (
                      <div key={row.phase} className={styles.diagBarRow}>
                        <div className={styles.diagBarHead}>
                          <strong>{row.label}</strong>
                          <span>
                            {row.count} ครั้ง ({row.pct}%)
                          </span>
                        </div>
                        <div className={styles.meterTrack}>
                          <div className={styles.meterFill} data-level="danger" style={{ width: `${row.pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={styles.diagPanel}>
                <h3>เปรียบเทียบอัตราพลาด ซ้าย–ขวา & คำแนะนำ</h3>
                <div className={styles.bilateralGrid}>
                  <div className={styles.sideMiniTile} data-side="left">
                    <div className={styles.sideMiniHead}>
                      <span>ข้างซ้าย</span>
                      <span
                        className={styles.sideMiniAcc}
                        data-level={
                          diagnostics.leftErrorRate !== null && diagnostics.leftErrorRate >= 25
                            ? "danger"
                            : diagnostics.leftErrorRate !== null && diagnostics.leftErrorRate >= 15
                              ? "warn"
                              : undefined
                        }
                      >
                        {diagnostics.leftErrorRate !== null ? `พลาด ${diagnostics.leftErrorRate}%` : "-"}
                      </span>
                    </div>
                    <p className={styles.sideMiniMeta}>
                      {diagnostics.leftTotal > 0
                        ? `${diagnostics.leftFailed} จาก ${diagnostics.leftTotal} ครั้ง`
                        : "ไม่มีข้อมูล"}
                    </p>
                  </div>

                  <div className={styles.sideMiniTile} data-side="right">
                    <div className={styles.sideMiniHead}>
                      <span>ข้างขวา</span>
                      <span
                        className={styles.sideMiniAcc}
                        data-level={
                          diagnostics.rightErrorRate !== null && diagnostics.rightErrorRate >= 25
                            ? "danger"
                            : diagnostics.rightErrorRate !== null && diagnostics.rightErrorRate >= 15
                              ? "warn"
                              : undefined
                        }
                      >
                        {diagnostics.rightErrorRate !== null ? `พลาด ${diagnostics.rightErrorRate}%` : "-"}
                      </span>
                    </div>
                    <p className={styles.sideMiniMeta}>
                      {diagnostics.rightTotal > 0
                        ? `${diagnostics.rightFailed} จาก ${diagnostics.rightTotal} ครั้ง`
                        : "ไม่มีข้อมูล"}
                    </p>
                  </div>
                </div>

                {diagnostics.totalFailedReps > 0 && (
                  <p className={styles.sectionSub} style={{ display: "flex", gap: "6px", alignItems: "flex-start" }}>
                    <AlertTriangle size={15} style={{ color: "#d97706", flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
                    <span>
                      หากผู้ป่วยยังมีข้อจำกัดด้านข้อเข่าหรือกำลังกล้ามเนื้อ สามารถปรับช่วงเกณฑ์มุมเฉพาะรายให้เหมาะกับระยะการฟื้นฟูได้
                    </span>
                  </p>
                )}

                <div>
                  <Link href={`/doctor/patients/${profile.patient_id}/plan`} className={styles.secondaryBtn}>
                    <SlidersHorizontal size={15} aria-hidden="true" />
                    <span>ปรับเกณฑ์มุมเฉพาะผู้ป่วย</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Exercise-by-Exercise Clinical Breakdown with Left vs Right Asymmetry */}
      <section className={styles.sectionCard} aria-labelledby="doctor-exercises-heading">
        <div className={styles.sectionHead}>
          <div className={styles.sectionTitleGroup}>
            <div className={styles.sectionTitleRow}>
              <h2 id="doctor-exercises-heading">
                <Activity size={19} aria-hidden="true" />
                <span>สรุปผลการฝึกแยกตามท่า</span>
              </h2>
              {exerciseCards.length > 0 && <span className={styles.countPill}>{exerciseCards.length} ท่า</span>}
            </div>
            <p className={styles.sectionSub}>
              เปรียบเทียบความถูกต้องตามเกณฑ์ แนวโน้มพัฒนาการ และความสมดุลซ้าย–ขวาของแต่ละท่าฝึก
            </p>
          </div>
        </div>

        {exerciseCards.length === 0 ? (
          <div className={styles.emptyPanel}>
            <strong>
              {rounds.length === 0
                ? "ผู้ป่วยรายนี้ยังไม่มีผลการฝึกที่บันทึกในระบบ"
                : "ไม่พบข้อมูลท่าฝึกในช่วงวันที่หรือหมวดที่เลือก"}
            </strong>
            <p>
              {rounds.length === 0
                ? "เมื่อผู้ป่วยบันทึกผลการฝึกจากหน้ากล้อง ความแม่นยำและมุมการเคลื่อนไหวจะแสดงที่นี่โดยอัตโนมัติ"
                : "ลองขยายช่วงวันที่หรือเลือกดูทุกหมวดท่าฝึก"}
            </p>
          </div>
        ) : (
          <div className={styles.exerciseGrid} data-single={exerciseCards.length === 1}>
            {exerciseCards.map(item => (
              <article className={styles.exerciseCard} data-level={item.level} key={item.code}>
                <div className={styles.exerciseCardHead}>
                  <div className={styles.exerciseCardTitleWrap}>
                    <div className={styles.exercisePills}>
                      <span className={styles.modulePill}>หมวด {item.meta.moduleNum}</span>
                      {item.singleSide && <span className={styles.sidePill}>{item.singleSide}</span>}
                    </div>
                    <h3 className={styles.exerciseCardTitle}>{item.meta.nameTh}</h3>
                    <p className={styles.exerciseCardEn}>{item.meta.nameEn}</p>
                  </div>

                  <div className={styles.accuracyBadgeWrap}>
                    <span className={styles.accuracyPill} data-level={item.level}>
                      {item.accuracy}%
                    </span>
                    {item.trendDelta !== null && (
                      <span
                        className={styles.trendDelta}
                        data-dir={item.trendDelta > 0 ? "up" : item.trendDelta < 0 ? "down" : "flat"}
                        title="เทียบกับวันแรกในช่วงที่เลือก"
                      >
                        {item.trendDelta > 0 ? (
                          <TrendingUp size={12} aria-hidden="true" />
                        ) : item.trendDelta < 0 ? (
                          <TrendingDown size={12} aria-hidden="true" />
                        ) : null}
                        <span>
                          {item.trendDelta > 0 ? `+${item.trendDelta}%` : item.trendDelta === 0 ? "คงที่" : `${item.trendDelta}%`}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className={styles.meterTrack}
                  role="progressbar"
                  aria-valuenow={item.accuracy}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`ความถูกต้อง ${item.meta.nameTh} ${item.accuracy}%`}
                >
                  <div className={styles.meterFill} data-level={item.level} style={{ width: `${item.accuracy}%` }} />
                </div>

                <div className={styles.exerciseStatsStrip}>
                  <span>
                    บันทึก <strong>{item.sets}</strong> เซต
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    ทำทั้งหมด <strong>{item.reps}</strong> ครั้ง
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    ถูกเกณฑ์ <strong>{item.correct}</strong> ครั้ง
                  </span>
                </div>

                {item.kneeAvg !== null && (
                  <div className={styles.romHighlightStrip}>
                    <span>
                      มุมเหยียดสุดเฉลี่ย <strong>{item.kneeAvg}°</strong>
                    </span>
                    {item.kneeBest !== null && (
                      <span>
                        เหยียดตรงสุด <strong>{item.kneeBest}°</strong>
                      </span>
                    )}
                    {item.kneeExcursionAvg !== null && (
                      <span>
                        ช่วงเคลื่อนไหวเฉลี่ย <strong>{item.kneeExcursionAvg}°</strong>
                      </span>
                    )}
                  </div>
                )}

                {item.hasBilateral && (
                  <div className={styles.bilateralGrid} aria-label={`เปรียบเทียบซ้ายและขวา ${item.meta.nameTh}`}>
                    <div className={styles.sideMiniTile} data-side="left">
                      <div className={styles.sideMiniHead}>
                        <span>ข้างซ้าย</span>
                        {item.leftAcc !== null && (
                          <span className={styles.sideMiniAcc} data-level={accuracyLevel(item.leftAcc)}>
                            {item.leftAcc}%
                          </span>
                        )}
                      </div>
                      <p className={styles.sideMiniMeta}>
                        {item.left.sets} เซต · ถูก {item.left.correct}/{item.left.reps} ครั้ง
                        {item.leftKneeAvg !== null ? ` · มุมเฉลี่ย ${item.leftKneeAvg}°` : ""}
                      </p>
                    </div>

                    <div className={styles.sideMiniTile} data-side="right">
                      <div className={styles.sideMiniHead}>
                        <span>ข้างขวา</span>
                        {item.rightAcc !== null && (
                          <span className={styles.sideMiniAcc} data-level={accuracyLevel(item.rightAcc)}>
                            {item.rightAcc}%
                          </span>
                        )}
                      </div>
                      <p className={styles.sideMiniMeta}>
                        {item.right.sets} เซต · ถูก {item.right.correct}/{item.right.reps} ครั้ง
                        {item.rightKneeAvg !== null ? ` · มุมเฉลี่ย ${item.rightKneeAvg}°` : ""}
                      </p>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Daily Rehab Rounds List */}
      <section className={styles.sectionCard} aria-labelledby="doctor-rounds-heading">
        <div className={styles.sectionHead}>
          <div className={styles.sectionTitleGroup}>
            <div className={styles.sectionTitleRow}>
              <h2 id="doctor-rounds-heading">
                <Calendar size={19} aria-hidden="true" />
                <span>ประวัติการฝึกรายวัน</span>
              </h2>
              <span className={styles.countPill}>{filteredRounds.length} วัน</span>
            </div>
            <p className={styles.sectionSub}>
              คลิกดูรายละเอียดของแต่ละวันเพื่อตรวจสอบกราฟมุมข้อต่อ ผลแยกรายเซต ซ้าย–ขวา และผลประเมินรายครั้ง
            </p>
          </div>
        </div>

        {filteredRounds.length === 0 ? (
          <div className={styles.emptyPanel}>
            <strong>{rounds.length === 0 ? "ยังไม่มีประวัติการฝึกที่บันทึกไว้" : "ไม่พบรอบการฝึกในช่วงที่เลือก"}</strong>
            <p>
              {rounds.length === 0
                ? "ข้อมูลรายวันจะแสดงทันทีเมื่อผู้ป่วยเริ่มและกดบันทึกเซตแรก"
                : "ลองเปลี่ยนช่วงวันที่หรือหมวดท่าฝึกด้านบน"}
            </p>
          </div>
        ) : (
          <div className={styles.roundList}>
            {filteredRounds.map(round => {
              const startTime = round.startedAt ? formatHourMinute(round.startedAt) : null;
              const endTime = round.endedAt ? formatHourMinute(round.endedAt) : null;
              const timeWindow =
                startTime && endTime && startTime !== endTime
                  ? `${startTime} – ${endTime}`
                  : endTime || startTime || null;
              const accLvl = accuracyLevel(round.accuracy);
              const accTone = accLvl === "good" ? "emerald" : accLvl === "warn" ? "warn" : "danger";

              return (
                <article
                  key={round.date}
                  className={styles.roundCard}
                  data-complete={round.dayComplete}
                  id={`session-round-${round.roundNumber}`}
                >
                  <div className={styles.roundLead}>
                    <span className={styles.roundMedallion} data-complete={round.dayComplete} aria-hidden="true">
                      {round.dayComplete ? (
                        <CheckCircle2 size={21} strokeWidth={2.3} />
                      ) : (
                        <BookmarkCheck size={20} strokeWidth={2.1} />
                      )}
                    </span>

                    <div className={styles.roundBody}>
                      <div className={styles.roundTitleRow}>
                        <h3>
                          {round.date === today ? `วันนี้ · ${formatThaiDateShort(round.date)}` : formatThaiDateShort(round.date)}
                        </h3>
                        <span className={styles.statePill} data-tone={round.dayComplete ? "gold" : "blue"}>
                          {round.dayComplete && <Check size={12} strokeWidth={2.8} aria-hidden="true" />}
                          <span>{round.dayComplete ? "ครบตามแผน" : "ฝึกบางส่วน"}</span>
                        </span>
                        <span className={styles.statePill} data-tone={accTone}>
                          ถูกท่า {round.accuracy}%
                        </span>
                      </div>

                      <div className={styles.roundMetaRow}>
                        <span>รอบที่ {round.roundNumber}</span>
                        {timeWindow && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={styles.roundMetaItem}>
                              <Clock size={13} aria-hidden="true" />
                              {timeWindow}
                            </span>
                          </>
                        )}
                        {round.totalElapsedSeconds !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={styles.roundMetaItem}>
                              <Timer size={13} aria-hidden="true" />
                              เวลาฝึกจริง {formatDurationThai(round.totalElapsedSeconds)}
                            </span>
                          </>
                        )}
                      </div>

                      <div className={styles.roundExerciseChips}>
                        {round.exerciseCodes.map(code => {
                          const meta = EXERCISE_CLINICAL_META[code];
                          return (
                            <span key={code} className={styles.roundExerciseChip}>
                              {meta ? `หมวด ${meta.moduleNum} · ${meta.nameTh}` : code}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className={styles.roundRight}>
                    <div className={styles.roundStatsColumn}>
                      <div className={styles.roundStatChip}>
                        <span>เซตตามแผน</span>
                        <strong>
                          {round.completedSets} / {round.requiredSets}
                        </strong>
                      </div>
                      <div className={styles.roundStatChip}>
                        <span>จำนวนครั้ง</span>
                        <strong>
                          {round.correctReps} / {round.actualReps}
                        </strong>
                      </div>
                    </div>

                    <Link
                      href={`/doctor/patients/${profile.patient_id}/sessions/${round.representativeSessionId}`}
                      className={styles.detailCta}
                      id={`btn-detail-session-${round.roundNumber}`}
                    >
                      <span>ดูผลละเอียด</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
