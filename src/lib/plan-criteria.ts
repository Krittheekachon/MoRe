import type { ExerciseDefinition } from "./pose/exercise-definition";
import type { PlanCriteriaSideView } from "./training-types";
import { reversedKneeRange } from "./pose/knee-angle";

export const PLAN_CRITERIA_PHASES = ["start", "departure", "peak", "return", "torso"] as const;
export type PlanCriteriaPhase = (typeof PLAN_CRITERIA_PHASES)[number];
export type PlanCriteriaSide = "left" | "right";
export type PlanCriteriaRangeRow = { phase: string; side: string; source: string; min_value: unknown; max_value: unknown };

export const PLAN_CRITERIA_PHASE_LABELS: Record<PlanCriteriaPhase, string> = {
  start: "ท่าเริ่มต้น",
  departure: "จุดเริ่มนับ",
  peak: "ช่วงเหยียดสุด (นับถูก)",
  return: "กลับท่าเริ่มต้น",
  torso: "ลำตัว–ต้นขา",
};

// Medical convention for the knee: 0° = fully extended, flexion increases.
// Legacy-only conversion helpers for version 1 included-angle records.
// Current version 2 criteria, API and UI already use knee flexion.
export function kneeIncludedToFlexion(degrees: number) { return 180 - degrees; }
export function kneeFlexionToIncluded(degrees: number) { return 180 - degrees; }
export function kneeRangeToFlexion(range: { min: number; max: number }) {
  return { min: kneeIncludedToFlexion(range.max), max: kneeIncludedToFlexion(range.min) };
}
export function kneeRangeFromFlexion(range: { min: number; max: number }) {
  return { min: kneeFlexionToIncluded(range.max), max: kneeFlexionToIncluded(range.min) };
}

const numeric = (value: unknown) => {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export function medicalPlanRanges(ranges: PlanCriteriaRangeRow[], storedDefinitionVersion: number): PlanCriteriaRangeRow[] {
  if (![1, 2].includes(storedDefinitionVersion)) throw new Error("Unknown knee angle definition version; preserve original criteria");
  return ranges.map(row => {
    if (storedDefinitionVersion !== 1 || row.source !== "image-2d" || row.phase === "torso") return row;
    const min = numeric(row.min_value), max = numeric(row.max_value);
    if (row.phase === "departure") return { ...row, min_value: min === null ? null : 180 - min };
    return min === null || max === null ? row : { ...row, min_value: reversedKneeRange({ min, max }).min, max_value: reversedKneeRange({ min, max }).max };
  });
}

export function effectivePlanCriteria(definition: ExerciseDefinition, ranges: PlanCriteriaRangeRow[], storedDefinitionVersion = definition.definitionVersion): PlanCriteriaSideView[] {
  const normalized = definition.angleConvention === "knee-flexion" ? medicalPlanRanges(ranges, storedDefinitionVersion) : ranges;
  return (["left", "right"] as const).map(side => {
    const preparation = definition.preparationBySide?.[side];
    const base = {
      start: { ...definition.start },
      departureMin: definition.departureMin,
      peak: { ...definition.correctPeak },
      returned: { ...(definition.returned ?? definition.start) },
      torso: { ...(preparation?.torsoThigh ?? { min: 0, max: 180 }) },
    };
    const view: PlanCriteriaSideView = { side, ...base, base: structuredClone(base), overridden: [] };
    for (const range of normalized.filter(row => row.side === side && row.source === "image-2d")) {
      const min = numeric(range.min_value);
      const max = numeric(range.max_value);
      if (range.phase === "start" && min !== null && max !== null) view.start = { min, max };
      else if (range.phase === "peak" && min !== null && max !== null) view.peak = { min, max };
      else if (range.phase === "return" && min !== null && max !== null) view.returned = { min, max };
      else if (range.phase === "departure" && min !== null) view.departureMin = min;
      else if (range.phase === "torso" && min !== null && max !== null) view.torso = { min, max };
      else continue;
      if (!view.overridden.includes(range.phase)) view.overridden.push(range.phase);
    }
    return view;
  });
}
