import "server-only";
import { exerciseDisplayName } from "./exercise-display";
import { prisma } from "./prisma";
import { AccountError } from "./account-validation";
import { isMockPlan } from "./mock-plan";
import { historicalKneeAngle, kneeMetricConvention } from "./pose/knee-angle";

export async function readResults(patientId: number, sessionId?: number) {
  const sessions = await prisma.exerciseSession.findMany({ where: { ...(sessionId ? { id: sessionId } : {}), dailyExercise: { day: { patient_id: patientId } }, sets: { some: { status: "saved" } } },
    orderBy: { started_at: "desc" }, take: sessionId ? 1 : 200, include: {
      dailyExercise: { include: { day: { select: { local_date: true } }, exercise: { select: { name_th: true, code: true } }, planExercise: { select: { version_number: true, plan: { select: { sourceTemplate: { select: { template_code: true, name_th: true } } } } } } } },
      sets: { where: { status: "saved" }, orderBy: { set_number: "asc" }, include: { repetitions: { orderBy: { rep_number: "asc" }, include: { metrics: { include: { metric: true } }, checkpointResults: { include: { checkpoint: { select: { phase: true, metric_id: true } } } } } } } },
    } });
  if (sessionId && !sessions.length) throw new AccountError("ไม่พบผลการฝึก", 404);
  return sessions.map(session => ({ id: session.id, date: session.dailyExercise.day.local_date.toISOString().slice(0, 10), startedAt: session.started_at.toISOString(), exercise: exerciseDisplayName(session.dailyExercise.exercise), code: session.dailyExercise.exercise.code,
    angleWarning: session.sets.some(set => set.repetitions.some(rep => rep.metrics.some(m => kneeMetricConvention(session.dailyExercise.exercise.code, m.metric) === "unknown"))) ? "มีข้อมูลมุมเดิมที่ยังยืนยันนิยามไม่ได้ จึงไม่แสดงหรือรวมในกราฟมุมงอเข่า" : null,
    isMock: isMockPlan(session.dailyExercise.planExercise.plan.sourceTemplate?.template_code),
    sourceTemplate: session.dailyExercise.planExercise.plan.sourceTemplate ? { code: session.dailyExercise.planExercise.plan.sourceTemplate.template_code, name: session.dailyExercise.planExercise.plan.sourceTemplate.name_th, version: session.dailyExercise.planExercise.version_number } : null,
    sets: session.sets.map(set => ({ id: set.id, number: set.set_number, target: set.target_reps, elapsed: set.elapsed_seconds, savedAt: set.saved_at?.toISOString() ?? null,
      repetitions: set.repetitions.map(rep => ({ number: rep.rep_number, side: rep.selected_side, correct: rep.is_correct, criteriaVersion: rep.criteria_version,
        metrics: rep.metrics.flatMap(metric => {
          const convention = kneeMetricConvention(session.dailyExercise.exercise.code, metric.metric);
          const peak = historicalKneeAngle(Number(metric.peak_angle_deg), convention);
          if (peak === null) return [];
          return [{ metricId: metric.metric_id, label: convention === "other-joint" ? metric.metric.label_th : `${metric.metric.landmark_b === "RIGHT_KNEE" ? "มุมงอเข่าขวา" : "มุมงอเข่าซ้าย"} (0° = เหยียดตรง)`, definitionVersion: metric.metric.definition_version, sourceConvention: convention, angleConvention: convention === "other-joint" ? "included" as const : "knee-flexion" as const, side: metric.selected_side,
            start: historicalKneeAngle(metric.start_angle_deg === null ? null : Number(metric.start_angle_deg), convention), peak,
            end: historicalKneeAngle(metric.end_angle_deg === null ? null : Number(metric.end_angle_deg), convention),
            excursion: metric.start_angle_deg === null ? null : Math.abs(Number(metric.start_angle_deg) - Number(metric.peak_angle_deg)) }];
        }),
        checkpoints: rep.checkpointResults.map(check => {
          const metric = rep.metrics.find(m => m.metric_id === check.checkpoint.metric_id)?.metric;
          const convention = metric ? kneeMetricConvention(session.dailyExercise.exercise.code, metric) : "unknown";
          return { phase: check.checkpoint.phase, passed: check.passed, value: historicalKneeAngle(check.observed_value === null ? null : Number(check.observed_value), convention) };
        }),
      })) })) }));
}
export type ResultSession = Awaited<ReturnType<typeof readResults>>[number];
