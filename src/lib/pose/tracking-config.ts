// Engineering tracking filters, independent of clinical exercise angles/versions.
export const poseTrackingConfig = {
  minPoseDetectionConfidence: 0.6,
  minPosePresenceConfidence: 0.6,
  minTrackingConfidence: 0.6,
  acquireMs: 300,
  maxFrameGapMs: 500,
  maxNormalizedSpeed: 1.75,
  jumpAllowance: 0.07,
  // EMA time constant; 100ms frames retain ~92% of each new position.
  // Angles derive from these points: no additional angle low-pass lag.
  landmarkSmoothingMs: 40,
  referenceSegmentLength: 0.25,
  minBodyScale: 0.75,
  maxBodyScale: 2,
};

// Experimental selected-leg guards. Distances are fractions of the confirmed
// shorter leg segment per second, not pixels. 2D foreshortening is a limitation.
export const chainTrackingConfig = {
  confirmStableMs: 500, maxGapMs: 500, reacquireMs: 250,
  baselineLengthTolerance: 0.55, frameLengthAllowance: 0.22, frameLengthSpeed: 3.0,
  hipAllowance: 0.16, hipSpeed: 1.8,
  pointAllowance: 0.28, pointSpeed: 10,
  // Optional ankle/heel/toe geometry, normalized by this person's shin.
  footGeometryAllowance: 0.24, footGeometryTolerance: 0.65,
  swapSeparation: 0.25, swapMovement: 0.20, swapRatio: 0.45,
};
