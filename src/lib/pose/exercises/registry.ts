import type { ExerciseDefinition } from "../exercise-definition";
import { cameraKneeExtension } from "./camera-knee-extension";
import { seatedLegRaise } from "./seated-leg-raise";

// Register each exercise in its own file. Server DB metric/checkpoint matching
// remains mandatory before recording.
export const exerciseDefinitions: Readonly<Record<string, ExerciseDefinition>> = {
  [cameraKneeExtension.exerciseCode]: cameraKneeExtension,
  [seatedLegRaise.exerciseCode]: seatedLegRaise,
};
