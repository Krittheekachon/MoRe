// Pure zero-dependency ESM protocol & validation core shared between Next.js and services/imu-acceptor.
// Supports 6-axis IMU raw data (ax, ay, az, gx, gy, gz) across up to 6 sensors per frame.

export const IMU_PROTOCOL_VERSION = 1;
export const IMU_MAX_SENSORS = 6;
export const IMU_DEFAULT_SENSOR_IDS = ["imu_1", "imu_2", "imu_3", "imu_4", "imu_5", "imu_6"];
export const IMU_MAX_FRAMES_PER_BATCH = 200;
export const IMU_MAX_MESSAGE_BYTES = 131_072; // 128 KiB ceiling against public-internet DoS
export const IMU_ACCEL_ABS_MAX = 250; // Covers >= +/-20g in m/s^2 or g
export const IMU_GYRO_ABS_MAX = 5000; // Covers >= +/-2000 deg/s or rad/s

const DEVICE_CODE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,59}$/;
const SENSOR_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/;

export function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isValidDeviceCode(value) {
  return typeof value === "string" && DEVICE_CODE_RE.test(value);
}

export function isValidSensorId(value) {
  return typeof value === "string" && SENSOR_ID_RE.test(value);
}

export function defaultSensorMap() {
  return IMU_DEFAULT_SENSOR_IDS.map((id) => ({ id, placement: "unassigned" }));
}

export function validateSensorMap(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > IMU_MAX_SENSORS) {
    return { ok: false, error: `sensors must contain 1 to ${IMU_MAX_SENSORS} entries` };
  }
  const seen = new Set();
  const normalized = [];
  for (const item of input) {
    if (typeof item === "string") {
      const id = item.trim();
      if (!isValidSensorId(id) || seen.has(id)) {
        return { ok: false, error: `invalid or duplicate sensor id: ${String(item)}` };
      }
      seen.add(id);
      normalized.push({ id, placement: "unassigned" });
      continue;
    }
    if (!isPlainObject(item)) {
      return { ok: false, error: "sensor entry must be an object or string" };
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!isValidSensorId(id) || seen.has(id)) {
      return { ok: false, error: `invalid or duplicate sensor id: ${id || "(empty)"}` };
    }
    const placementRaw = item.placement === undefined ? "unassigned" : item.placement;
    if (typeof placementRaw !== "string") {
      return { ok: false, error: `placement for ${id} must be a string` };
    }
    const placement = placementRaw.trim().slice(0, 60) || "unassigned";
    seen.add(id);
    normalized.push({ id, placement });
  }
  return { ok: true, sensors: normalized };
}

function finiteInRange(value, limit) {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;
}

export function validateSixAxisReading(raw) {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "sensor reading must be an object" };
  }
  const keys = Object.keys(raw);
  for (const key of keys) {
    if (key !== "ax" && key !== "ay" && key !== "az" && key !== "gx" && key !== "gy" && key !== "gz") {
      return { ok: false, error: `unsupported sensor field: ${key}` };
    }
  }
  if (
    !finiteInRange(raw.ax, IMU_ACCEL_ABS_MAX) ||
    !finiteInRange(raw.ay, IMU_ACCEL_ABS_MAX) ||
    !finiteInRange(raw.az, IMU_ACCEL_ABS_MAX)
  ) {
    return { ok: false, error: "accelerometer axes (ax, ay, az) must be finite numbers within range" };
  }
  if (
    !finiteInRange(raw.gx, IMU_GYRO_ABS_MAX) ||
    !finiteInRange(raw.gy, IMU_GYRO_ABS_MAX) ||
    !finiteInRange(raw.gz, IMU_GYRO_ABS_MAX)
  ) {
    return { ok: false, error: "gyroscope axes (gx, gy, gz) must be finite numbers within range" };
  }
  return {
    ok: true,
    reading: {
      ax: raw.ax,
      ay: raw.ay,
      az: raw.az,
      gx: raw.gx,
      gy: raw.gy,
      gz: raw.gz,
    },
  };
}

function validateFrame(rawFrame) {
  if (!isPlainObject(rawFrame)) {
    return { ok: false, error: "frame must be an object" };
  }
  const tsMs = rawFrame.tsMs;
  if (typeof tsMs !== "number" || !Number.isSafeInteger(tsMs) || tsMs < 0) {
    return { ok: false, error: "frame.tsMs must be a non-negative safe integer" };
  }
  if (!isPlainObject(rawFrame.sensors)) {
    return { ok: false, error: "frame.sensors must be an object keyed by sensorId" };
  }
  const entries = Object.entries(rawFrame.sensors);
  if (entries.length < 1 || entries.length > IMU_MAX_SENSORS) {
    return { ok: false, error: `frame.sensors must contain 1 to ${IMU_MAX_SENSORS} sensors` };
  }
  const sensors = {};
  for (const [sensorId, rawReading] of entries) {
    if (!isValidSensorId(sensorId)) {
      return { ok: false, error: `invalid sensorId: ${sensorId}` };
    }
    const checked = validateSixAxisReading(rawReading);
    if (!checked.ok) {
      return { ok: false, error: `${sensorId}: ${checked.error}` };
    }
    sensors[sensorId] = checked.reading;
  }
  return { ok: true, frame: { tsMs, sensors } };
}

export function validatePiMessage(rawInput) {
  let payload;
  if (typeof rawInput === "string") {
    if (Buffer.byteLength(rawInput, "utf8") > IMU_MAX_MESSAGE_BYTES) {
      return { ok: false, code: "PAYLOAD_TOO_LARGE", error: "message exceeds 128 KiB limit" };
    }
    try {
      payload = JSON.parse(rawInput);
    } catch {
      return { ok: false, code: "INVALID_JSON", error: "malformed JSON payload" };
    }
  } else {
    payload = rawInput;
  }

  if (!isPlainObject(payload) || typeof payload.type !== "string") {
    return { ok: false, code: "INVALID_ENVELOPE", error: "message must be an object with string type" };
  }

  if (payload.type === "ping") {
    const tsMs = payload.tsMs;
    if (tsMs !== undefined && (typeof tsMs !== "number" || !Number.isSafeInteger(tsMs) || tsMs < 0)) {
      return { ok: false, code: "INVALID_PAYLOAD", error: "ping.tsMs must be a non-negative integer" };
    }
    return { ok: true, message: { type: "ping", tsMs } };
  }

  if (payload.type === "hello") {
    const version = payload.protocolVersion ?? IMU_PROTOCOL_VERSION;
    if (version !== IMU_PROTOCOL_VERSION) {
      return {
        ok: false,
        code: "UNSUPPORTED_PROTOCOL",
        error: `protocolVersion ${String(version)} is not supported (expected ${IMU_PROTOCOL_VERSION})`,
      };
    }
    if (!isValidDeviceCode(payload.deviceId)) {
      return { ok: false, code: "INVALID_DEVICE_ID", error: "deviceId must be 2-60 safe ASCII characters" };
    }
    let sampleRateHz = null;
    if (payload.sampleRateHz !== undefined && payload.sampleRateHz !== null) {
      if (
        typeof payload.sampleRateHz !== "number" ||
        !Number.isInteger(payload.sampleRateHz) ||
        payload.sampleRateHz < 1 ||
        payload.sampleRateHz > 500
      ) {
        return { ok: false, code: "INVALID_PAYLOAD", error: "sampleRateHz must be an integer between 1 and 500" };
      }
      sampleRateHz = payload.sampleRateHz;
    }
    let sensors = defaultSensorMap();
    if (payload.sensors !== undefined) {
      const checkedSensors = validateSensorMap(payload.sensors);
      if (!checkedSensors.ok) {
        return { ok: false, code: "INVALID_PAYLOAD", error: checkedSensors.error };
      }
      sensors = checkedSensors.sensors;
    }
    const token = typeof payload.token === "string" && payload.token.length >= 16 && payload.token.length <= 256
      ? payload.token
      : undefined;
    return {
      ok: true,
      message: {
        type: "hello",
        protocolVersion: IMU_PROTOCOL_VERSION,
        deviceId: payload.deviceId,
        sampleRateHz,
        sensors,
        token,
      },
    };
  }

  if (payload.type === "imu_sample") {
    if (!isValidDeviceCode(payload.deviceId)) {
      return { ok: false, code: "INVALID_DEVICE_ID", error: "invalid deviceId" };
    }
    if (typeof payload.seq !== "number" || !Number.isSafeInteger(payload.seq) || payload.seq < 0) {
      return { ok: false, code: "INVALID_PAYLOAD", error: "seq must be a non-negative integer" };
    }
    const checked = validateFrame({ tsMs: payload.tsMs, sensors: payload.sensors });
    if (!checked.ok) {
      return { ok: false, code: "INVALID_PAYLOAD", error: checked.error };
    }
    return {
      ok: true,
      message: {
        type: "imu_batch",
        deviceId: payload.deviceId,
        seq: payload.seq,
        frames: [checked.frame],
      },
    };
  }

  if (payload.type === "imu_batch") {
    if (!isValidDeviceCode(payload.deviceId)) {
      return { ok: false, code: "INVALID_DEVICE_ID", error: "invalid deviceId" };
    }
    if (typeof payload.seq !== "number" || !Number.isSafeInteger(payload.seq) || payload.seq < 0) {
      return { ok: false, code: "INVALID_PAYLOAD", error: "seq must be a non-negative integer" };
    }
    if (!Array.isArray(payload.frames) || payload.frames.length < 1 || payload.frames.length > IMU_MAX_FRAMES_PER_BATCH) {
      return {
        ok: false,
        code: "INVALID_PAYLOAD",
        error: `frames must contain 1 to ${IMU_MAX_FRAMES_PER_BATCH} frames`,
      };
    }
    const frames = [];
    for (let i = 0; i < payload.frames.length; i++) {
      const checked = validateFrame(payload.frames[i]);
      if (!checked.ok) {
        return { ok: false, code: "INVALID_PAYLOAD", error: `frames[${i}]: ${checked.error}` };
      }
      frames.push(checked.frame);
    }
    return {
      ok: true,
      message: {
        type: "imu_batch",
        deviceId: payload.deviceId,
        seq: payload.seq,
        frames,
      },
    };
  }

  return { ok: false, code: "UNKNOWN_TYPE", error: `unsupported message type: ${payload.type}` };
}
