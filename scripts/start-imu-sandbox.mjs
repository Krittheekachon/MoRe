// Local-only IMU playground. Never reads production database credentials.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const stateDir = path.join(root, ".demo", "imu-sandbox");
const statePath = path.join(stateDir, "access.json");
await mkdir(stateDir, { recursive: true });
let state;
try {
  state = JSON.parse(await readFile(statePath, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  state = {
    databasePassword: randomBytes(24).toString("hex"),
    sessionSecret: randomBytes(32).toString("hex"),
    lookupKey: randomBytes(32).toString("hex"),
    encryptionKey: randomBytes(32).toString("hex"),
    doctorLogin: "imu.local",
    doctorPassword: randomBytes(16).toString("hex"),
    deviceToken: `imu_${randomBytes(24).toString("hex")}`,
  };
  await writeFile(statePath, JSON.stringify(state, null, 2), { mode: 0o600 });
}

const container = "more-imu-sandbox-db";
const sandboxEnv = {
  ...process.env,
  NODE_ENV: "development",
  DATABASE_URL: `postgresql://imu_sandbox:${state.databasePassword}@127.0.0.1:5540/more_imu_sandbox?schema=public`,
  POSTGRES_USER: "imu_sandbox",
  POSTGRES_PASSWORD: state.databasePassword,
  POSTGRES_DB: "more_imu_sandbox",
  AUTH_SESSION_SECRET: state.sessionSecret,
  NATIONAL_ID_LOOKUP_KEY: state.lookupKey,
  NATIONAL_ID_ENCRYPTION_KEY: state.encryptionKey,
  AUTH_ORIGIN: "http://localhost:3010",
  MORE_DEMO_MODE: "0",
  MORE_IMU_SANDBOX: "1",
  MORE_CAMERA_TEST_MODE: "0",
  IMU_WS_HOST: "127.0.0.1",
  IMU_WS_PORT: "3012",
  IMU_TICKET_SECRET: state.sessionSecret,
  IMU_ACCEPTOR_INTERNAL_URL: "http://127.0.0.1:3012",
  IMU_PUBLIC_WS_URL: "ws://localhost:3012",
  IMU_DEVICE_ID: "pi-imu-sandbox",
  IMU_DEVICE_TOKEN: state.deviceToken,
};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root, env: sandboxEnv, stdio: "inherit", ...options,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Sandbox command failed: ${path.basename(command)} (${result.status ?? "unavailable"})`);
  }
  return result;
}
function node(args, options) { return run(process.execPath, args, options); }

run("docker", ["info", "--format", "{{.ServerVersion}}"]);
const exists = spawnSync("docker", ["inspect", "--format", "{{.Name}}", container], { stdio: "ignore" }).status === 0;
if (exists) {
  run("docker", ["start", container]);
} else {
  run("docker", ["run", "-d", "--name", container,
    "--label", "more.purpose=imu-local-sandbox",
    "-p", "127.0.0.1:5540:5432",
    "-e", "POSTGRES_USER", "-e", "POSTGRES_PASSWORD", "-e", "POSTGRES_DB",
    "-v", "more_imu_sandbox_pgdata:/var/lib/postgresql/data", "postgres:17"]);
}
let healthy = false;
for (let attempt = 0; attempt < 45; attempt++) {
  healthy = spawnSync("docker", ["exec", container, "pg_isready", "-U", "imu_sandbox", "-d", "more_imu_sandbox"], { stdio: "ignore" }).status === 0;
  if (healthy) break;
  await new Promise(resolve => setTimeout(resolve, 1000));
}
if (!healthy) throw new Error("Sandbox PostgreSQL did not become ready.");

node(["node_modules/prisma/build/index.js", "generate", "--config", "prisma7.config.ts"]);
node(["node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "prisma7.config.ts"]);
node(["prisma/seed.mjs"]);
node(["scripts/create-doctor.mjs"], {
  env: { ...sandboxEnv, DOCTOR_LOGIN: state.doctorLogin, DOCTOR_NAME: "IMU local sandbox", DOCTOR_PASSWORD: state.doctorPassword },
});

const { default: pg } = await import("pg");
const { sha256Hex } = await import("../src/lib/imu/ticket-core.mjs");
const db = new pg.Client({ connectionString: sandboxEnv.DATABASE_URL });
await db.connect();
try {
  await db.query(
    "INSERT INTO imu_devices (device_code, label, token_hash, is_active) VALUES ($1, $2, $3, true) ON CONFLICT (device_code) DO NOTHING",
    [sandboxEnv.IMU_DEVICE_ID, "Synthetic IMU playground", sha256Hex(state.deviceToken)],
  );
} finally { await db.end(); }

if (process.argv.includes("--check")) {
  node(["scripts/test-imu-protocol.mjs"]);
  node(["scripts/test-imu-acceptor.mjs"]);
}
console.log("Sandbox ready. Login: http://localhost:3010/doctor/login ; console: http://localhost:3010/imu");
console.log("Local-only login details: .demo/imu-sandbox/access.json (never commit or share this file).");
if (!process.argv.includes("--setup-only")) {
  const children = [];
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
      if (process.platform === "win32" && child.pid) {
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      } else child.kill();
    }
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  for (const args of [
    ["services/imu-acceptor/index.mjs"],
    ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", "3010"],
    ["scripts/mock-imu-pi.mjs"],
  ]) {
    const child = spawn(process.execPath, args, { cwd: root, env: sandboxEnv, stdio: "inherit" });
    children.push(child);
    child.on("error", () => { process.exitCode = 1; stop(); });
    child.on("exit", code => {
      if (!stopping) { process.exitCode = code || 1; stop(); }
    });
  }
}
