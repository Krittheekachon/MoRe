export type TrainingExercise = {
  id: number; code: string; name: string; english: string; module: number; moduleName?: string;
  view: string | null; supportsSide: boolean; tutorial: string | null; mediaKey?: string | null;
};
export type PlanCriteriaValues = {
  start: { min: number; max: number };
  departureMin: number;
  peak: { min: number; max: number };
  returned: { min: number; max: number };
  torso: { min: number; max: number };
};
export type PlanCriteriaSideView = PlanCriteriaValues & {
  side: "left" | "right";
  overridden: string[];
  /** Exercise default before any patient-specific override. */
  base: PlanCriteriaValues;
};
export type TrainingItem = {
  id: number; exercise: TrainingExercise; side: string | null; targetSets: number;
  targetReps: number; sessionsPerDay: number; schedule: string; weekdays: number[];
  instructions: string | null;
  /** Effective knee-flexion criteria (0 = full extension); torso remains an included angle. */
  criteria?: PlanCriteriaSideView[];
};
export type TrainingTemplate = {
  id: number; code: string; name: string; description: string | null; version: number; items: TrainingItem[];
};
export type PatientTrainingPlan = {
  id: number; code: string; templateCode: string | null; templateId: number | null; name: string; description: string | null; startsAt: string | null; items: TrainingItem[];
};
export type DailyTrainingItem = {
  id: number; planId: number; exercise: TrainingExercise; side: string | null;
  targetSets: number; targetReps: number; savedSets: number; status: "not_started" | "in_progress" | "completed";
  instructions: string | null; canStart: boolean;
  completedSets?: number; progressSets?: number;
  sideProgress?: { left: { completed: number; target: number }; right: { completed: number; target: number } };
};
export type DailyTraining = {
  date: string; dayId: number | null; items: DailyTrainingItem[]; totalSets: number;
  savedSets: number; percent: number; snapshotFromPreviousPlan: boolean;
  activePlan: PatientTrainingPlan | null;
  status?: "not_started" | "in_progress" | "completed";
};
export type TrainingHistory = {
  week: { date: string; count: number }[];
  recent: { id: number; dailyId: number; date: string; exercise: string; side: string | null; reps: number; targetReps: number; seconds: number | null }[];
  summary: {
    weekReps: number;
    weekCorrect: number;
    totalRecordedDays: number;
    totalSavedSets: number;
  };
};
export function trainingHref(item: DailyTrainingItem, view: "guide" | "camera") {
  return `/patient/exercises/${encodeURIComponent(item.exercise.code)}/${view}?daily=${item.id}`;
}
