import type { ExerciseDefinition } from "../exercise-definition";
import { cameraKneeExtension, legacyV7CameraKneeExtension } from "./camera-knee-extension";
import { flexionDefinition } from "../knee-angle";

// Legacy definitions below remain immutable. Current medical version is exported
// at the end: start 65–120, departure <=55, target 0–25, return 62–120 flexion;
// torso 80–130 remains an included shoulder–hip–knee angle.
export const legacyV1SeatedLegRaise: ExerciseDefinition = {
  ...legacyV7CameraKneeExtension,
  exerciseCode: "seated-leg-raise",
  definitionVersion: 1,
  criteriaVersion: 1,
};

export const legacyV2SeatedLegRaise: ExerciseDefinition = {
  ...cameraKneeExtension,
  exerciseCode: "seated-leg-raise",
  definitionVersion: 1,
  criteriaVersion: 2,
};

export const seatedLegRaise = flexionDefinition(legacyV2SeatedLegRaise, 3);
