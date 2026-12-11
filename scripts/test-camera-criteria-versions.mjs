import assert from "node:assert/strict";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createJiti } from "jiti";
import dotenv from "dotenv";
dotenv.config({ quiet: true });
assert.ok(["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL).hostname), "Local database only");
const j = createJiti(import.meta.url, { alias: { "@": path.resolve("src"), "server-only": path.resolve("node_modules/next/dist/compiled/server-only/empty.js") } });
const { prisma } = await j.import(path.resolve("src/lib/prisma.ts"));
const { resolveExerciseCriteria } = await j.import(path.resolve("src/lib/pose/approved-criteria.ts"));
const { cameraTestCriteria } = await j.import(path.resolve("src/lib/pose/camera-test-adapter.ts"));
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const oldWhere = { NOT: { OR: [{ exercise: { code: "demo-knee-extension" }, criteria_version: 8 }, { exercise: { code: "seated-leg-raise" }, criteria_version: 2 }] } };
let checks = 0;
const check = (a,b,label) => { assert.deepEqual(a,b,label); checks++; };
try {
 const old = digest(await prisma.exerciseCheckpoint.findMany({ where: oldWhere, orderBy: { id: "asc" } }));
 const saved = digest(await prisma.repetition.findMany({ orderBy: { id: "asc" }, include: { metrics: { orderBy: { id: "asc" } }, checkpointResults: { orderBy: { checkpoint_id: "asc" } } } }));
 const sync = () => execFileSync(process.execPath, ["scripts/sync-camera-criteria.mjs"], { stdio: "pipe" });
 sync();
 check(digest(await prisma.exerciseCheckpoint.findMany({ where: oldWhere, orderBy: { id: "asc" } })), old, "historical checkpoints unchanged");
 check(digest(await prisma.repetition.findMany({ orderBy: { id: "asc" }, include: { metrics: { orderBy: { id: "asc" } }, checkpointResults: { orderBy: { checkpoint_id: "asc" } } } })), saved, "saved results unchanged");
 const before = await prisma.exerciseCheckpoint.count(); sync();
 check(await prisma.exerciseCheckpoint.count(), before, "sync is idempotent");
 const real = await prisma.exercise.findUniqueOrThrow({ where: { code: "seated-leg-raise" } });
 for(const side of ["left","right"]) {
  const criteria = await resolveExerciseCriteria(real.code,real.id,side);
  check(criteria?.criteriaVersion,2,"real active version");
  check(criteria?.preparation.torsoThigh,{min:80,max:130},"real active torso");
  const metric = await prisma.exerciseAngleMetric.findFirstOrThrow({ where: { exercise: { code: "demo-knee-extension" }, metric_code: `demo-${side}`, definition_version: 1 }, include: { checkpoints: { where: { criteria_version: 8 } } } });
  check(metric.checkpoints.length,3,"mock v8 checkpoints");
  const ids = Object.fromEntries(metric.checkpoints.map(c=>[c.phase === "return" ? "returned" : c.phase,c.id]));
  check(cameraTestCriteria("demo-knee-extension",side,metric.id,ids).preparation.torsoThigh,{min:80,max:130},"mock active torso");
 }
 console.log(`Versioned camera criteria DB checks: ${checks} passed; old checkpoints/results preserved.`);
} finally { await prisma.$disconnect(); }
