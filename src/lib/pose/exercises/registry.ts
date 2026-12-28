import type { ExerciseDefinition } from "../exercise-definition";
import { medicalCameraKneeExtension } from "./camera-knee-extension";
import { seatedLegRaise } from "./seated-leg-raise";

// Register each exercise in its own file. Server DB metric/checkpoint matching
// remains mandatory before recording.
export const exerciseDefinitions: Readonly<Record<string, ExerciseDefinition>> = {
  [medicalCameraKneeExtension.exerciseCode]: medicalCameraKneeExtension,
  [seatedLegRaise.exerciseCode]: seatedLegRaise,
};
