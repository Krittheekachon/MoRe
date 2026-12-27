import "dotenv/config";
import pg from "pg";
import { isValidDeviceCode } from "../src/lib/imu/protocol-core.mjs";
import { generateDeviceToken, sha256Hex } from "../src/lib/imu/ticket-core.mjs";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === "--rotate") {
      args.rotate = true;
    } else if (key.startsWith("--") && i + 1 < argv.length) {
      args[key.slice(2)] = argv[++i];
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const code = (args.code || "").trim();
const label = (args.label || code).trim();
const rotate = Boolean(args.rotate);

if (!isValidDeviceCode(code)) {
  console.error("Usage: node scripts/create-imu-device.mjs --code pi-imu-01 --label \"Raspberry Pi 1\" [--rotate]");
  process.exit(2);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is required.");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString });
try {
  const token = generateDeviceToken();
  const tokenHash = sha256Hex(token);

  const existing = await pool.query(
    `SELECT id, device_code FROM imu_devices WHERE device_code = $1 LIMIT 1`,
    [code],
  );

  if (existing.rows.length > 0) {
    if (!rotate) {
      console.error(`Device '${code}' already exists (id=${existing.rows[0].id}). Pass --rotate to issue a new token.`);
      process.exit(1);
    }
    await pool.query(
      `UPDATE imu_devices SET label = $1, token_hash = $2, is_active = true, updated_at = NOW() WHERE id = $3`,
      [label, tokenHash, existing.rows[0].id],
    );
    console.log(`Rotated token for device '${code}' (id=${existing.rows[0].id}).`);
  } else {
    const inserted = await pool.query(
      `INSERT INTO imu_devices (device_code, label, token_hash, is_active) VALUES ($1, $2, $3, true) RETURNING id`,
      [code, label, tokenHash],
    );
    console.log(`Created IMU device '${code}' (id=${inserted.rows[0].id}).`);
  }

  console.log("");
  console.log("Configure this Bearer token on the Raspberry Pi (shown once, not stored in plaintext):");
  console.log(`  IMU_DEVICE_ID=${code}`);
  console.log(`  IMU_DEVICE_TOKEN=${token}`);
} finally {
  await pool.end();
}
