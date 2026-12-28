import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import { AccountError, object, onlyFields } from "./account-validation";
import { trainingDay } from "./training-calendar";
import { staffPatient, type Staff } from "./doctor-service";
import { activeExerciseDefinitions } from "./pose/approved-criteria";
import { PLAN_CRITERIA_PHASES, effectivePlanCriteria, medicalPlanRanges, type PlanCriteriaPhase } from "./plan-criteria";

type Range = { side: "left" | "right"; phase: PlanCriteriaPhase; min: number | null; max: number | null };
type ItemInput = { planExerciseId: number; ranges: Range[] };

const sides = ["left", "right"] as const;

function positiveId(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 2147483647) throw new AccountError("ข้อมูลเกณฑ์ไม่ถูกต้อง");
  return value;
}

function angle(value: unknown, field: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 180) throw new AccountError(`${field} ต้องอยู่ระหว่าง 0–180 องศา`);
  return value;
}

function parseItems(input: Record<string, unknown>): ItemInput[] {
  onlyFields(input, ["items"]);
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 20) throw new AccountError("ข้อมูลเกณฑ์ไม่ถูกต้อง");
  const seen = new Set<number>();
  return input.items.map(value => {
    const item = object(value); onlyFields(item, ["planExerciseId", "ranges"]);
    const planExerciseId = positiveId(item.planExerciseId);
    if (seen.has(planExerciseId)) throw new AccountError("รายการแผนซ้ำกัน");
    seen.add(planExerciseId);
    if (!Array.isArray(item.ranges) || item.ranges.length > 10) throw new AccountError("ข้อมูลเกณฑ์ไม่ถูกต้อง");
    const keys = new Set<string>();
    const ranges = item.ranges.map(value => {
      const range = object(value); onlyFields(range, ["side", "phase", "min", "max"]);
      if (range.side !== "left" && range.side !== "right") throw new AccountError("ข้างที่ฝึกไม่ถูกต้อง");
      if (!PLAN_CRITERIA_PHASES.includes(range.phase as PlanCriteriaPhase)) throw new AccountError("ช่วงการเคลื่อนไหวไม่ถูกต้อง");
      const key = `${range.side}:${range.phase}`;
      if (keys.has(key)) throw new AccountError("มีค่าซ้ำในเกณฑ์เดียวกัน");
      keys.add(key);
      const phase = range.phase as PlanCriteriaPhase;
      const min = range.min === null || range.min === undefined ? null : angle(range.min, "ค่าต่ำสุด");
      const max = range.max === null || range.max === undefined ? null : angle(range.max, "ค่าสูงสุด");
      if (phase === "departure") {
        if (min === null) throw new AccountError("จุดเริ่มนับต้องมีค่า");
        if (max !== null) throw new AccountError("จุดเริ่มนับใช้ค่าเดียว");
      } else if (min === null || max === null || min >= max) {
        throw new AccountError("ช่วงมุมต้องมีค่าต่ำสุดน้อยกว่าค่าสูงสุด");
      } else if (max - min < 5) {
        throw new AccountError("ช่วงมุมแคบเกินไป (ต้องกว้างอย่างน้อย 5 องศา)");
      }
      return { side: range.side, phase, min, max } as Range;
    });
    return { planExerciseId, ranges };
  });
}

function validateEffective(view: ReturnType<typeof effectivePlanCriteria>[number], stabilityEdgeTolerance = 0) {
  const { start, departureMin, peak, returned, torso } = view;
  if (!(peak.min < peak.max && peak.max < departureMin && departureMin < start.min && start.min < start.max)) {
    throw new AccountError("ช่วงเหยียดสุดต้องต่ำกว่าจุดเริ่มนับ และจุดเริ่มนับต้องต่ำกว่าช่วงท่าเริ่มต้น (เหยียดตรง = 0°)");
  }
  if (!(returned.min < returned.max && returned.min <= start.max && returned.max >= start.min)) {
    throw new AccountError("ช่วงกลับท่าเริ่มต้นต้องสอดคล้องกับท่าเริ่มต้น");
  }
  if (start.min - stabilityEdgeTolerance <= departureMin || returned.min - stabilityEdgeTolerance <= departureMin) {
    throw new AccountError("ช่วงเริ่มต้น/กลับท่าต้องห่างจากจุดเริ่มนับพอสำหรับค่าความคลาดเคลื่อน");
  }
  if (!(torso.min < torso.max)) throw new AccountError("ช่วงลำตัว–ต้นขาไม่ถูกต้อง");
  const values = [start.min, start.max, departureMin, peak.min, peak.max, returned.min, returned.max, torso.min, torso.max];
  if (values.some(value => value < 0 || value > 180)) throw new AccountError("ค่ามุมต้องอยู่ระหว่าง 0–180 องศา");
}

function sameViews(a: ReturnType<typeof effectivePlanCriteria>, b: ReturnType<typeof effectivePlanCriteria>) {
  return JSON.stringify(a.map(({ side, start, departureMin, peak, returned, torso }) => ({ side, start, departureMin, peak, returned, torso })))
    === JSON.stringify(b.map(({ side, start, departureMin, peak, returned, torso }) => ({ side, start, departureMin, peak, returned, torso })));
}

function planCriteriaDefinition(item: { exercise: { code: string } }) {
  const definition = activeExerciseDefinitions[item.exercise.code];
  if (!definition || !definition.preparationBySide) throw new AccountError("ท่านี้ยังไม่รองรับการปรับเกณฑ์มุม");
  return definition;
}

export async function savePatientPlanCriteria(staff: Staff, patientId: number, input: Record<string, unknown>) {
  await staffPatient(staff, patientId);
  const items = parseItems(input);
  const now = new Date();
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT patient_id FROM patient_profiles WHERE patient_id = ${patientId} FOR UPDATE`;
    const plans = await tx.rehabilitationPlan.findMany({
      where: { patient_id: patientId, status: "active" },
      include: {
        exercises: { where: { effective_to: null }, orderBy: { id: "asc" }, include: { exercise: true, weekdays: true, criteria: { include: { ranges: true } } } },
      },
    });
    if (plans.length !== 1) throw new AccountError("ไม่พบแผนที่ใช้งานได้เพียงแผนเดียว กรุณาติดต่อผู้ดูแลระบบ", 409);
    const plan = plans[0];
    const byId = new Map(plan.exercises.map(item => [item.id, item]));
    for (const inputItem of items) if (!byId.has(inputItem.planExerciseId)) throw new AccountError("ไม่พบรายการแผนนี้", 404);

    const desired = new Map<number, Range[]>();
    for (const item of items) {
      const current = byId.get(item.planExerciseId)!;
      const definition = planCriteriaDefinition(current);
      const suppliedRows = item.ranges.map(range => ({ side: range.side, source: "image-2d", phase: range.phase, min_value: range.min, max_value: range.max }));
      const newView = effectivePlanCriteria(definition, suppliedRows);
      const neededSides = current.selected_side === "left" || current.selected_side === "right" ? [current.selected_side] : sides;
      for (const side of neededSides) validateEffective(newView.find(view => view.side === side)!, definition.stabilityEdgeTolerance ?? 0);
      const base = effectivePlanCriteria(definition, []);
      const stored: Range[] = [];
      for (const range of item.ranges) {
        const baseSide = base.find(view => view.side === range.side)!;
        if (range.phase === "start" && (baseSide.start.min !== range.min || baseSide.start.max !== range.max)) stored.push(range);
        else if (range.phase === "peak" && (baseSide.peak.min !== range.min || baseSide.peak.max !== range.max)) stored.push(range);
        else if (range.phase === "return" && (baseSide.returned.min !== range.min || baseSide.returned.max !== range.max)) stored.push(range);
        else if (range.phase === "torso" && (baseSide.torso.min !== range.min || baseSide.torso.max !== range.max)) stored.push(range);
        else if (range.phase === "departure" && baseSide.departureMin !== range.min) stored.push(range);
      }
      desired.set(item.planExerciseId, stored);
    }

    // No actual change: avoid creating a new plan version.
    let changed = false;
    for (const [id, ranges] of desired) {
      const current = byId.get(id)!;
      const definition = planCriteriaDefinition(current);
      const oldView = effectivePlanCriteria(definition, current.criteria?.ranges ?? [], current.criteria?.base_definition_version ?? definition.definitionVersion);
      const newView = effectivePlanCriteria(definition, ranges.map(range => ({ side: range.side, source: "image-2d", phase: range.phase, min_value: range.min, max_value: range.max })));
      if (!sameViews(oldView, newView)) { changed = true; break; }
    }
    if (!changed) return { planId: plan.id, effectiveFrom: null, reused: true };

    const today = trainingDay(now);
    const snapshot = await tx.rehabilitationDay.findUnique({ where: { patient_id_local_date: { patient_id: patientId, local_date: today.storedDate } } });
    const effectiveFrom = snapshot ? today.next : now;

    await tx.planExercise.updateMany({ where: { plan_id: plan.id, effective_to: null, effective_from: { lt: effectiveFrom } }, data: { effective_to: effectiveFrom } });
    await tx.rehabilitationPlan.update({ where: { id: plan.id }, data: { status: "ended", updated_at: now } });

    const newPlan = await tx.rehabilitationPlan.create({
      data: {
        plan_code: `MP-${randomUUID()}`, patient_id: patientId, created_by: staff.id, source_template_id: plan.source_template_id,
        created_at: now, updated_at: now, status: "active",
      },
    });

    for (const old of plan.exercises) {
      const definition = planCriteriaDefinition(old);
      const ranges = items.some(item => item.planExerciseId === old.id)
        ? desired.get(old.id) ?? []
        : medicalPlanRanges(old.criteria?.ranges ?? [], old.criteria?.base_definition_version ?? definition.definitionVersion).map(range => ({ side: range.side === "right" ? "right" as const : "left" as const, phase: range.phase as PlanCriteriaPhase, min: range.min_value === null ? null : Number(range.min_value), max: range.max_value === null ? null : Number(range.max_value) }));
      const exercise = await tx.planExercise.create({
        data: {
          source_template_exercise_id: old.source_template_exercise_id, plan_id: newPlan.id, exercise_id: old.exercise_id,
          selected_side: old.selected_side, target_sets: old.target_sets, target_reps_per_set: old.target_reps_per_set,
          sessions_per_day: old.sessions_per_day, schedule_type: old.schedule_type, effective_from: effectiveFrom,
          version_number: old.version_number, configured_by: staff.id, instruction_override: old.instruction_override,
          weekdays: { create: old.weekdays.map(day => ({ weekday: day.weekday })) },
        },
      });
      const validRanges = ranges.filter(range => range.phase === "departure" ? range.min !== null : range.min !== null && range.max !== null);
      if (validRanges.length) {
        await tx.planExerciseCriteria.create({
          data: {
            plan_exercise_id: exercise.id, exercise_id: old.exercise_id,
            base_definition_version: definition.definitionVersion,
            base_criteria_version: definition.criteriaVersion,
            created_by: staff.id, created_at: now,
            ranges: { create: validRanges.map(range => ({
              source: "image-2d", side: range.side, phase: range.phase,
              min_value: range.min, max_value: range.phase === "departure" ? null : range.max,
            })) },
          },
        });
      }
    }

    return { planId: newPlan.id, effectiveFrom: effectiveFrom.toISOString(), reused: false };
  }, { timeout: 10000 });
}
