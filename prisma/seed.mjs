import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ quiet: true });

// Base exercise catalog plus active camera criteria rows (matches src/lib/pose/exercises/seated-leg-raise.ts).
// No user identities, prescriptions, or demo fixtures are created here.
const modules = [
  { number: 1, name: "การควบคุมลำตัวและการทำงานของขาเบื้องต้น" },
  { number: 2, name: "การควบคุมลำตัวและการเคลื่อนไหวของขา" },
];
const exercises = [
  { code: "seated-trunk", module: 1, name: "บริหารลำตัวขณะนั่ง", english: "Seated Trunk Exercise", side: false, order: 1 },
  { code: "ankle-pump", module: 1, name: "กระดกข้อเท้า", english: "Ankle Pumping Exercise", side: true, order: 2 },
  { code: "seated-leg-raise", module: 2, name: "ยกขาขณะนั่ง", english: "Seated Leg Raise", side: true, order: 1, cameraView: "side" },
  { code: "sit-to-stand", module: 2, name: "ลุกยืนจากท่านั่ง", english: "Sit to Stand", side: false, order: 2 },
  { code: "bridging", module: 2, name: "ยกสะโพก", english: "Bridging Exercise", side: false, order: 3 },
];

// Keep in sync with src/lib/pose/exercises/seated-leg-raise.ts whenever clinical criteria are updated.
const seatedLegRaisePhases = [
  { phase: "start", min: 60, max: 115, instruction: "นั่งตัวตรง งอเข่าเริ่มต้น 60-115 องศา" },
  { phase: "peak", min: 155, max: 180, instruction: "เหยียดเข่าให้ได้ 155-180 องศา" },
  { phase: "return", min: 60, max: 118, instruction: "ค่อยๆ งอเข่ากลับสู่ท่าเริ่ม 60-118 องศา" },
];

async function seed() {
  if (!process.env.DATABASE_URL) {
    throw Object.assign(new Error("DATABASE_URL is required."), { code: "MISSING_DATABASE_URL" });
  }
  // Standalone CLI uses the existing pg driver; application queries stay in src/lib/prisma.ts.
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query("BEGIN");
    let insertedModules = 0;
    let insertedExercises = 0;
    const moduleIds = new Map();
    for (const exerciseModule of modules) {
      const inserted = await client.query(
        `INSERT INTO exercise_modules (module_number, name_th, sort_order)
         VALUES ($1, $2, $1) ON CONFLICT (module_number) DO NOTHING`,
        [exerciseModule.number, exerciseModule.name],
      );
      insertedModules += inserted.rowCount ?? 0;
      const result = await client.query("SELECT id FROM exercise_modules WHERE module_number = $1", [exerciseModule.number]);
      moduleIds.set(exerciseModule.number, result.rows[0].id);
    }
    for (const exercise of exercises) {
      const inserted = await client.query(
        `INSERT INTO exercises (module_id, code, name_th, name_en, camera_view, supports_side_selection, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (code) DO NOTHING`,
        [moduleIds.get(exercise.module), exercise.code, exercise.name, exercise.english, exercise.cameraView ?? null, exercise.side, exercise.order],
      );
      insertedExercises += inserted.rowCount ?? 0;
    }

    // Sync active camera metrics & checkpoints for `seated-leg-raise` (idempotent).
    const seatedRes = await client.query("SELECT id FROM exercises WHERE code = 'seated-leg-raise'");
    let syncedMetrics = 0;
    let syncedCheckpoints = 0;
    if (seatedRes.rows.length > 0) {
      const seatedId = seatedRes.rows[0].id;
      await client.query("UPDATE exercises SET camera_view = COALESCE(camera_view, 'side') WHERE id = $1", [seatedId]);
      for (const side of ["left", "right"]) {
        const upper = side.toUpperCase();
        const metricCode = `knee-${side}`;
        const labelTh = side === "left" ? "มุมเข่าซ้าย" : "มุมเข่าขวา";
        const metricRes = await client.query(
          `INSERT INTO exercise_angle_metrics
            (exercise_id, metric_code, label_th, landmark_a, landmark_b, landmark_c, reference_axis, is_primary, definition_version)
           VALUES ($1, $2, $3, $4, $5, $6, NULL, true, 1)
           ON CONFLICT (exercise_id, metric_code, definition_version)
           DO UPDATE SET
             label_th = EXCLUDED.label_th,
             landmark_a = EXCLUDED.landmark_a,
             landmark_b = EXCLUDED.landmark_b,
             landmark_c = EXCLUDED.landmark_c,
             reference_axis = NULL,
             is_primary = true
           RETURNING id`,
          [seatedId, metricCode, labelTh, `${upper}_HIP`, `${upper}_KNEE`, `${upper}_ANKLE`],
        );
        const metricId = metricRes.rows[0].id;
        syncedMetrics++;

        for (const version of [1, 2]) for (const spec of seatedLegRaisePhases) {
          const cpCode = `knee-${side}-${spec.phase}`;
          await client.query(
            `INSERT INTO exercise_checkpoints
              (exercise_id, metric_id, code, phase, min_value, max_value, feedback_code, instruction_th, weight, criteria_version)
             VALUES ($1, $2, $3, $4, $5, $6, $8, $7, 1, $9)
             ON CONFLICT (exercise_id, code, criteria_version)
             DO NOTHING`,
            [seatedId, metricId, cpCode, spec.phase, spec.min, spec.max, spec.instruction, `seated_leg_raise_v${version}`, version],
          );
          syncedCheckpoints++;
        }
        // Additive medical version. Never rewrite legacy metrics/checkpoints/results.
        const medical = await client.query(
          `INSERT INTO exercise_angle_metrics (exercise_id, metric_code, label_th, landmark_a, landmark_b, landmark_c, reference_axis, is_primary, definition_version)
           VALUES ($1,$2,$3,$4,$5,$6,NULL,true,2) ON CONFLICT (exercise_id,metric_code,definition_version) DO NOTHING RETURNING id`,
          [seatedId, metricCode, side === "left" ? "มุมงอเข่าซ้าย (0° = เหยียดตรง)" : "มุมงอเข่าขวา (0° = เหยียดตรง)", `${upper}_HIP`, `${upper}_KNEE`, `${upper}_ANKLE`],
        );
        const medicalId = medical.rows[0]?.id ?? (await client.query("SELECT id FROM exercise_angle_metrics WHERE exercise_id=$1 AND metric_code=$2 AND definition_version=2", [seatedId, metricCode])).rows[0].id;
        for (const spec of seatedLegRaisePhases) {
          await client.query(
            `INSERT INTO exercise_checkpoints (exercise_id,metric_id,code,phase,min_value,max_value,feedback_code,instruction_th,weight,criteria_version)
             VALUES ($1,$2,$3,$4,$5,$6,'seated_leg_raise_flexion_v3','มุมงอเข่า: เหยียดตรง = 0°',1,3)
             ON CONFLICT (exercise_id,code,criteria_version) DO NOTHING`,
            [seatedId, medicalId, `knee-${side}-${spec.phase}`, spec.phase, 180 - spec.max, 180 - spec.min],
          );
          syncedCheckpoints++;
        }
        syncedMetrics++;
      }
    }

    await client.query("COMMIT");
    console.log(
      `Catalog seed complete: inserted ${insertedModules} modules and ${insertedExercises} exercises; synced ${syncedMetrics} metrics and ${syncedCheckpoints} checkpoints for seated-leg-raise; existing records preserved.`,
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

seed().catch(error => {
  // Driver messages can contain connection details; expose only the error code.
  console.error("Catalog seed failed:", error.code ?? "DATABASE_ERROR");
  process.exitCode = 1;
});
