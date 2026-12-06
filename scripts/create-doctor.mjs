import { randomBytes, scrypt } from "node:crypto";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ quiet: true });

function arg(flag) {
  const index = process.argv.indexOf(flag);
  return index !== -1 ? process.argv[index + 1] : undefined;
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const digest = await new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (err, out) =>
      err ? reject(err) : resolve(out),
    );
  });
  return `scrypt$131072$8$1$${salt.toString("base64url")}$${digest.toString("base64url")}`;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in .env");
  }

  const login = (arg("--login") ?? process.env.DOCTOR_LOGIN ?? "").trim();
  const displayName = (arg("--name") ?? process.env.DOCTOR_NAME ?? "").trim();
  const password = arg("--password") ?? process.env.DOCTOR_PASSWORD ?? "";
  const updateExisting = process.argv.includes("--update");

  if (!login || login.length > 30) {
    console.error('Usage: node scripts/create-doctor.mjs --login <login_name> --name "<display_name>" --password "<min_8_chars>" [--update]');
    console.error("You may also pass DOCTOR_LOGIN, DOCTOR_NAME, and DOCTOR_PASSWORD as environment variables.");
    process.exitCode = 1;
    return;
  }
  if (["doctor", "more-demo-doctor"].includes(login.toLowerCase())) {
    throw new Error(`Login name "${login}" is reserved for synthetic Demo isolation. Choose a real doctor login name (e.g. dr.somchai).`);
  }
  if (!displayName || displayName.length > 100) {
    throw new Error("Display name (--name / DOCTOR_NAME) is required (1-100 chars).");
  }
  if (password.length < 8) {
    throw new Error("Password (--password / DOCTOR_PASSWORD) must be at least 8 characters.");
  }

  const passwordHash = await hashPassword(password);
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });

  try {
    await client.connect();
    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT id, role, display_name, is_active FROM users WHERE login_name = $1 FOR UPDATE",
      [login],
    );

    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      if (row.role !== "doctor") {
        throw new Error(`Existing user "${login}" has role "${row.role}", not "doctor". Refusing to modify.`);
      }
      if (!updateExisting) {
        await client.query("ROLLBACK");
        console.log(`Doctor account "${login}" (id=${row.id}, name="${row.display_name}") already exists. Re-run with --update to reset password/name.`);
        return;
      }
      await client.query(
        `UPDATE users
         SET display_name = $1, password_hash = $2, is_active = true, password_change_required = false, updated_at = NOW()
         WHERE id = $3`,
        [displayName, passwordHash, row.id],
      );
      await client.query("COMMIT");
      console.log(`Updated real doctor account "${login}" (id=${row.id}, name="${displayName}").`);
      return;
    }

    const inserted = await client.query(
      `INSERT INTO users (role, login_name, password_hash, password_change_required, display_name, is_active, created_at, updated_at)
       VALUES ('doctor', $1, $2, false, $3, true, NOW(), NOW())
       RETURNING id`,
      [login, passwordHash, displayName],
    );
    await client.query("COMMIT");
    console.log(`Created real doctor account "${login}" (id=${inserted.rows[0].id}, name="${displayName}").`);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Failed to create doctor account:", error instanceof Error ? error.message : "DATABASE_ERROR");
  process.exitCode = 1;
});
