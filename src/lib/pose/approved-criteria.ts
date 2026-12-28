import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "../prisma";
import { bindExerciseCriteria, type ExerciseDefinition } from "./exercise-definition";
import { seatedLegRaise } from "./exercises/seated-leg-raise";
import { poseLandmarkNames } from "./landmarks";
import type { PoseCriteria, Side } from "./types";
import { medicalPlanRanges } from "../plan-criteria";

// Active exercise criteria definitions used for real patient recording.
// Update thresholds in each exercise file (and matching rows in prisma/seed.mjs)
// whenever clinical requirements change.
export const activeExerciseDefinitions: Readonly<Record<string, ExerciseDefinition>> = {
  [seatedLegRaise.exerciseCode]: seatedLegRaise,
};

// Optional static overrides (kept empty unless an exercise uses pre-bound IDs).
export const approvedPoseCriteria: Readonly<Record<string, Readonly<Record<"left" | "right", PoseCriteria>>>> = {};

export function hasExerciseCriteria(exerciseCode: string): boolean {
  return Boolean(approvedPoseCriteria[exerciseCode] || activeExerciseDefinitions[exerciseCode]);
}

export async function resolveExerciseCriteria(
  exerciseCode: string,
  exerciseId: number,
  side: Side,
  db: Prisma.TransactionClient | typeof prisma = prisma,
  planExerciseId?: number,
): Promise<PoseCriteria | undefined> {
  const staticCriteria = approvedPoseCriteria[exerciseCode]?.[side];
  if (staticCriteria) return staticCriteria;

  const definition = activeExerciseDefinitions[exerciseCode];
  if (!definition) return undefined;

  const [a, b, c] = definition.landmarksBySide[side];
  const metric = await db.exerciseAngleMetric.findFirst({
    where: {
      exercise_id: exerciseId,
      is_primary: true,
      definition_version: definition.definitionVersion,
      reference_axis: null,
      landmark_a: poseLandmarkNames[a],
      landmark_b: poseLandmarkNames[b],
      landmark_c: poseLandmarkNames[c],
    },
    include: {
      checkpoints: { where: { criteria_version: definition.criteriaVersion } },
    },
  });
  if (!metric) return undefined;

  const start = metric.checkpoints.find(item => item.phase === "start");
  const peak = metric.checkpoints.find(item => item.phase === "peak");
  const returned = metric.checkpoints.find(item => item.phase === "return");
  if (!start || !peak || !returned) return undefined;

  const criteria = bindExerciseCriteria(definition, side, {
    metricId: metric.id,
    checkpointIds: { start: start.id, peak: peak.id, returned: returned.id },
  });

  if (planExerciseId !== undefined) {
    const planCriteria = await db.planExerciseCriteria.findUnique({
      where: { plan_exercise_id: planExerciseId },
      include: { ranges: { where: { side, source: "image-2d" } } },
    });
    if (planCriteria && planCriteria.exercise_id === exerciseId) {
      const ranges = medicalPlanRanges(planCriteria.ranges, planCriteria.base_definition_version);
      applyPlanCriteriaOverrides(criteria, planCriteria.id, ranges.map(row => ({ phase: row.phase, min_value: row.min_value === null ? null : Number(row.min_value), max_value: row.max_value === null ? null : Number(row.max_value) })));
    }
  }

  return criteria;
}

function applyPlanCriteriaOverrides(
  criteria: PoseCriteria,
  planCriteriaId: number,
  ranges: { phase: string; min_value: Prisma.Decimal | number | null; max_value: Prisma.Decimal | number | null }[],
) {
  const numeric = (value: Prisma.Decimal | number | null | undefined) => {
    if (value === null || value === undefined) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  for (const range of ranges) {
    const min = numeric(range.min_value);
    const max = numeric(range.max_value);
    if (range.phase === "start" && min !== null && max !== null) criteria.start = { min, max };
    else if (range.phase === "peak" && min !== null && max !== null) criteria.correctPeak = { min, max };
    else if (range.phase === "return" && min !== null && max !== null) criteria.returned = { min, max };
    else if (range.phase === "departure" && min !== null) criteria.departureMin = min;
    else if (range.phase === "torso" && min !== null && max !== null && criteria.preparation) criteria.preparation = { ...criteria.preparation, torsoThigh: { min, max } };
  }
  criteria.planCriteriaId = planCriteriaId;
}
