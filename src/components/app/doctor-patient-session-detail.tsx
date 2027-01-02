"use client";

import { Fragment, useMemo, useState } from "react";
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Timer,
  TrendingUp,
  XCircle,
} from "lucide-react";
import type { staffPatientData } from "@/lib/doctor-service";
import { DoctorPatientHeader } from "./doctor-patient-header";
import styles from "./doctor-clinical.module.css";

type PatientData = Awaited<ReturnType<typeof staffPatientData>>;
type SessionItem = PatientData["sessions"][number];
type SetItem = SessionItem["sets"][number];

const SIDE_LABELS: Record<string, string> = {
  left: "ข้างซ้าย",
  right: "ข้างขวา",
  both: "ทั้งสองข้าง",
  none: "ไม่แยกข้าง",
};

const PHASE_LABELS: Record<string, string> = {
  start: "ท่าเริ่มต้น",
  departure: "จังหวะออกตัว",
  peak: "จุดเหยียดสุด",
  return: "กลับท่าเริ่ม",
  torso: "มุมลำตัว",
  setup: "ตำแหน่งกล้อง",
};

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

function formatHourMinute(date: Date): string {
  if (!Number.isFinite(date.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find(p => p.type === "hour")?.value;
  const minute = parts.find(p => p.type === "minute")?.value;
  return hour && minute ? `${hour}:${minute}` : "-";
}

function formatDurationThai(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds < 0) return "-";
  const secs = Math.round(totalSeconds);
  if (secs < 60) return `${secs} วินาที`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem > 0 ? `${mins} นาที ${rem} วิ` : `${mins} นาที`;
}

function accuracyLevel(pct: number): "good" | "warn" | "danger" {
  if (pct >= 80) return "good";
  if (pct >= 60) return "warn";
  return "danger";
}

type MergedSet = SetItem & {
  sessionId: number;
  side: string | null;
  displaySetNo: number;
};

type MergedExercise = {
  code: string;
  moduleNum: number;
  nameTh: string;
  nameEn: string;
  angleWarning: string | null;
  isKneeFlexion: boolean;
  sets: MergedSet[];
  requiredSets: number | null;
  completedSets: number;
  sideProgress: PatientData["dailyAdherence"][number]["sideProgress"] | null;
};

function setMetricsSummary(set: MergedSet) {
  const peaks = set.repetitions
    .flatMap(r => r.metrics)
    .map(m => m.peak)
    .filter(v => Number.isFinite(v));
  const excursions = set.repetitions
    .flatMap(r => r.metrics)
    .map(m => m.excursion)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  return {
    avgPeak: peaks.length ? Number((peaks.reduce((a, b) => a + b, 0) / peaks.length).toFixed(1)) : null,
    minPeak: peaks.length ? Number(Math.min(...peaks).toFixed(1)) : null,
    maxPeak: peaks.length ? Number(Math.max(...peaks).toFixed(1)) : null,
    avgExcursion: excursions.length
      ? Number((excursions.reduce((a, b) => a + b, 0) / excursions.length).toFixed(1))
      : null,
  };
}

function DoctorExerciseAngleChart({
  exercise,
  hasBilateral,
}: {
  exercise: MergedExercise;
  hasBilateral: boolean;
}) {
  const [sideFilter, setSideFilter] = useState<"all" | "left" | "right">("all");
  const [viewMode, setViewMode] = useState<"sets" | "reps">("sets");
  const [hoverText, setHoverText] = useState<string | null>(null);

  const visibleSets = useMemo(() => {
    if (!hasBilateral || sideFilter === "all") return exercise.sets;
    return exercise.sets.filter(s => s.side === sideFilter);
  }, [exercise.sets, hasBilateral, sideFilter]);

  const setPoints = useMemo(() => {
    return visibleSets.map((s, idx) => {
      const m = setMetricsSummary(s);
      const sideShort = s.side === "left" ? "ซ้าย" : s.side === "right" ? "ขวา" : "";
      return {
        key: `${s.sessionId}-${s.id}`,
        index: idx,
        side: s.side,
        label: `เซต ${s.displaySetNo}${sideShort ? ` (${sideShort})` : ""}`,
        shortLabel: `S${s.displaySetNo}${sideShort ? `·${sideShort[0]}` : ""}`,
        avg: m.avgPeak,
        best: exercise.isKneeFlexion ? m.minPeak : m.maxPeak,
        min: m.minPeak,
        max: m.maxPeak,
        excursion: m.avgExcursion,
      };
    });
  }, [visibleSets, exercise.isKneeFlexion]);

  const repPoints = useMemo(() => {
    const flattened = visibleSets.flatMap(s =>
      s.repetitions.map(r => {
        const primary = r.metrics[0];
        const peak = primary && Number.isFinite(primary.peak) ? Number(primary.peak.toFixed(1)) : null;
        return {
          key: `${s.id}-${r.number}`,
          side: r.side ?? s.side,
          setNo: s.displaySetNo,
          inSetRep: r.number,
          peak,
          correct: r.correct,
        };
      }),
    );
    return flattened.map((entry, idx) => ({
      ...entry,
      globalIdx: idx + 1,
    }));
  }, [visibleSets]);

  const summary = useMemo(() => {
    const allPeaks = visibleSets
      .flatMap(s => s.repetitions.flatMap(r => r.metrics).map(m => m.peak))
      .filter(v => Number.isFinite(v));
    const allExcursions = visibleSets
      .flatMap(s => s.repetitions.flatMap(r => r.metrics).map(m => m.excursion))
      .filter((v): v is number => v !== null && Number.isFinite(v));

    return {
      count: allPeaks.length,
      avg: allPeaks.length ? (allPeaks.reduce((a, b) => a + b, 0) / allPeaks.length).toFixed(1) : null,
      min: allPeaks.length ? Math.min(...allPeaks).toFixed(1) : null,
      max: allPeaks.length ? Math.max(...allPeaks).toFixed(1) : null,
      avgExcursion: allExcursions.length
        ? (allExcursions.reduce((a, b) => a + b, 0) / allExcursions.length).toFixed(1)
        : null,
    };
  }, [visibleSets]);

  if (summary.count === 0) return null;

  const activeVals =
    viewMode === "sets"
      ? setPoints.flatMap(p => [p.avg, p.best]).filter((v): v is number => v !== null)
      : repPoints.map(p => p.peak).filter((v): v is number => v !== null);

  const rawMin = activeVals.length ? Math.min(...activeVals) : 0;
  const rawMax = activeVals.length ? Math.max(...activeVals) : 90;
  const yBottom = exercise.isKneeFlexion ? 0 : Math.max(0, Math.floor((rawMin - 8) / 10) * 10);
  const yTop = Math.min(180, Math.max(yBottom + 30, Math.ceil((rawMax + 8) / 10) * 10));
  const yStep = Math.max(10, Math.ceil((yTop - yBottom) / 4 / 5) * 5);
  const yTicks: number[] = [];
  for (let t = yBottom; t <= yTop; t += yStep) yTicks.push(t);
  if (yTicks[yTicks.length - 1] < yTop && yTop - yTicks[yTicks.length - 1] >= 5) yTicks.push(yTop);

  const padLeft = 48;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 38;
  const plotH = 166;
  const svgH = padTop + plotH + padBottom;
  const pointCount = viewMode === "sets" ? setPoints.length : repPoints.length;
  const svgW = Math.max(560, padLeft + padRight + Math.max(pointCount, 1) * (viewMode === "sets" ? 86 : 36));
  const plotW = svgW - padLeft - padRight;

  const getY = (val: number) =>
    padTop + plotH - ((Math.max(yBottom, Math.min(yTop, val)) - yBottom) / Math.max(1, yTop - yBottom)) * plotH;
  const getX = (idx: number, total: number) =>
    total <= 1 ? padLeft + plotW / 2 : padLeft + 20 + (idx / (total - 1)) * (plotW - 40);

  const setAvgCoords = setPoints
    .map((p, idx) => (p.avg !== null ? { x: getX(idx, setPoints.length), y: getY(p.avg), p } : null))
    .filter((v): v is NonNullable<typeof v> => v !== null);
  const setBestCoords = setPoints
    .map((p, idx) => (p.best !== null ? { x: getX(idx, setPoints.length), y: getY(p.best), p } : null))
    .filter((v): v is NonNullable<typeof v> => v !== null);
  const repCoords = repPoints
    .map((p, idx) => (p.peak !== null ? { x: getX(idx, repPoints.length), y: getY(p.peak), p } : null))
    .filter((v): v is NonNullable<typeof v> => v !== null);

  return (
    <div className={styles.anglePanel} aria-label={`กราฟวิเคราะห์มุมข้อต่อ ${exercise.nameTh}`}>
      <div className={styles.sectionHead}>
        <div className={styles.sectionTitleGroup}>
          <div className={styles.sectionTitleRow}>
            <h4 style={{ margin: 0, fontSize: "0.98rem", fontWeight: 800, display: "inline-flex", alignItems: "center", gap: "7px" }}>
              <TrendingUp size={17} style={{ color: "var(--ui-primary)" }} aria-hidden="true" />
              <span>{exercise.isKneeFlexion ? "วิเคราะห์มุมงอเข่า (Knee Flexion ROM)" : "วิเคราะห์มุมการเคลื่อนไหว (องศา)"}</span>
            </h4>
          </div>
          <p className={styles.sectionSub}>
            {exercise.isKneeFlexion
              ? "0° = เหยียดเข่าตรง · ค่ายิ่งใกล้ 0° แสดงว่าเหยียดเข่าได้ตรงขึ้น · ค่ารายครั้งคือมุม ณ จุดเหยียดสุด"
              : "เปรียบเทียบองศาเฉลี่ยและค่าสูงสุดในแต่ละเซตและรายครั้ง"}
          </p>
        </div>

        <div className={styles.filterGroup}>
          {hasBilateral && (
            <div className={styles.segmented} role="group" aria-label="กรองข้างในกราฟ">
              {(
                [
                  ["all", "ทั้งสองข้าง"],
                  ["left", "ซ้าย"],
                  ["right", "ขวา"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={sideFilter === val}
                  onClick={() => setSideFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className={styles.segmented} role="group" aria-label="แกนแนวนอนของกราฟ">
            <button type="button" aria-pressed={viewMode === "sets"} onClick={() => setViewMode("sets")}>
              รายเซต ({setPoints.length})
            </button>
            <button type="button" aria-pressed={viewMode === "reps"} onClick={() => setViewMode("reps")}>
              รายครั้ง ({repPoints.length})
            </button>
          </div>
        </div>
      </div>

      {exercise.angleWarning && (
        <div className={styles.chartNoteBanner}>
          <Info size={15} aria-hidden="true" />
          <span>{exercise.angleWarning}</span>
        </div>
      )}

      <div className={styles.angleSummaryRow}>
        <div className={styles.angleStatPills}>
          {exercise.isKneeFlexion ? (
            <>
              <div className={styles.angleStatChip} data-accent="emerald">
                <span>เหยียดตรงสุด (Min)</span>
                <strong>{summary.min !== null ? `${summary.min}°` : "-"}</strong>
              </div>
              <div className={styles.angleStatChip} data-accent="blue">
                <span>มุมเหยียดสุดเฉลี่ย (Avg)</span>
                <strong>{summary.avg !== null ? `${summary.avg}°` : "-"}</strong>
              </div>
              {summary.avgExcursion !== null && (
                <div className={styles.angleStatChip}>
                  <span>ช่วงเคลื่อนไหวเฉลี่ย</span>
                  <strong>{summary.avgExcursion}°</strong>
                </div>
              )}
            </>
          ) : (
            <>
              <div className={styles.angleStatChip} data-accent="emerald">
                <span>องศาเฉลี่ย</span>
                <strong>{summary.avg !== null ? `${summary.avg}°` : "-"}</strong>
              </div>
              <div className={styles.angleStatChip} data-accent="blue">
                <span>องศาสูงสุด</span>
                <strong>{summary.max !== null ? `${summary.max}°` : "-"}</strong>
              </div>
              <div className={styles.angleStatChip}>
                <span>ช่วงค่า</span>
                <strong>{summary.min !== null && summary.max !== null ? `${summary.min}° – ${summary.max}°` : "-"}</strong>
              </div>
            </>
          )}
        </div>

        <div className={styles.chartLegend}>
          {viewMode === "sets" ? (
            <>
              <span className={styles.legendItem}>
                <i className={styles.swatchLineEmerald} aria-hidden="true" />
                {exercise.isKneeFlexion ? "เหยียดตรงสุด (Min)" : "องศาสูงสุด (Max)"}
              </span>
              <span className={styles.legendItem}>
                <i className={styles.swatchLineBlue} aria-hidden="true" />
                ค่าเฉลี่ย (Avg)
              </span>
            </>
          ) : (
            <>
              <span className={styles.legendItem}>
                <i className={styles.swatchEmerald} aria-hidden="true" />
                ถูกเกณฑ์ (ข้างซ้าย/รวม)
              </span>
              {hasBilateral && (
                <span className={styles.legendItem}>
                  <i className={styles.swatchBlue} aria-hidden="true" />
                  ถูกเกณฑ์ (ข้างขวา)
                </span>
              )}
              <span className={styles.legendItem}>
                <i className={styles.swatchEmerald} style={{ background: "#dc2626" }} aria-hidden="true" />
                นอกเกณฑ์ form
              </span>
            </>
          )}
          {hoverText && <span className={styles.hoverBanner}>{hoverText}</span>}
        </div>
      </div>

      <div className={styles.plotScroll}>
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className={styles.chartSvg}
          style={{ minWidth: pointCount > 8 ? `${svgW}px` : undefined }}
          role="img"
          aria-label={`กราฟมุมองศา ${exercise.nameTh}`}
        >
          {yTicks.map(tick => {
            const y = getY(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={svgW - padRight}
                  y1={y}
                  y2={y}
                  className={tick === yBottom ? styles.axisLine : styles.gridLine}
                />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" className={styles.axisTickText}>
                  {tick}°
                </text>
              </g>
            );
          })}

          {viewMode === "sets" ? (
            <>
              {setPoints.map((p, idx) => (
                <text
                  key={p.key}
                  x={getX(idx, setPoints.length)}
                  y={padTop + plotH + 22}
                  textAnchor="middle"
                  className={styles.axisLabelText}
                >
                  {p.label}
                </text>
              ))}

              {setAvgCoords.length > 1 && (
                <polyline points={setAvgCoords.map(c => `${c.x},${c.y}`).join(" ")} className={styles.lineRight} />
              )}
              {setBestCoords.length > 1 && (
                <polyline points={setBestCoords.map(c => `${c.x},${c.y}`).join(" ")} className={styles.lineLeft} />
              )}

              {setAvgCoords.map(c => (
                <circle
                  key={`avg-${c.p.key}`}
                  cx={c.x}
                  cy={c.y}
                  r={4.5}
                  className={styles.pointRight}
                  onMouseEnter={() =>
                    setHoverText(
                      `${c.p.label} · เฉลี่ย ${c.p.avg}° · ${exercise.isKneeFlexion ? `เหยียดตรงสุด ${c.p.best}°` : `สูงสุด ${c.p.best}°`}`,
                    )
                  }
                  onMouseLeave={() => setHoverText(null)}
                >
                  <title>{`${c.p.label} · เฉลี่ย ${c.p.avg}°`}</title>
                </circle>
              ))}

              {setBestCoords.map(c => (
                <circle
                  key={`best-${c.p.key}`}
                  cx={c.x}
                  cy={c.y}
                  r={5}
                  className={styles.pointLeft}
                  onMouseEnter={() =>
                    setHoverText(
                      `${c.p.label} · ${exercise.isKneeFlexion ? `เหยียดตรงสุด ${c.p.best}°` : `สูงสุด ${c.p.best}°`} · เฉลี่ย ${c.p.avg}°`,
                    )
                  }
                  onMouseLeave={() => setHoverText(null)}
                >
                  <title>{`${c.p.label} · ${exercise.isKneeFlexion ? "เหยียดตรงสุด" : "สูงสุด"} ${c.p.best}°`}</title>
                </circle>
              ))}
            </>
          ) : (
            <>
              {repPoints.map((p, idx) => {
                const showLabel = idx === 0 || idx === repPoints.length - 1 || repPoints.length <= 14 || p.globalIdx % 5 === 0;
                if (!showLabel) return null;
                return (
                  <text
                    key={p.key}
                    x={getX(idx, repPoints.length)}
                    y={padTop + plotH + 22}
                    textAnchor="middle"
                    className={styles.axisTickText}
                  >
                    #{p.globalIdx}
                  </text>
                );
              })}

              {repCoords.length > 1 && (
                <polyline points={repCoords.map(c => `${c.x},${c.y}`).join(" ")} className={styles.lineDashed} />
              )}

              {repCoords.map(c => (
                <circle
                  key={`rep-${c.p.key}`}
                  cx={c.x}
                  cy={c.y}
                  r={4.5}
                  className={
                    !c.p.correct
                      ? styles.pointBad
                      : c.p.side === "right"
                        ? styles.pointRight
                        : styles.pointLeft
                  }
                  onMouseEnter={() =>
                    setHoverText(
                      `ครั้งที่ ${c.p.globalIdx} (เซต ${c.p.setNo}${c.p.side ? ` · ${SIDE_LABELS[c.p.side] || c.p.side}` : ""}) · ${c.p.peak}° · ${c.p.correct ? "ถูกต้อง" : "นอกเกณฑ์"}`,
                    )
                  }
                  onMouseLeave={() => setHoverText(null)}
                >
                  <title>{`ครั้งที่ ${c.p.globalIdx} · ${c.p.peak}° · ${c.p.correct ? "ถูกต้อง" : "นอกเกณฑ์"}`}</title>
                </circle>
              ))}
            </>
          )}
        </svg>
      </div>
    </div>
  );
}

export function DoctorPatientSessionDetailView({
  data,
  sessionId,
}: {
  data: PatientData;
  sessionId: number;
}) {
  const { profile, plan, sessions, dailyAdherence, today } = data;
  const [expandedRepDetails, setExpandedRepDetails] = useState<Record<string, boolean>>({});

  const toggleRepDetails = (key: string) => {
    setExpandedRepDetails(prev => ({ ...prev, [key]: !prev[key] }));
  };

  // Identify target date, round number, and merge same-day sessions by exercise code
  const {
    roundNumber,
    roundDate,
    totalElapsed,
    dayStats,
    exercisesByModule,
  } = useMemo(() => {
    const dateMap = new Map<string, typeof sessions>();
    for (const s of sessions) {
      const list = dateMap.get(s.date) ?? [];
      list.push(s);
      dateMap.set(s.date, list);
    }

    const sortedDatesAsc = Array.from(dateMap.keys()).sort();
    const targetSession = sessions.find(s => s.id === sessionId) ?? sessions[0];
    const targetDate = targetSession?.date ?? sortedDatesAsc[0] ?? "";
    const rNum = sortedDatesAsc.indexOf(targetDate) + 1 || 1;
    const rSessions = (dateMap.get(targetDate) ?? []).slice().sort((a, b) => a.id - b.id);

    const dayAdhRows = dailyAdherence.filter(d => d.date === targetDate);
    const adhByCode = new Map(dayAdhRows.map(d => [d.code, d]));

    let totalSec = 0;
    let hasElapsed = false;
    let dayReps = 0;
    let dayCorrect = 0;

    const byCode = new Map<string, MergedExercise>();
    for (const s of rSessions) {
      const meta = EXERCISE_CLINICAL_META[s.code] ?? {
        moduleNum: adhByCode.get(s.code)?.module ?? 1,
        nameTh: s.exercise,
        nameEn: s.code,
      };
      const adh = adhByCode.get(s.code);
      const existing = byCode.get(s.code) ?? {
        code: s.code,
        moduleNum: meta.moduleNum,
        nameTh: meta.nameTh,
        nameEn: meta.nameEn,
        angleWarning: s.angleWarning,
        isKneeFlexion: ["seated-leg-raise", "demo-knee-extension"].includes(s.code),
        sets: [],
        requiredSets: adh?.requiredSets ?? null,
        completedSets: adh?.completedSets ?? 0,
        sideProgress: adh?.sideProgress ?? null,
      };
      if (s.angleWarning && !existing.angleWarning) existing.angleWarning = s.angleWarning;

      for (const set of s.sets) {
        if (typeof set.elapsed === "number" && Number.isFinite(set.elapsed)) {
          totalSec += set.elapsed;
          hasElapsed = true;
        }
        dayReps += set.repetitions.length;
        dayCorrect += set.repetitions.filter(r => r.correct).length;
        const setSide = set.repetitions[0]?.side ?? null;
        if (set.repetitions.some(r => r.metrics.some(m => m.angleConvention === "knee-flexion"))) {
          existing.isKneeFlexion = true;
        }
        existing.sets.push({
          ...set,
          sessionId: s.id,
          side: setSide,
          displaySetNo: 1,
        });
      }
      byCode.set(s.code, existing);
    }

    // Assign per-side sequential set numbers cleanly (so Left Set 1, 2... and Right Set 1, 2...)
    for (const ex of byCode.values()) {
      const sideCounter = new Map<string, number>();
      ex.sets.sort((a, b) => a.id - b.id);
      for (const set of ex.sets) {
        const key = set.side ?? "none";
        const next = (sideCounter.get(key) ?? 0) + 1;
        sideCounter.set(key, next);
        set.displaySetNo = next;
      }
    }

    const reqTotal = dayAdhRows.reduce((sum, r) => sum + r.requiredSets, 0);
    const compTotal = dayAdhRows.reduce((sum, r) => sum + Math.min(r.completedSets, r.requiredSets), 0);
    const dayComplete = reqTotal > 0 && compTotal >= reqTotal;

    const moduleMap = new Map<number, MergedExercise[]>();
    for (const ex of byCode.values()) {
      const list = moduleMap.get(ex.moduleNum) ?? [];
      list.push(ex);
      moduleMap.set(ex.moduleNum, list);
    }

    const grouped = Array.from(moduleMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([modNum, list]) => ({
        moduleNum: modNum,
        exercises: list,
      }));

    return {
      roundNumber: rNum,
      roundDate: targetDate,
      totalElapsed: hasElapsed ? totalSec : null,
      dayStats: {
        requiredSets: reqTotal,
        completedSets: compTotal,
        dayComplete,
        reps: dayReps,
        correct: dayCorrect,
        accuracy: dayReps > 0 ? Math.round((dayCorrect / dayReps) * 100) : 0,
      },
      exercisesByModule: grouped,
    };
  }, [sessions, sessionId, dailyAdherence]);

  const dateThai = formatThaiDateShort(roundDate);
  const accLvl = accuracyLevel(dayStats.accuracy);

  const renderSetTable = (
    ex: MergedExercise,
    sets: MergedSet[],
    tableLabel: string,
    hideSideCol = false,
  ) => (
    <div className={styles.tableWrap}>
      <table className={styles.clinicalTable} aria-label={tableLabel}>
        <thead>
          <tr>
            <th scope="col">เซต</th>
            {!hideSideCol && <th scope="col">ข้าง</th>}
            <th scope="col">จำนวนครั้ง (ถูกเกณฑ์)</th>
            <th scope="col">{ex.isKneeFlexion ? "มุมเหยียดสุดเฉลี่ย" : "องศาเฉลี่ย"}</th>
            <th scope="col">{ex.isKneeFlexion ? "เหยียดตรงสุด (Min)" : "องศาสูงสุด"}</th>
            <th scope="col">ช่วงเวลา</th>
            <th scope="col">เวลาฝึก</th>
            <th scope="col">รายครั้ง</th>
          </tr>
        </thead>
        <tbody>
          {sets.map(set => {
            const setActual = set.repetitions.length;
            const setCorrect = set.repetitions.filter(r => r.correct).length;
            const setComplete = setActual >= set.target;
            const m = setMetricsSummary(set);
            const bestVal = ex.isKneeFlexion ? m.minPeak : m.maxPeak;

            let timeWindowStr = "-";
            if (set.savedAt) {
              const end = new Date(set.savedAt);
              if (Number.isFinite(end.getTime())) {
                if (typeof set.elapsed === "number" && Number.isFinite(set.elapsed) && set.elapsed > 0) {
                  const start = new Date(end.getTime() - set.elapsed * 1000);
                  timeWindowStr = `${formatHourMinute(start)} – ${formatHourMinute(end)} น.`;
                } else {
                  timeWindowStr = `${formatHourMinute(end)} น.`;
                }
              }
            }

            const repKey = `${ex.code}-set-${set.id}`;
            const isExpanded = !!expandedRepDetails[repKey];

            return (
              <Fragment key={set.id}>
                <tr className={setComplete ? styles.setRowComplete : undefined}>
                  <td>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <strong>เซต {set.displaySetNo}</strong>
                      <span className={styles.statePill} data-tone={setComplete ? "gold" : "blue"}>
                        {setComplete && <Check size={11} strokeWidth={2.8} aria-hidden="true" />}
                        <span>{setComplete ? "ครบ" : "บางส่วน"}</span>
                      </span>
                    </div>
                  </td>
                  {!hideSideCol && <td>{set.side ? SIDE_LABELS[set.side] || set.side : "ไม่แยกข้าง"}</td>}
                  <td>
                    <strong>{setActual}</strong> / {set.target} ครั้ง{" "}
                    {setActual > 0 && (
                      <span style={{ color: "var(--ui-muted)" }}>(ถูก {setCorrect})</span>
                    )}
                  </td>
                  <td>
                    <strong>{m.avgPeak !== null ? `${m.avgPeak}°` : "-"}</strong>
                  </td>
                  <td>
                    <strong>{bestVal !== null ? `${bestVal}°` : "-"}</strong>
                  </td>
                  <td>{timeWindowStr}</td>
                  <td>{formatDurationThai(set.elapsed)}</td>
                  <td>
                    {setActual > 0 ? (
                      <button
                        type="button"
                        className={styles.expandRepBtn}
                        onClick={() => toggleRepDetails(repKey)}
                        aria-expanded={isExpanded}
                      >
                        <span>{isExpanded ? "ซ่อน" : "ดูรายครั้ง"}</span>
                        {isExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                      </button>
                    ) : (
                      <span style={{ color: "var(--ui-muted)" }}>-</span>
                    )}
                  </td>
                </tr>

                {isExpanded && setActual > 0 && (
                  <tr>
                    <td colSpan={hideSideCol ? 7 : 8} className={styles.repDetailCell}>
                      <table
                        className={styles.repSubTable}
                        aria-label={`รายละเอียดรายครั้งของ เซต ${set.displaySetNo}`}
                      >
                        <thead>
                          <tr>
                            <th scope="col">ครั้งที่</th>
                            <th scope="col">มุมเริ่ม</th>
                            <th scope="col">{ex.isKneeFlexion ? "มุมเหยียดสุด" : "มุมสูงสุด"}</th>
                            <th scope="col">มุมจบ</th>
                            <th scope="col">ช่วงเคลื่อนไหว</th>
                            <th scope="col">ผลประเมิน form</th>
                            <th scope="col">จุดที่ต้องแก้ไข</th>
                          </tr>
                        </thead>
                        <tbody>
                          {set.repetitions.map(rep => {
                            const metric = rep.metrics[0];
                            const failedCheckpoints = rep.checkpoints.filter(c => !c.passed);
                            return (
                              <tr key={rep.number}>
                                <td>
                                  <strong>#{rep.number}</strong>
                                </td>
                                <td>{metric?.start !== null && metric?.start !== undefined ? `${metric.start.toFixed(1)}°` : "-"}</td>
                                <td>
                                  <strong>{metric ? `${metric.peak.toFixed(1)}°` : "-"}</strong>
                                </td>
                                <td>{metric?.end !== null && metric?.end !== undefined ? `${metric.end.toFixed(1)}°` : "-"}</td>
                                <td>
                                  {metric?.excursion !== null && metric?.excursion !== undefined
                                    ? `${metric.excursion.toFixed(1)}°`
                                    : "-"}
                                </td>
                                <td>
                                  {rep.correct ? (
                                    <span className={styles.passBadge}>
                                      <CheckCircle2 size={14} aria-hidden="true" />
                                      ถูกต้อง
                                    </span>
                                  ) : (
                                    <span className={styles.failBadge}>
                                      <XCircle size={14} aria-hidden="true" />
                                      นอกเกณฑ์
                                    </span>
                                  )}
                                </td>
                                <td>
                                  {rep.correct ? (
                                    <span style={{ color: "var(--ui-muted)" }}>ผ่านทุกเกณฑ์</span>
                                  ) : failedCheckpoints.length > 0 ? (
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                                      {failedCheckpoints.map((cp, i) => (
                                        <span key={`${cp.phase}-${i}`} className={styles.checkpointChip}>
                                          {PHASE_LABELS[cp.phase] || cp.phase}
                                          {cp.value !== null ? ` (${cp.value.toFixed(0)}°)` : ""}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span style={{ color: "var(--ui-muted)" }}>ไม่ถึงช่วงมุมเป้าหมาย</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className={styles.page}>
      <DoctorPatientHeader
        profile={profile}
        plan={plan}
        treatmentStatus={data.treatmentStatus}
        activeTab="assessments"
        backHref={`/doctor/patients/${profile.patient_id}/assessments`}
        backLabel="กลับหน้าผลการฟื้นฟู"
        subCrumb={`รอบที่ ${roundNumber} · ${dateThai}`}
      />

      {/* Round Clinical Summary Banner */}
      <section
        className={styles.roundBanner}
        data-complete={dayStats.dayComplete || undefined}
        aria-label="สรุปรอบการฝึกวันนี้"
      >
        <div className={styles.roundBannerCopy}>
          <div className={styles.roundBannerTitleRow}>
            <h2>
              รอบที่ {roundNumber} · {roundDate === today ? `วันนี้ (${dateThai})` : dateThai}
            </h2>
            <span className={styles.statePill} data-tone={dayStats.dayComplete ? "gold" : "blue"}>
              {dayStats.dayComplete && <Check size={12} strokeWidth={2.8} aria-hidden="true" />}
              <span>{dayStats.dayComplete ? "ครบตามแผน" : "ฝึกบางส่วน"}</span>
            </span>
            <span
              className={styles.statePill}
              data-tone={accLvl === "good" ? "emerald" : accLvl === "warn" ? "warn" : "danger"}
            >
              ถูกท่า {dayStats.accuracy}%
            </span>
          </div>
          <div className={styles.roundMetaRow}>
            <span className={styles.roundMetaItem}>
              <Timer size={14} aria-hidden="true" />
              เวลาฝึกจริงรวม {formatDurationThai(totalElapsed)}
            </span>
            {dayStats.requiredSets > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  เซตครบตามแผน <strong>{dayStats.completedSets} / {dayStats.requiredSets}</strong> เซต
                </span>
              </>
            )}
          </div>
        </div>

        <div className={styles.roundBannerMetrics}>
          <div className={styles.roundStatChip}>
            <span>ทำทั้งหมด</span>
            <strong>{dayStats.reps} ครั้ง</strong>
          </div>
          <div className={styles.roundStatChip}>
            <span>ทำถูกเกณฑ์</span>
            <strong>
              {dayStats.correct} ครั้ง ({dayStats.accuracy}%)
            </strong>
          </div>
        </div>
      </section>

      {/* Exercises Grouped by Module */}
      {exercisesByModule.map(mod => (
        <section key={mod.moduleNum} className={styles.page} aria-label={`หมวด ${mod.moduleNum}`}>
          {mod.exercises.map(ex => {
            const totalReps = ex.sets.reduce((n, s) => n + s.repetitions.length, 0);
            const totalCorrect = ex.sets.reduce((n, s) => n + s.repetitions.filter(r => r.correct).length, 0);
            const exAcc = totalReps > 0 ? Math.round((totalCorrect / totalReps) * 100) : 0;
            const exLvl = accuracyLevel(exAcc);
            const exSec = ex.sets.reduce((n, s) => n + (s.elapsed ?? 0), 0);

            const leftSets = ex.sets.filter(s => s.side === "left");
            const rightSets = ex.sets.filter(s => s.side === "right");
            const otherSets = ex.sets.filter(s => s.side !== "left" && s.side !== "right");
            const hasBilateral = leftSets.length > 0 && rightSets.length > 0;

            const sideSummary = (sideSets: MergedSet[], sideKey: "left" | "right") => {
              const reps = sideSets.reduce((n, s) => n + s.repetitions.length, 0);
              const correct = sideSets.reduce((n, s) => n + s.repetitions.filter(r => r.correct).length, 0);
              const acc = reps > 0 ? Math.round((correct / reps) * 100) : null;
              const peaks = sideSets
                .flatMap(s => s.repetitions.flatMap(r => r.metrics).map(m => m.peak))
                .filter(v => Number.isFinite(v));
              const avgDeg = peaks.length ? (peaks.reduce((a, b) => a + b, 0) / peaks.length).toFixed(1) : null;
              const bestDeg = peaks.length
                ? (ex.isKneeFlexion ? Math.min(...peaks) : Math.max(...peaks)).toFixed(1)
                : null;
              const progress = ex.sideProgress?.[sideKey];
              return { reps, correct, acc, avgDeg, bestDeg, progress };
            };

            const leftStat = hasBilateral ? sideSummary(leftSets, "left") : null;
            const rightStat = hasBilateral ? sideSummary(rightSets, "right") : null;

            return (
              <article
                key={ex.code}
                className={styles.sessionExerciseCard}
                id={`exercise-detail-${ex.code}`}
              >
                <div className={styles.sessionExTop}>
                  <div className={styles.sessionExIdentity}>
                    <div className={styles.sessionExIcon} aria-hidden="true">
                      <Activity size={24} strokeWidth={2} />
                    </div>
                    <div className={styles.sessionExHeading}>
                      <div className={styles.exercisePills}>
                        <span className={styles.modulePill}>หมวด {ex.moduleNum}</span>
                        {hasBilateral && <span className={styles.sidePill}>ทั้งสองข้าง (ซ้าย / ขวา)</span>}
                      </div>
                      <h3>{ex.nameTh}</h3>
                      <p className={styles.exerciseCardEn}>{ex.nameEn}</p>
                      <div className={styles.sessionExMetricsStrip}>
                        <span className={styles.metricBadge}>
                          <Clock size={12} aria-hidden="true" />
                          เวลาฝึก <strong>{formatDurationThai(exSec)}</strong>
                        </span>
                        <span className={styles.metricBadge}>
                          บันทึก <strong>{ex.sets.length} เซต</strong>
                          {ex.requiredSets ? ` (เป้า ${ex.requiredSets} เซต)` : ""}
                        </span>
                        <span className={styles.metricBadge}>
                          ทำทั้งหมด <strong>{totalReps} ครั้ง</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.sessionAccuracyBox}>
                    <div className={styles.sessionAccuracyHead}>
                      <span>ความถูกต้องตามเกณฑ์</span>
                      <strong>{exAcc}%</strong>
                    </div>
                    <div
                      className={styles.meterTrack}
                      role="progressbar"
                      aria-valuenow={exAcc}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div className={styles.meterFill} data-level={exLvl} style={{ width: `${exAcc}%` }} />
                    </div>
                    <span className={styles.kpiSub}>
                      ถูกเกณฑ์ {totalCorrect} จาก {totalReps} ครั้ง
                    </span>
                  </div>
                </div>

                {/* Left vs Right Clinical Comparison Panel (when bilateral) */}
                {hasBilateral && leftStat && rightStat && (
                  <div className={styles.sideCompareGrid} aria-label="เปรียบเทียบข้างซ้ายและข้างขวา">
                    {(
                      [
                        { key: "left" as const, label: "ข้างซ้าย", stat: leftStat, count: leftSets.length },
                        { key: "right" as const, label: "ข้างขวา", stat: rightStat, count: rightSets.length },
                      ]
                    ).map(item => (
                      <div key={item.key} className={styles.sideCompareCard} data-side={item.key}>
                        <div className={styles.sideCompareHead}>
                          <h4>
                            <span className={styles.sideDot} data-side={item.key} aria-hidden="true" />
                            <span>{item.label}</span>
                          </h4>
                          {item.stat.progress ? (
                            <span
                              className={styles.statePill}
                              data-tone={item.stat.progress.completed >= item.stat.progress.target ? "gold" : "blue"}
                            >
                              ครบ {item.stat.progress.completed} / {item.stat.progress.target} เซต
                            </span>
                          ) : (
                            <span className={styles.statePill} data-tone="blue">
                              บันทึก {item.count} เซต
                            </span>
                          )}
                        </div>

                        <div className={styles.sideCompareStats}>
                          <div className={styles.sideCompareStat}>
                            <span>ความถูกต้อง</span>
                            <strong>{item.stat.acc !== null ? `${item.stat.acc}%` : "-"}</strong>
                          </div>
                          <div className={styles.sideCompareStat}>
                            <span>{ex.isKneeFlexion ? "เหยียดตรงสุด" : "องศาสูงสุด"}</span>
                            <strong>{item.stat.bestDeg !== null ? `${item.stat.bestDeg}°` : "-"}</strong>
                          </div>
                          <div className={styles.sideCompareStat}>
                            <span>มุมเฉลี่ย</span>
                            <strong>{item.stat.avgDeg !== null ? `${item.stat.avgDeg}°` : "-"}</strong>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Clinically Accurate Angle Progression Chart */}
                <DoctorExerciseAngleChart exercise={ex} hasBilateral={hasBilateral} />

                {/* Per-Set Table (Grouped by Side when Bilateral) */}
                {hasBilateral ? (
                  <>
                    <div className={styles.sideTableBlock}>
                      <div className={styles.sideTableTitle}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                          <span className={styles.sideDot} data-side="left" aria-hidden="true" />
                          <span>รายการเซต · ข้างซ้าย ({leftSets.length} เซต)</span>
                        </span>
                      </div>
                      {renderSetTable(ex, leftSets, `รายละเอียดเซตข้างซ้าย ${ex.nameTh}`, true)}
                    </div>

                    <div className={styles.sideTableBlock}>
                      <div className={styles.sideTableTitle}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                          <span className={styles.sideDot} data-side="right" aria-hidden="true" />
                          <span>รายการเซต · ข้างขวา ({rightSets.length} เซต)</span>
                        </span>
                      </div>
                      {renderSetTable(ex, rightSets, `รายละเอียดเซตข้างขวา ${ex.nameTh}`, true)}
                    </div>

                    {otherSets.length > 0 && (
                      <div className={styles.sideTableBlock}>
                        <div className={styles.sideTableTitle}>
                          <span>รายการเซต · ไม่ระบุข้าง ({otherSets.length} เซต)</span>
                        </div>
                        {renderSetTable(ex, otherSets, `รายละเอียดเซตไม่ระบุข้าง ${ex.nameTh}`, false)}
                      </div>
                    )}
                  </>
                ) : (
                  renderSetTable(ex, ex.sets, `รายละเอียดเซต ${ex.nameTh}`, false)
                )}
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}
