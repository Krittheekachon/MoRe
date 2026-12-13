import type { ExerciseDefinition } from "../exercise-definition";
import { cameraKneeExtension, legacyV7CameraKneeExtension } from "./camera-knee-extension";

// Active seated knee-extension criteria for catalog exercise `seated-leg-raise`.
// Thresholds (torso 80-130 deg, knee start 60-115 deg, return 60-118 deg,
// departure >= 125 deg, correct peak 155-180 deg) are updated here and in
// `prisma/seed.mjs` whenever the doctor adjusts clinical requirements.
export const legacyV1SeatedLegRaise: ExerciseDefinition = {
  ...legacyV7CameraKneeExtension,
  exerciseCode: "seated-leg-raise",
  definitionVersion: 1,
  criteriaVersion: 1,
};

export const seatedLegRaise: ExerciseDefinition = {
  ...cameraKneeExtension,
  exerciseCode: "seated-leg-raise",
  definitionVersion: 1,
  criteriaVersion: 2,
};
