import assert from "node:assert/strict";
import {
  IMU_DEFAULT_SENSOR_IDS,
  IMU_MAX_MESSAGE_BYTES,
  IMU_PROTOCOL_VERSION,
  defaultSensorMap,
  isValidDeviceCode,
  validatePiMessage,
  validateSensorMap,
  validateSixAxisReading,
} from "../src/lib/imu/protocol-core.mjs";
import {
  generateDeviceToken,
  resolveInternalSecret,
  resolveTicketSecret,
  sha256Hex,
  signStreamTicket,
  verifyStreamTicket,
} from "../src/lib/imu/ticket-core.mjs";

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
}

const sampleReading = { ax: 0.12, ay: 9.81, az: -0.25, gx: 1.5, gy: -12.4, gz: 0.03 };

check("default sensor map has 6 unassigned sensors", () => {
  const map = defaultSensorMap();
  assert.equal(map.length, 6);
  assert.deepEqual(
    map.map((s) => s.id),
    IMU_DEFAULT_SENSOR_IDS,
  );
  assert.ok(map.every((s) => s.placement === "unassigned"));
});

check("device code validation accepts safe ids and rejects unsafe ones", () => {
  assert.equal(isValidDeviceCode("pi-imu-01"), true);
  assert.equal(isValidDeviceCode("Pi_Lab.02"), true);
  assert.equal(isValidDeviceCode("a"), false);
  assert.equal(isValidDeviceCode("../bad"), false);
  assert.equal(isValidDeviceCode("pi with space"), false);
});

check("6-axis reading validator accepts valid a+g and rejects magnetometer or NaN", () => {
  const ok = validateSixAxisReading(sampleReading);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.reading, sampleReading);

  const mag = validateSixAxisReading({ ...sampleReading, mx: 1.0 });
  assert.equal(mag.ok, false);

  const nanVal = validateSixAxisReading({ ...sampleReading, ax: Number.NaN });
  assert.equal(nanVal.ok, false);

  const outOfRange = validateSixAxisReading({ ...sampleReading, ax: 9999 });
  assert.equal(outOfRange.ok, false);
});

check("hello message validates protocol v1 and flexible 6-sensor metadata", () => {
  const res = validatePiMessage(
    JSON.stringify({
      type: "hello",
      protocolVersion: IMU_PROTOCOL_VERSION,
      deviceId: "pi-imu-01",
      sampleRateHz: 50,
      sensors: [
        { id: "imu_1", placement: "right_thigh" },
        { id: "imu_2", placement: "unassigned" },
      ],
    }),
  );
  assert.equal(res.ok, true);
  assert.equal(res.message.type, "hello");
  assert.equal(res.message.sampleRateHz, 50);
  assert.equal(res.message.sensors.length, 2);
});

check("hello rejects more than 6 sensors or duplicate sensor ids", () => {
  const seven = Array.from({ length: 7 }, (_, i) => ({ id: `imu_${i + 1}`, placement: "unassigned" }));
  assert.equal(validateSensorMap(seven).ok, false);

  const dup = [
    { id: "imu_1", placement: "a" },
    { id: "imu_1", placement: "b" },
  ];
  assert.equal(validateSensorMap(dup).ok, false);
});

check("imu_sample normalizes cleanly into a 1-frame imu_batch", () => {
  const res = validatePiMessage(
    JSON.stringify({
      type: "imu_sample",
      deviceId: "pi-imu-01",
      seq: 1,
      tsMs: 1200,
      sensors: {
        imu_1: sampleReading,
        imu_2: sampleReading,
        imu_3: sampleReading,
        imu_4: sampleReading,
        imu_5: sampleReading,
        imu_6: sampleReading,
      },
    }),
  );
  assert.equal(res.ok, true);
  assert.equal(res.message.type, "imu_batch");
  assert.equal(res.message.frames.length, 1);
  assert.equal(Object.keys(res.message.frames[0].sensors).length, 6);
});

check("imu_batch validates multi-frame 6-sensor payload and rejects bad frames", () => {
  const good = validatePiMessage(
    JSON.stringify({
      type: "imu_batch",
      deviceId: "pi-imu-01",
      seq: 10,
      frames: [
        { tsMs: 100, sensors: { imu_1: sampleReading, imu_2: sampleReading } },
        { tsMs: 120, sensors: { imu_1: sampleReading, imu_2: sampleReading } },
      ],
    }),
  );
  assert.equal(good.ok, true);
  assert.equal(good.message.frames.length, 2);

  const emptyFrames = validatePiMessage(
    JSON.stringify({ type: "imu_batch", deviceId: "pi-imu-01", seq: 11, frames: [] }),
  );
  assert.equal(emptyFrames.ok, false);

  const oversized = validatePiMessage("x".repeat(IMU_MAX_MESSAGE_BYTES + 10));
  assert.equal(oversized.ok, false);
  assert.equal(oversized.code, "PAYLOAD_TOO_LARGE");

  const malformed = validatePiMessage("{not valid json");
  assert.equal(malformed.ok, false);
  assert.equal(malformed.code, "INVALID_JSON");
});

check("HMAC stream tickets sign, verify, reject tampering and expiration", () => {
  const secret = resolveTicketSecret({ AUTH_SESSION_SECRET: "a".repeat(64) });
  const internal = resolveInternalSecret({ AUTH_SESSION_SECRET: "a".repeat(64) });
  assert.notEqual(secret, internal);

  const now = 1_700_000_000_000;
  const ticket = signStreamTicket({ sub: 7, role: "doctor", deviceCode: "pi-imu-01" }, secret, 30_000, now);
  const valid = verifyStreamTicket(ticket, secret, now + 5_000);
  assert.equal(valid.ok, true);
  assert.equal(valid.payload.sub, 7);
  assert.equal(valid.payload.role, "doctor");
  assert.equal(valid.payload.deviceCode, "pi-imu-01");

  const expired = verifyStreamTicket(ticket, secret, now + 31_000);
  assert.equal(expired.ok, false);

  const tampered = verifyStreamTicket(`${ticket}x`, secret, now + 5_000);
  assert.equal(tampered.ok, false);
});

check("device token generator produces distinct high-entropy tokens and deterministic SHA-256", () => {
  const a = generateDeviceToken();
  const b = generateDeviceToken();
  assert.ok(a.startsWith("imu_") && a.length >= 52);
  assert.notEqual(a, b);
  assert.equal(sha256Hex(a).length, 64);
  assert.equal(sha256Hex(a), sha256Hex(a));
});

console.log(`test-imu-protocol: ${passed}/${passed} checks passed`);
