export type Range = { min: number; max: number };
export type Side = "left" | "right";
export type PreparationCriteria = {
  side: Side; shoulder: number; heel: number; foot: number; oppositeHip: number; oppositeKnee: number;
  facingSign: number; torsoThigh: Range; maxThighTilt: number; maxTorsoTilt: number;
  minDirection: number; minDepthDelta: number; maxSideWidth: number; maxHipDrift: number;
  stableMs: number; guidanceStableMs: number;
  postureGuidanceOnly?: boolean; lockOrientation?: boolean; graceMs?: number; edgeTolerance?: number;
  singleSideOrientation?: boolean;
  maintainTorsoRange?: boolean;
    seatedMaxThighTilt?: number;
};
export type PoseCriteria = {
  exerciseCode: string;
  engine?: "angle-return";
  /** Missing on legacy definitions (included angle); version 2 knee metrics use flexion. */
  angleConvention?: "included" | "knee-flexion";
  metricId: number;
  definitionVersion: number;
  criteriaVersion: number;
  landmarks: [number, number, number];
  coordinates: "image-2d" | "world-3d";
  start: Range;
  returned?: Range;
  preparation?: PreparationCriteria;
  /** Legacy name: >= for increasing included angles, <= for knee-extension flexion. */
  departureMin: number;
  correctPeak: Range;
  stableMs: number;
  stabilityGraceMs?: number;
  stabilityEdgeTolerance?: number;
  maxGapMs: number;
  minVisibility: number;
  checkpointIds: { start: number; peak: number; returned: number };
  /** Per-patient plan criteria row that supplied angle overrides, when present. */
  planCriteriaId?: number;
};
export type CompletedRep = { startedAt: number; completedAt: number; startAngle: number; peakAngle: number; endAngle: number; confidence: number };
export type SaveSetInput = { side: Side; metricId: number; definitionVersion: number; criteriaVersion: number; elapsedSeconds: number; repetitions: CompletedRep[]; baseReps?: number };
export type PosePoint = { x: number; y: number; z: number; visibility?: number; presence?: number };
export type RecordingSlot = { sessionId: number; setId: number; setNumber: number; targetReps: number; repetitions?: CompletedRep[]; elapsedSeconds?: number; baseReps?: number };
export type SavedSet = { setId: number; reps: number; correctReps: number; setNumber: number; targetReps: number; setCompleted: boolean; exerciseCompleted: boolean; dayCompleted: boolean; savedSets: number; completedSets?: number; targetSets: number; maxAngle: number | null; averageAngle: number | null };
