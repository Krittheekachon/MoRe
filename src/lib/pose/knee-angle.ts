import type { ExerciseDefinition } from "./exercise-definition";
import type { PoseCriteria, Range } from "./types";

/** Unsigned 3-point geometry cannot distinguish hyperextension from flexion. */
export function includedToKneeFlexion(angle: number | null): number | null {
  return angle !== null && Number.isFinite(angle) && angle >= 0 && angle <= 180 ? 180 - angle : null;
}

export function reversedKneeRange(range: Range): Range {
  return { min: 180 - range.max, max: 180 - range.min };
}

export function isKneeFlexion(criteria: Pick<PoseCriteria, "angleConvention">) {
  return criteria.angleConvention === "knee-flexion";
}

/** A versioned representation change, not a change to the movement thresholds. */
export function flexionDefinition(legacy: ExerciseDefinition, criteriaVersion: number): ExerciseDefinition {
  return { ...legacy, angleConvention: "knee-flexion", definitionVersion: 2, criteriaVersion,
    start: reversedKneeRange(legacy.start), returned: reversedKneeRange(legacy.returned ?? legacy.start),
    departureMin: 180 - legacy.departureMin, correctPeak: reversedKneeRange(legacy.correctPeak) };
}

export type StoredAngleMetric = {
  definition_version: number; metric_code: string; landmark_a: string; landmark_b: string;
  landmark_c: string | null; reference_axis: string | null; label_th: string;
};

/** Only positively identified, versioned MoRe knee definitions may be converted. */
export function kneeMetricConvention(exerciseCode: string, metric: StoredAngleMetric): "included" | "knee-flexion" | "other-joint" | "unknown" {
  const side = metric.landmark_b === "LEFT_KNEE" ? "left" : metric.landmark_b === "RIGHT_KNEE" ? "right" : null;
  const prefix = exerciseCode === "seated-leg-raise" ? "knee" : exerciseCode === "demo-knee-extension" ? "demo" : null;
  if (!side && !(prefix && metric.metric_code.startsWith(`${prefix}-`))) return "other-joint";
  if (!prefix || !side || metric.metric_code !== `${prefix}-${side}` || metric.reference_axis !== null ||
      metric.landmark_a !== `${side.toUpperCase()}_HIP` || metric.landmark_c !== `${side.toUpperCase()}_ANKLE`) return "unknown";
  return metric.definition_version === 1 ? "included" : metric.definition_version === 2 ? "knee-flexion" : "unknown";
}

export function historicalKneeAngle(value: number | null, convention: ReturnType<typeof kneeMetricConvention>): number | null {
  if (value === null || !Number.isFinite(value) || value < 0 || value > 180 || convention === "unknown") return null;
  return convention === "included" ? includedToKneeFlexion(value) : value;
}
