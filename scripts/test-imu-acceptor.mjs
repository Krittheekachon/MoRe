import "dotenv/config";
import assert from "node:assert/strict";
import pg from "pg";
import { WebSocket } from "ws";
import { createImuAcceptorServer } from "../services/imu-acceptor/server.mjs";
import { IMU_DEFAULT_SENSOR_IDS } from "../src/lib/imu/protocol-core.mjs";
import {
  generateDeviceToken,
  resolveInternalSecret,
  resolveTicketSecret,
  sha256Hex,
  signStreamTicket,
} from "../src/lib/imu/ticket-core.mjs";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required to run test-imu-acceptor.mjs");
}

const pool = new pg.Pool({ connectionString, max: 6 });
const testCode = `pi-test-${Date.now()}`;
const token = generateDeviceToken();
const tokenHash = sha256Hex(token);
const ticketSecret = resolveTicketSecret({ AUTH_SESSION_SECRET: "t".repeat(64) });
const internalSecret = resolveInternalSecret({ AUTH_SESSION_SECRET: "t".repeat(64) });

let deviceDbId = null;
let recordingDbId = null;
const acceptor = createImuAcceptorServer({
  pool,
  ticketSecret,
  internalSecret,
  chunkFlushMs: 200,
  chunkMaxFrames: 4,
  telemetryIntervalMs: 10,
  logger: { error: () => {}, log: () => {} },
});

function waitForMessage(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for WebSocket message"));
    }, timeoutMs);
    const onMessage = (raw) => {
      const parsed = JSON.parse(raw.toString("utf8"));
      if (predicate(parsed)) {
        cleanup();
        resolve(parsed);
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      ws.off("message", onMessage);
    };
    ws.on("message", onMessage);
  });
}

function makeSixSensorFrame(tsMs, offset) {
  const sensors = {};
  for (let i = 0; i < IMU_DEFAULT_SENSOR_IDS.length; i++) {
    sensors[IMU_DEFAULT_SENSOR_IDS[i]] = {
      ax: Number((0.1 * i + offset).toFixed(3)),
      ay: 9.81,
      az: -0.05,
      gx: 1.2,
      gy: Number((-2.5 - offset).toFixed(3)),
      gz: 0.4,
    };
  }
  return { tsMs, sensors };
}

let passed = 0;
try {
  // 1. Insert temporary test IMU device
  const inserted = await pool.query(
    `INSERT INTO imu_devices (device_code, label, token_hash, is_active) VALUES ($1, $2, $3, true) RETURNING id`,
    [testCode, "Integration Test Pi", tokenHash],
  );
  deviceDbId = inserted.rows[0].id;

  // 2. Listen on ephemeral port
  await new Promise((resolve) => acceptor.httpServer.listen(0, "127.0.0.1", resolve));
  const address = acceptor.httpServer.address();
  const baseHttp = `http://127.0.0.1:${address.port}`;
  const baseWs = `ws://127.0.0.1:${address.port}`;

  // 3. Health check
  const healthRes = await fetch(`${baseHttp}/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  passed++;

  // 4. Reject unauthorized browser stream connection
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const badWs = new WebSocket(`${baseWs}/ws/imu/stream?ticket=invalid.token`);
        badWs.on("open", () => {
          badWs.close();
          resolve();
        });
        badWs.on("error", reject);
      }),
  );
  passed++;

  // 5. Reject unauthorized Pi Bearer token on upgrade
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const badPi = new WebSocket(`${baseWs}/ws/imu/ingest`, {
          headers: { Authorization: "Bearer imu_wrong_token_0000000000000000" },
        });
        badPi.on("open", () => {
          badPi.close();
          resolve();
        });
        badPi.on("error", reject);
      }),
  );
  passed++;

  // 6. Connect authenticated browser subscriber
  const ticket = signStreamTicket({ sub: 1, role: "doctor", deviceCode: testCode }, ticketSecret, 30_000);
  const browserWs = new WebSocket(`${baseWs}/ws/imu/stream?ticket=${encodeURIComponent(ticket)}`);
  const snapshot = await waitForMessage(browserWs, (m) => m.type === "snapshot");
  assert.equal(snapshot.type, "snapshot");
  passed++;

  // 7. Connect authenticated Pi client + hello handshake
  const piWs = new WebSocket(`${baseWs}/ws/imu/ingest`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  await new Promise((resolve, reject) => {
    piWs.once("open", resolve);
    piWs.once("error", reject);
  });

  const ackPromise = waitForMessage(piWs, (m) => m.type === "ack");
  piWs.send(
    JSON.stringify({
      type: "hello",
      protocolVersion: 1,
      deviceId: testCode,
      sampleRateHz: 50,
      sensors: IMU_DEFAULT_SENSOR_IDS.map((id) => ({ id, placement: "unassigned" })),
    }),
  );
  const ack = await ackPromise;
  assert.equal(ack.status, "ok");
  assert.equal(ack.deviceId, testCode);
  passed++;

  // 8. Malformed JSON produces structured error without dropping connection
  const errPromise = waitForMessage(piWs, (m) => m.type === "error");
  piWs.send("{bad json");
  const errMsg = await errPromise;
  assert.equal(errMsg.code, "INVALID_JSON");
  passed++;

  // 9. Create imu_recordings row and tell Acceptor to start recording
  const recRow = await pool.query(
    `INSERT INTO imu_recordings (device_id, status, sample_rate_hz, sensor_map_json, notes)
     VALUES ($1, 'recording', 50, $2::jsonb, 'automated integration test') RETURNING id`,
    [deviceDbId, JSON.stringify(IMU_DEFAULT_SENSOR_IDS.map((id) => ({ id, placement: "unassigned" })))],
  );
  recordingDbId = recRow.rows[0].id;

  const controlPromise = waitForMessage(piWs, (m) => m.type === "control" && m.command === "start_recording");
  const startRes = await fetch(`${baseHttp}/internal/recordings/start`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-IMU-Internal-Secret": internalSecret,
    },
    body: JSON.stringify({ recordingId: recordingDbId, deviceCode: testCode }),
  });
  assert.equal(startRes.status, 200);
  const controlMsg = await controlPromise;
  assert.equal(controlMsg.recordingId, recordingDbId);
  passed++;

  // 10. Push 2 batches totaling 6 frames (with a seq gap of 1 dropped batch) and verify live telemetry reaches browser
  const telemetryPromise = waitForMessage(browserWs, (m) => m.type === "telemetry" && m.deviceCode === testCode);
  piWs.send(
    JSON.stringify({
      type: "imu_batch",
      deviceId: testCode,
      seq: 1,
      frames: [
        makeSixSensorFrame(1000, 0.1),
        makeSixSensorFrame(1020, 0.2),
        makeSixSensorFrame(1040, 0.3),
        makeSixSensorFrame(1060, 0.4),
      ],
    }),
  );
  const liveTelemetry = await telemetryPromise;
  assert.equal(Object.keys(liveTelemetry.frame.sensors).length, 6);
  assert.equal(liveTelemetry.activeRecordingId, recordingDbId);
  passed++;

  // Send second batch with seq=3 (simulating seq=2 dropped)
  piWs.send(
    JSON.stringify({
      type: "imu_batch",
      deviceId: testCode,
      seq: 3,
      frames: [makeSixSensorFrame(1080, 0.5), makeSixSensorFrame(1100, 0.6)],
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 150));

  // 11. Stop recording and verify all 6 frames + 2 chunks persisted accurately in PostgreSQL
  const stopRes = await fetch(`${baseHttp}/internal/recordings/stop`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-IMU-Internal-Secret": internalSecret,
    },
    body: JSON.stringify({ recordingId: recordingDbId, deviceCode: testCode }),
  });
  assert.equal(stopRes.status, 200);
  const stopData = await stopRes.json();
  assert.equal(stopData.frameCount, 6);
  assert.equal(stopData.droppedFrames, 1);

  const dbRec = await pool.query(`SELECT status, frame_count, dropped_frames, ended_at FROM imu_recordings WHERE id = $1`, [
    recordingDbId,
  ]);
  assert.equal(dbRec.rows[0].status, "completed");
  assert.equal(dbRec.rows[0].frame_count, 6);
  assert.equal(dbRec.rows[0].dropped_frames, 1);
  assert.ok(dbRec.rows[0].ended_at !== null);

  const dbChunks = await pool.query(
    `SELECT chunk_index, started_ts_ms, ended_ts_ms, frame_count, frames_json FROM imu_raw_chunks WHERE recording_id = $1 ORDER BY chunk_index ASC`,
    [recordingDbId],
  );
  assert.equal(dbChunks.rows.length, 2);
  assert.equal(dbChunks.rows[0].chunk_index, 0);
  assert.equal(dbChunks.rows[0].frame_count, 4);
  assert.equal(Number(dbChunks.rows[0].started_ts_ms), 1000);
  assert.equal(Number(dbChunks.rows[0].ended_ts_ms), 1060);
  assert.equal(dbChunks.rows[1].chunk_index, 1);
  assert.equal(dbChunks.rows[1].frame_count, 2);
  assert.equal(Object.keys(dbChunks.rows[1].frames_json[1].sensors).length, 6);
  passed++;

  piWs.close();
  browserWs.close();
  console.log(`test-imu-acceptor: ${passed}/${passed} PostgreSQL + WebSocket integration checks passed`);
} finally {
  await acceptor.close().catch(() => {});
  if (recordingDbId) {
    await pool.query(`DELETE FROM imu_raw_chunks WHERE recording_id = $1`, [recordingDbId]).catch(() => {});
    await pool.query(`DELETE FROM imu_recordings WHERE id = $1`, [recordingDbId]).catch(() => {});
  }
  if (deviceDbId) {
    await pool.query(`DELETE FROM imu_devices WHERE id = $1`, [deviceDbId]).catch(() => {});
  }
  await pool.end();
}
