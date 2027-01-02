import "server-only";
import { exerciseDisplayName } from "./exercise-display";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { AccountError } from "./account-validation";
import { cameraTestEnabled, demoEnabled, demoExerciseCode, isDemoPatient } from "./demo-policy";
import { mockDemoTemplateCode } from "./mock-plan";
import { trainingDay } from "./training-calendar";
import { routineNow } from "./routine-clock";
import { routineProgress } from "./routine-progress";
import { activeExerciseDefinitions } from "./pose/approved-criteria";
import { effectivePlanCriteria } from "./plan-criteria";
import type { DailyTraining, DailyTrainingItem, PatientTrainingPlan, TrainingExercise, TrainingHistory, TrainingTemplate } from "./training-types";

const exerciseRelations = { module: true } as const;
const templateRelations = {
  creator: { select: { role: true, is_active: true } },
  exercises: { orderBy: [{ sort_order: "asc" }, { id: "asc" }], include: { exercise: { include: exerciseRelations }, weekdays: true } },
} satisfies Prisma.RehabilitationTemplateInclude;
const planRelations = {
  sourceTemplate: { select: { name_th: true, template_code: true, description: true } },
  exercises: { orderBy: { id: "asc" }, include: { exercise: { include: exerciseRelations }, weekdays: true, criteria: { include: { ranges: true } } } },
} as const;
type Template = Prisma.RehabilitationTemplateGetPayload<{ include: typeof templateRelations }>;
type Plan = Prisma.RehabilitationPlanGetPayload<{ include: typeof planRelations }>;
type Exercise = Prisma.ExerciseGetPayload<{ include: typeof exerciseRelations }>;

function exerciseDTO(exercise: Exercise): TrainingExercise {
  return { id: exercise.id, code: exercise.code, name: exerciseDisplayName(exercise), english: exercise.name_en || "", module: exercise.module.module_number, moduleName: exercise.module.name_th, view: exercise.camera_view, supportsSide: exercise.supports_side_selection, tutorial: exercise.tutorial_steps, mediaKey: exercise.tutorial_media_key };
}

function validTemplate(template: Template) {
  if (!template.is_active || !template.creator.is_active || !["doctor", "therapist", "admin"].includes(template.creator.role) || !template.exercises.length) return false;
  const ids = new Set<number>();
  return template.exercises.every(item => {
    if (ids.has(item.exercise_id)) return false;
    ids.add(item.exercise_id);
    return item.exercise.is_active && item.exercise.module.is_active &&
      item.target_sets > 0 && item.target_reps_per_set > 0 && item.sessions_per_day > 0 && item.target_sets * item.sessions_per_day <= 32767 &&
      [null, "none", "left", "right", "both"].includes(item.selected_side) &&
      (item.exercise.supports_side_selection || item.selected_side === null || item.selected_side === "none") &&
      (item.schedule_type === "daily" || (item.schedule_type === "weekly" && item.weekdays.length > 0 && item.weekdays.every(day => day.weekday >= 1 && day.weekday <= 7)));
  });
}

function templateDTO(template: Template): TrainingTemplate {
  return { id: template.id, code: template.template_code, name: template.name_th, description: template.template_code === mockDemoTemplateCode && cameraTestEnabled() ? "แผนกลางทดสอบกล้องและ MediaPipe สำหรับทุกบัญชีคนไข้ · ไม่ใช่แผนรักษา" : template.description, version: template.version_number,
    items: template.exercises.map(item => ({ id: item.id, exercise: exerciseDTO(item.exercise), side: item.selected_side, targetSets: item.target_sets, targetReps: item.target_reps_per_set, sessionsPerDay: item.sessions_per_day, schedule: item.schedule_type, weekdays: item.weekdays.map(day => day.weekday).sort(), instructions: item.instructions })) };
}

function planDTO(plan: Plan): PatientTrainingPlan {
  const current = plan.exercises.filter(item => item.effective_to === null);
  return { id: plan.id, code: plan.plan_code, templateCode: plan.sourceTemplate?.template_code ?? null, templateId: plan.source_template_id, name: plan.sourceTemplate?.name_th || plan.plan_code, description: plan.sourceTemplate?.description ?? null, startsAt: current.length ? new Date(Math.min(...current.map(item => item.effective_from.getTime()))).toISOString() : null,
    items: plan.exercises.filter(item => item.effective_to === null).map(item => ({ id: item.id, exercise: exerciseDTO(item.exercise), side: item.selected_side, targetSets: item.target_sets, targetReps: item.target_reps_per_set, sessionsPerDay: item.sessions_per_day, schedule: item.schedule_type, weekdays: item.weekdays.map(day => day.weekday).sort(), instructions: item.instruction_override,
      ...(activeExerciseDefinitions[item.exercise.code] ? { criteria: effectivePlanCriteria(activeExerciseDefinitions[item.exercise.code], item.criteria?.ranges ?? [], item.criteria?.base_definition_version ?? activeExerciseDefinitions[item.exercise.code].definitionVersion) } : {}) })) };
}

async function lockPatient(tx: Prisma.TransactionClient, patientId: number) {
  const rows = await tx.$queryRaw<{ patient_id: number }[]>`SELECT patient_id FROM patient_profiles WHERE patient_id = ${patientId} FOR UPDATE`;
  if (!rows.length) throw new AccountError("ไม่พบข้อมูลผู้ป่วย", 403);
}

export async function listTrainingTemplates(patientId?: number) {
  const demo = patientId !== undefined && demoEnabled() && await isDemoPatient(patientId);
  const templates = await prisma.rehabilitationTemplate.findMany({ where: { is_active: true }, orderBy: [{ name_th: "asc" }, { id: "asc" }], include: templateRelations });
  return templates.filter(item => validTemplate(item) && (
    cameraTestEnabled() && item.template_code === mockDemoTemplateCode && item.exercises.length === 1 && item.exercises[0].exercise.code === demoExerciseCode ||
    (demo ? item.template_code.startsWith("DEMO-") && item.exercises.every(exercise => exercise.exercise.code === demoExerciseCode) : !item.template_code.startsWith("DEMO-") && item.exercises.every(exercise => exercise.exercise.code !== demoExerciseCode))
  )).map(templateDTO);
}

export async function readTrainingPlan(patientId: number) {
  const plan = await prisma.rehabilitationPlan.findFirst({ where: { patient_id: patientId, status: "active" }, orderBy: { id: "desc" }, include: planRelations });
  if (plan?.exercises.some(item => item.exercise.code === demoExerciseCode) && !(cameraTestEnabled() && plan.sourceTemplate?.template_code === mockDemoTemplateCode) && (!demoEnabled() || !await isDemoPatient(patientId))) return null;
  return plan ? planDTO(plan) : null;
}

export async function selectTrainingTemplate(patientId: number, templateId: number, now = new Date(), configuredBy = patientId, test?: { sets: number; reps: number; side: "left" | "right" }) {
  now = await routineNow(patientId, now);
  const allowed = await listTrainingTemplates(patientId);
  if (!allowed.some(template => template.id === templateId)) throw new AccountError("แผนนี้ยังไม่พร้อมใช้งาน", 422);
  if (test && (!cameraTestEnabled() || allowed.find(t => t.id === templateId)?.code !== mockDemoTemplateCode || !Number.isInteger(test.sets) || test.sets < 1 || test.sets > 20 || !Number.isInteger(test.reps) || test.reps < 1 || test.reps > 100 || !["left", "right"].includes(test.side))) throw new AccountError("Invalid camera test plan", 422);
  return prisma.$transaction(async tx => {
    await lockPatient(tx, patientId);
    await tx.$queryRaw`SELECT id FROM rehabilitation_templates WHERE id = ${templateId} FOR SHARE`;
    const template = await tx.rehabilitationTemplate.findUnique({ where: { id: templateId }, include: templateRelations });
    if (!template || !validTemplate(template)) throw new AccountError("แผนนี้ยังไม่พร้อมใช้งาน กรุณาติดต่อทีมรักษา", 422);
    const active = await tx.rehabilitationPlan.findMany({ where: { patient_id: patientId, status: "active" }, include: planRelations });
    if (active.length > 1) throw new AccountError("มีแผนใช้งานซ้อนกัน กรุณาติดต่อทีมรักษา", 409);
    if (active[0]?.source_template_id === templateId && (!test || active[0].exercises.every(e => e.target_sets === test.sets && e.target_reps_per_set === test.reps && e.selected_side === test.side))) return { plan: planDTO(active[0]), reused: true };
    const today = trainingDay(now);
    const snapshot = await tx.rehabilitationDay.findUnique({ where: { patient_id_local_date: { patient_id: patientId, local_date: today.storedDate } } });
    const effectiveFrom = snapshot ? today.next : now;
    for (const old of active) {
      await tx.planExercise.updateMany({ where: { plan_id: old.id, effective_to: null, effective_from: { lt: effectiveFrom } }, data: { effective_to: effectiveFrom } });
      // A same-day replacement may supersede a plan that has not started yet.
      await tx.rehabilitationPlan.update({ where: { id: old.id }, data: { status: "ended", updated_at: now } });
    }
    const plan = await tx.rehabilitationPlan.create({ data: {
      plan_code: `MP-${randomUUID()}`, patient_id: patientId, created_by: configuredBy,
      source_template_id: template.id, created_at: now, updated_at: now,
      exercises: { create: template.exercises.map(item => ({
        source_template_exercise_id: item.id, exercise_id: item.exercise_id, selected_side: test?.side ?? item.selected_side,
        target_sets: test?.sets ?? item.target_sets, target_reps_per_set: test?.reps ?? item.target_reps_per_set, sessions_per_day: item.sessions_per_day,
        schedule_type: item.schedule_type, effective_from: effectiveFrom, version_number: template.version_number,
        configured_by: configuredBy, instruction_override: test ? `โหมดทดสอบกล้อง · ขา${test.side === "left" ? "ซ้าย" : "ขวา"} ${test.sets} เซต × ${test.reps} ครั้ง · เริ่ม 75–105° เหยียด ≥120° แล้วกลับ · เกณฑ์ทดสอบซอฟต์แวร์เท่านั้น` : item.instructions,
        weekdays: { create: item.weekdays.map(day => ({ weekday: day.weekday })) },
      })) },
    }, include: planRelations });
    return { plan: planDTO(plan), reused: false };
  }, { timeout: 10000 });
}

async function ensureTrainingDay(patientId: number, now: Date) {
  const today = trainingDay(now);
  return prisma.$transaction(async tx => {
    await lockPatient(tx, patientId);
    const existing = await tx.rehabilitationDay.findUnique({ where: { patient_id_local_date: { patient_id: patientId, local_date: today.storedDate } } });
    if (existing) return existing.id;
    const plans = await tx.rehabilitationPlan.findMany({ where: { patient_id: patientId, status: "active" }, select: { id: true } });
    if (plans.length > 1) throw new AccountError("มีแผนใช้งานซ้อนกัน กรุณาติดต่อทีมรักษา", 409);
    // Do not freeze an empty day before the patient's first plan selection.
    if (!plans.length) return null;
    const assigned = await tx.planExercise.findMany({
      where: { plan_id: { in: plans.map(plan => plan.id) }, effective_from: { lte: now }, OR: [{ effective_to: null }, { effective_to: { gt: now } }] },
      orderBy: { id: "asc" }, include: { weekdays: true },
    });
    const scheduled = assigned.filter(item => item.schedule_type === "daily" || (item.schedule_type === "weekly" && item.weekdays.some(day => day.weekday === today.weekday)));
    if (scheduled.some(item => item.target_sets * item.sessions_per_day > 32767)) throw new AccountError("เป้าหมายรายวันไม่ถูกต้อง กรุณาติดต่อทีมรักษา", 422);
    const day = await tx.rehabilitationDay.create({ data: {
      patient_id: patientId, local_date: today.storedDate,
      dailyExercises: { create: scheduled.map(item => ({ plan_exercise_id: item.id, exercise_id: item.exercise_id, selected_side: item.selected_side, target_sets: item.target_sets * item.sessions_per_day, target_reps_per_set: item.target_reps_per_set })) },
    } });
    return day.id;
  }, { timeout: 10000 });
}

const dailyRelations = {
  exercise: { include: exerciseRelations }, day: true,
  planExercise: { select: { plan_id: true, instruction_override: true } },
  sessions: { select: { cameraChecks: { orderBy: { id: "desc" }, take: 1, select: { selected_side: true } }, sets: { where: { status: "saved" }, select: { _count: { select: { repetitions: true } }, repetitions: { take: 1, select: { selected_side: true } } } } } },
} as const;
type Daily = Prisma.DailyExerciseGetPayload<{ include: typeof dailyRelations }>;

function dailyDTO(item: Daily, today: string): DailyTrainingItem {
  const progress = routineProgress(item.target_sets,item.target_reps_per_set,item.selected_side,item.sessions.flatMap(session=>session.sets.map(set=>({count:set._count.repetitions,side:set.repetitions[0]?.selected_side ?? session.cameraChecks[0]?.selected_side ?? item.selected_side}))));
  const { savedSets, completedSets, progressSets, sideProgress } = progress;
  const status = progress.completed ? "completed" : savedSets > 0 || item.started_at ? "in_progress" : "not_started";
  return { id: item.id, planId: item.planExercise.plan_id, exercise: exerciseDTO(item.exercise), side: item.selected_side, targetSets: progress.requiredSets, targetReps: item.target_reps_per_set, savedSets, completedSets, progressSets, ...(sideProgress ? { sideProgress } : {}), status,
    instructions: item.exercise.code === demoExerciseCode && cameraTestEnabled() ? `โหมดทดสอบกล้อง · ขา${item.selected_side === "right" ? "ขวา" : "ซ้าย"} ${item.target_sets} เซต × ${item.target_reps_per_set} ครั้ง · เริ่ม 75–105° เหยียด ≥120° แล้วกลับ · เกณฑ์ทดสอบซอฟต์แวร์เท่านั้น` : item.planExercise.instruction_override,
    canStart: !progress.completed && item.day.local_date.toISOString().slice(0, 10) === today && !item.day.is_closed && item.exercise.is_active && item.exercise.module.is_active };
}

export async function readDailyTraining(patientId: number, now = new Date()): Promise<DailyTraining> {
  now = await routineNow(patientId, now);
  const today = trainingDay(now);
  const dayId = await ensureTrainingDay(patientId, now);
  const records = dayId ? await prisma.dailyExercise.findMany({ where: { rehabilitation_day_id: dayId, day: { patient_id: patientId } }, orderBy: { id: "asc" }, include: dailyRelations }) : [];
  const demo = demoEnabled() && await isDemoPatient(patientId);
  const items = records.filter(item => item.exercise.code !== demoExerciseCode || cameraTestEnabled() || demo).map(item => dailyDTO(item, today.date));
  const totalSets = items.reduce((sum, item) => sum + item.targetSets, 0);
  const savedSets = items.reduce((sum, item) => sum + item.savedSets, 0);
  const activePlan = await readTrainingPlan(patientId);
  return { date: today.date, dayId, items, totalSets, savedSets, percent: totalSets ? Math.min(100, Math.round(items.reduce((sum, item) => sum + (item.progressSets ?? 0), 0) / totalSets * 100)) : 0,
    status: items.length && items.every(item=>item.status === "completed") ? "completed" : items.some(item=>item.status !== "not_started") ? "in_progress" : "not_started",
    activePlan, snapshotFromPreviousPlan: items.some(item => item.planId !== activePlan?.id) };
}

export async function readCameraAssignment(patientId: number, dailyId: number, code?: string, guide = false, now = new Date()) {
  now = await routineNow(patientId, now);
  const item = await prisma.dailyExercise.findFirst({ where: { id: dailyId, day: { patient_id: patientId }, ...(code ? { exercise: { code } } : {}) }, include: dailyRelations });
  if (!item) throw new AccountError("ไม่พบรายการฝึก", 404);
  if (item.exercise.code === demoExerciseCode && !cameraTestEnabled() && (!demoEnabled() || !await isDemoPatient(patientId))) throw new AccountError("โหมดทดสอบกล้องปิดอยู่", 422);
  const today = trainingDay(now).date;
  const assignment = dailyDTO(item, today);
  if (item.day.local_date.toISOString().slice(0, 10) !== today || (!guide && !assignment.canStart)) throw new AccountError("รายการนี้ไม่สามารถเริ่มฝึกได้ กรุณากลับไปดูแผนวันนี้", 409);
  return assignment;
}

export async function readExerciseGuideInfo(patientId: number, code: string, now = new Date(), preview = false): Promise<DailyTrainingItem> {
  now = await routineNow(patientId, now);
  if (!preview) {
    const daily = await readDailyTraining(patientId, now);
    const match = daily.items.find(item => item.exercise.code === code);
    if (match) return match;
  }
  if (code === demoExerciseCode && !cameraTestEnabled() && (!demoEnabled() || !await isDemoPatient(patientId))) {
    throw new AccountError("โหมดทดสอบกล้องปิดอยู่", 422);
  }
  const exercise = await prisma.exercise.findFirst({
    where: { code, is_active: true, module: { is_active: true } },
    include: exerciseRelations,
  });
  if (!exercise) throw new AccountError("ไม่พบข้อมูลท่าฝึก", 404);
  const planItem = preview ? undefined : (await readDailyTraining(patientId, now)).activePlan?.items.find(item => item.exercise.code === code);
  const targetSets = planItem ? planItem.targetSets * planItem.sessionsPerDay * (planItem.side === "both" ? 2 : 1) : 0;
  return {
    id: 0,
    planId: 0,
    exercise: exerciseDTO(exercise),
    side: planItem?.side ?? (exercise.supports_side_selection ? "both" : "none"),
    targetSets,
    targetReps: planItem?.targetReps ?? 0,
    savedSets: 0,
    completedSets: 0,
    progressSets: 0,
    status: "not_started",
    instructions: planItem?.instructions ?? null,
    canStart: false,
  };
}

export async function readTrainingHistory(patientId: number, now = new Date()): Promise<TrainingHistory> {
  now = await routineNow(patientId, now);
  const daily = await readDailyTraining(patientId, now);
  const testDay = daily.items.length > 0 && daily.items.every(item => item.exercise.code === demoExerciseCode);
  const today = trainingDay(now).storedDate;
  const start = new Date(today.getTime() - 6 * 86400000);
  const exerciseFilter = testDay ? demoExerciseCode : { not: demoExerciseCode };
  const [records, allSaved] = await Promise.all([
    prisma.exerciseSet.findMany({ where: { status: "saved", session: { dailyExercise: { exercise: { code: exerciseFilter }, day: { patient_id: patientId, local_date: { gte: start, lte: today } } } } }, orderBy: [{ saved_at: "desc" }, { id: "desc" }], select: {
      id: true, target_reps: true, elapsed_seconds: true,
      repetitions: { select: { selected_side: true, is_correct: true } },
      session: { select: { cameraChecks: { orderBy: { id: "desc" }, take: 1, select: { selected_side: true } }, dailyExercise: { select: { id: true, selected_side: true, exercise: { select: { name_th: true, code: true } }, day: { select: { local_date: true } } } } } },
    } }),
    prisma.exerciseSet.findMany({ where: { status: "saved", session: { dailyExercise: { exercise: { code: exerciseFilter }, day: { patient_id: patientId } } } }, select: {
      session: { select: { dailyExercise: { select: { day: { select: { local_date: true } } } } } },
    } }),
  ]);
  const recent = records.slice(0, 3).map(set => ({ id: set.id, dailyId: set.session.dailyExercise.id, date: set.session.dailyExercise.day.local_date.toISOString().slice(0, 10), exercise: exerciseDisplayName(set.session.dailyExercise.exercise), side: set.repetitions[0]?.selected_side ?? set.session.cameraChecks[0]?.selected_side ?? set.session.dailyExercise.selected_side, reps: set.repetitions.length, targetReps: set.target_reps, seconds: set.elapsed_seconds }));
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
    return { date, count: records.filter(set => set.session.dailyExercise.day.local_date.toISOString().slice(0, 10) === date).length };
  });
  const weekReps = records.reduce((sum, set) => sum + set.repetitions.length, 0);
  const weekCorrect = records.reduce((sum, set) => sum + set.repetitions.filter(r => r.is_correct).length, 0);
  const totalRecordedDays = new Set(allSaved.map(set => set.session.dailyExercise.day.local_date.toISOString().slice(0, 10))).size;
  return { week, recent, summary: { weekReps, weekCorrect, totalRecordedDays, totalSavedSets: allSaved.length } };
}

export async function readRoutineHistory(patientId: number) {
  const days = await prisma.rehabilitationDay.findMany({ where: { patient_id: patientId }, orderBy: { local_date: "desc" }, take: 90,
    include: { dailyExercises: { include: dailyRelations } } });
  return days.map(day => {
    const date = day.local_date.toISOString().slice(0,10);
    const items = day.dailyExercises.map(item=>dailyDTO(item,date));
    const total = items.reduce((sum,item)=>sum+item.targetSets,0);
    const completed = items.length>0 && items.every(item=>item.status==="completed");
    return { date, status: completed ? "completed" as const : items.some(item=>item.status!=="not_started") ? "in_progress" as const : "not_started" as const,
      percent: total ? Math.round(items.reduce((sum,item)=>sum+(item.progressSets ?? 0),0)/total*100) : 0,
      completedRoutines: completed ? 1 : 0, targetSets: total, completedSets: items.reduce((sum,item)=>sum+(item.completedSets ?? 0),0) };
  });
}
