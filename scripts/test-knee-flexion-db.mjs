// Uses ONLY a newly created database on the dedicated local IMU sandbox container.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { createJiti } from "jiti";

const state = JSON.parse(fs.readFileSync(".demo/imu-sandbox/access.json", "utf8"));
const dbName = `more_rom_test_${Date.now()}`;
const adminUrl = `postgresql://imu_sandbox:${state.databasePassword}@127.0.0.1:5540/more_imu_sandbox`;
const admin = new pg.Client({ connectionString: adminUrl });
let prisma;
let created = false;
let checks = 0;
const check = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
const command = args => {
  const result = spawnSync(process.execPath, args, { env: process.env, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`Isolated database setup failed: ${args[0]}`);
};
try {
  await admin.connect();
  await admin.query(`CREATE DATABASE "${dbName}"`); created = true;
  process.env.DATABASE_URL = `postgresql://imu_sandbox:${state.databasePassword}@127.0.0.1:5540/${dbName}?schema=public`;
  process.env.MORE_DEMO_MODE = "0";
  process.env.MORE_CAMERA_TEST_MODE = "0";
  command(["node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "prisma7.config.ts"]);
  command(["prisma/seed.mjs"]);
  const jiti = createJiti(import.meta.url, { alias: { "@": path.resolve("src"), "server-only": path.resolve("node_modules/next/dist/compiled/server-only/empty.js") } });
  ({ prisma } = await jiti.import(path.resolve("src/lib/prisma.ts")));
  const { recordingService } = await jiti.import(path.resolve("src/lib/recording-service.ts"));
  const { resolveExerciseCriteria } = await jiti.import(path.resolve("src/lib/pose/approved-criteria.ts"));
  const { readResults } = await jiti.import(path.resolve("src/lib/results-service.ts"));
  const { readPatientProgress } = await jiti.import(path.resolve("src/lib/patient-progress.ts"));
  const { savePatientPlanCriteria } = await jiti.import(path.resolve("src/lib/plan-criteria-service.ts"));
  const { staffPatientData } = await jiti.import(path.resolve("src/lib/doctor-service.ts"));
  const { readTrainingPlan } = await jiti.import(path.resolve("src/lib/training-service.ts"));
  const { trainingDay } = await jiti.import(path.resolve("src/lib/training-calendar.ts"));
  const now = new Date();
  const staff = await prisma.user.create({ data: { role:"doctor",login_name:"rom.synthetic",display_name:"ROM synthetic staff",password_hash:"not-a-login-account",created_at:now,updated_at:now } });
  const patient = await prisma.user.create({ data: { role:"patient",display_name:"ROM synthetic patient",password_hash:"not-a-login-account",created_at:now,updated_at:now,
    patientProfile:{create:{hn:"ROM-SYNTHETIC",full_name:"ROM synthetic patient",national_id_lookup:randomBytes(32).toString("hex"),national_id_encrypted:"synthetic-nonidentity",updated_at:now}} } });
  const exercise = await prisma.exercise.findUniqueOrThrow({where:{code:"seated-leg-raise"}});
  const plan = await prisma.rehabilitationPlan.create({data:{plan_code:"ROM-SYNTHETIC",patient_id:patient.id,created_by:staff.id,status:"active",created_at:now,updated_at:now}});
  const item = await prisma.planExercise.create({data:{plan_id:plan.id,exercise_id:exercise.id,selected_side:"left",target_sets:3,target_reps_per_set:2,effective_from:new Date(now.getTime()-86400000),version_number:1,configured_by:staff.id}});
  const legacyOverride = await prisma.planExerciseCriteria.create({data:{plan_exercise_id:item.id,exercise_id:exercise.id,base_definition_version:1,base_criteria_version:2,created_by:staff.id,created_at:now,
    ranges:{create:[{source:"image-2d",side:"left",phase:"peak",min_value:150,max_value:175}]}},include:{ranges:true}});
  const overrideSnapshot = JSON.stringify(legacyOverride);
  const day = await prisma.rehabilitationDay.create({data:{patient_id:patient.id,local_date:trainingDay(now).storedDate}});
  const daily = await prisma.dailyExercise.create({data:{rehabilitation_day_id:day.id,plan_exercise_id:item.id,exercise_id:exercise.id,selected_side:"left",target_sets:3,target_reps_per_set:2}});
  const criteria = await resolveExerciseCriteria(exercise.code,exercise.id,"left",prisma,item.id);
  check([criteria.definitionVersion,criteria.criteriaVersion,criteria.angleConvention],[2,3,"knee-flexion"],"current runtime is medical/versioned");
  check(criteria.correctPeak,{min:5,max:30},"legacy doctor override converted without rewriting");
  const start = await recordingService.start(patient.id,daily.id,{side:"left"},now);
  const payload={side:"left",metricId:criteria.metricId,definitionVersion:2,criteriaVersion:3,elapsedSeconds:2,repetitions:[
    {startedAt:now.getTime()+100,completedAt:now.getTime()+600,startAngle:90,peakAngle:15,endAngle:90,confidence:1},
    {startedAt:now.getTime()+700,completedAt:now.getTime()+1200,startAngle:90,peakAngle:35,endAngle:90,confidence:1},
  ]};
  const saved = await recordingService.save(patient.id,start.setId,payload,new Date(now.getTime()+2200));
  check([saved.reps,saved.correctReps,saved.maxAngle,saved.averageAngle],[2,1,35,25],"save/re-evaluation/summary all use flexion");
  const stored = await prisma.repetitionMetric.findMany({where:{repetition:{set_id:start.setId}},orderBy:{id:"asc"},include:{metric:true}});
  check(stored.map(m=>[Number(m.start_angle_deg),Number(m.peak_angle_deg),Number(m.end_angle_deg),Number(m.angular_excursion_deg),m.metric.definition_version]),[[90,15,90,75,2],[90,35,90,55,2]],"database stores medical values and excursion");
  const retry=await recordingService.save(patient.id,start.setId,payload,new Date(now.getTime()+2300));
  check(retry.reps,2,"medical save retry idempotent");
  for(const bad of [{...payload,definitionVersion:1},{...payload,repetitions:[{...payload.repetitions[0],peakAngle:-5}]}]) {
    let rejected=false;try {await recordingService.save(patient.id,start.setId,bad,new Date(now.getTime()+2400));}catch(error){rejected=[400,409].includes(error.status);}
    check(rejected,true,"mixed version or negative hyperextension rejected");
  }
  check(await prisma.repetition.count({where:{set_id:start.setId}}),2,"retry creates no duplicate repetitions");
  check(JSON.stringify(await prisma.planExerciseCriteria.findUnique({where:{id:legacyOverride.id},include:{ranges:true}})),overrideSnapshot,"old custom ranges unchanged");
  const legacyMetric=await prisma.exerciseAngleMetric.findFirstOrThrow({where:{exercise_id:exercise.id,metric_code:"knee-left",definition_version:1}});
  const unknownMetric=await prisma.exerciseAngleMetric.create({data:{exercise_id:exercise.id,metric_code:"knee-left",definition_version:99,label_th:"Unknown synthetic definition",landmark_a:"LEFT_HIP",landmark_b:"LEFT_KNEE",landmark_c:"LEFT_ANKLE",is_primary:true}});
  const legacySession=await prisma.exerciseSession.create({data:{daily_exercise_id:daily.id,started_at:now,status:"completed",sets:{create:{set_number:1,target_reps:2,status:"saved",started_at:now,saved_at:now,elapsed_seconds:2,
    repetitions:{create:[legacyMetric,unknownMetric].map((metric,index)=>({rep_number:index+1,started_at:now,completed_at:new Date(now.getTime()+500),selected_side:"left",is_correct:true,criteria_version:2,confidence:1,
      metrics:{create:{metric_id:metric.id,start_angle_deg:90,peak_angle_deg:165,end_angle_deg:90,selected_side:"left"}}}))}}}},include:{sets:true}});
  const legacySnapshot=JSON.stringify(await prisma.repetition.findMany({where:{set_id:legacySession.sets[0].id},include:{metrics:true}}));
  const history = await readResults(patient.id,legacySession.id);
  check(history[0].sets[0].repetitions[0].metrics[0].peak,15,"history converts identified legacy result once");
  check(history[0].sets[0].repetitions[1].metrics.length,0,"unknown definition omitted from medical charts");
  check(Boolean(history[0].angleWarning),true,"unknown convention warning returned");
  await prisma.exerciseSession.create({data:{daily_exercise_id:daily.id,started_at:now,status:"completed",cameraChecks:{create:{selected_side:"left",checked_at:now,is_ready:false}},sets:{create:{set_number:1,target_reps:2,status:"saved",started_at:now,saved_at:now,elapsed_seconds:1,
    repetitions:{create:{rep_number:1,started_at:now,completed_at:new Date(now.getTime()+500),selected_side:"left",is_correct:true,criteria_version:2,confidence:1,metrics:{create:{metric_id:legacyMetric.id,start_angle_deg:90,peak_angle_deg:165,end_angle_deg:90,selected_side:"left"}}}}}}}});
  let blockedLegacyPartial=false;
  try{await recordingService.start(patient.id,daily.id,{side:"left"},new Date(now.getTime()+2500));}catch(error){blockedLegacyPartial=error.status===409 && error.message.includes("คำนิยาม");}
  check(blockedLegacyPartial,true,"legacy partial set cannot silently mix medical values");
  const progress=await readPatientProgress(patient.id);
  check(progress.days.find(d=>d.id===daily.id).sets.find(s=>s.id===start.setId).angles[0].values,[15,35],"progress API uses flexion values");
  const changed=await savePatientPlanCriteria({...staff,demo:false},patient.id,{items:[{planExerciseId:item.id,ranges:[{side:"left",phase:"peak",min:0,max:20}]}]});
  check(changed.reused,false,"doctor medical criteria creates new plan version");
  const newItem=await prisma.planExercise.findFirstOrThrow({where:{plan_id:changed.planId},include:{criteria:{include:{ranges:true}}}});
  check([newItem.criteria.base_definition_version,newItem.criteria.base_criteria_version],[2,3],"new overrides store medical base versions");
  check([Number(newItem.criteria.ranges[0].min_value),Number(newItem.criteria.ranges[0].max_value)],[0,20],"doctor API persists medical range directly");
  const active=await readTrainingPlan(patient.id);
  check(active.items[0].criteria[0].peak,{min:0,max:20},"doctor plan DTO has no double conversion");
  fs.mkdirSync("output/playwright",{recursive:true});
  fs.writeFileSync("output/playwright/knee-rom-fixture.json",JSON.stringify({data:await staffPatientData({id:staff.id,demo:false},patient.id),sessionId:start.sessionId}));
  const checkpointsBefore=JSON.stringify(await prisma.exerciseCheckpoint.findMany({where:{criteria_version:{in:[1,2]}},orderBy:{id:"asc"}}));
  command(["prisma/seed.mjs"]);
  check(JSON.stringify(await prisma.exerciseCheckpoint.findMany({where:{criteria_version:{in:[1,2]}},orderBy:{id:"asc"}})),checkpointsBefore,"seed preserves legacy checkpoint ranges");
  check(JSON.stringify(await prisma.repetition.findMany({where:{set_id:legacySession.sets[0].id},include:{metrics:true}})),legacySnapshot,"legacy stored results remain byte-for-byte equal");
  console.log(JSON.stringify({isolatedKneeFlexionDatabaseChecks:checks,originalDatabaseWritten:false,temporaryDatabaseCleanedOnExit:true}));
} finally {
  await prisma?.$disconnect();
  if(created) {
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()",[dbName]);
    await admin.query(`DROP DATABASE "${dbName}"`);
  }
  await admin.end();
}
