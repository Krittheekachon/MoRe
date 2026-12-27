// Pure zero-dependency Node crypto helpers shared between Next.js and services/imu-acceptor.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function sha256Hex(value) {
  return createHash("sha256").update(String(value), "utf8").digest("hex");
}

export function generateDeviceToken() {
  return `imu_${randomBytes(24).toString("hex")}`;
}

export function constantTimeEqual(a, b) {
  const left = Buffer.from(String(a), "utf8");
  const right = Buffer.from(String(b), "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function resolveTicketSecret(env = process.env) {
  if (env.IMU_TICKET_SECRET && env.IMU_TICKET_SECRET.length >= 32) {
    return env.IMU_TICKET_SECRET;
  }
  if (env.AUTH_SESSION_SECRET && env.AUTH_SESSION_SECRET.length >= 32) {
    return createHmac("sha256", env.AUTH_SESSION_SECRET)
      .update("more-imu-ws-ticket-v1")
      .digest("hex");
  }
  throw new Error("IMU_TICKET_SECRET or AUTH_SESSION_SECRET (min 32 chars) is required");
}

export function resolveInternalSecret(env = process.env) {
  const base = resolveTicketSecret(env);
  return createHmac("sha256", base).update("more-imu-internal-control-v1").digest("hex");
}

export function signStreamTicket(payload, secret, ttlMs = 30_000, nowMs = Date.now()) {
  const body = {
    sub: payload.sub,
    role: payload.role,
    deviceCode: payload.deviceCode ?? null,
    exp: nowMs + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyStreamTicket(token, secret, nowMs = Date.now()) {
  if (typeof token !== "string" || !token.includes(".")) {
    return { ok: false, reason: "malformed" };
  }
  const parts = token.split(".");
  if (parts.length !== 2) {
    return { ok: false, reason: "malformed" };
  }
  const [encoded, sig] = parts;
  if (!encoded || !sig) {
    return { ok: false, reason: "malformed" };
  }
  const expected = createHmac("sha256", secret).update(encoded).digest("base64url");
  if (!constantTimeEqual(sig, expected)) {
    return { ok: false, reason: "invalid_signature" };
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid_payload" };
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    typeof parsed.exp !== "number" ||
    parsed.exp <= nowMs ||
    typeof parsed.role !== "string"
  ) {
    return { ok: false, reason: "expired_or_invalid" };
  }
  return {
    ok: true,
    payload: {
      sub: typeof parsed.sub === "number" ? parsed.sub : null,
      role: parsed.role,
      deviceCode: typeof parsed.deviceCode === "string" ? parsed.deviceCode : null,
      exp: parsed.exp,
    },
  };
}
