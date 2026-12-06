import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "../prisma";
import { bindExerciseCriteria, type ExerciseDefinition } from "./exercise-definition";
import { seatedLegRaise } from "./exercises/seated-leg-raise";
import { poseLandmarkNames } from "./landmarks";
import type { PoseCriteria, Side } from "./types";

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

  return bindExerciseCriteria(definition, side, {
    metricId: metric.id,
    checkpointIds: { start: start.id, peak: peak.id, returned: returned.id },
  });
}
