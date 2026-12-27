import http from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import {
  IMU_MAX_MESSAGE_BYTES,
  defaultSensorMap,
  isValidDeviceCode,
  validatePiMessage,
  validateSensorMap,
} from "../../src/lib/imu/protocol-core.mjs";
import {
  constantTimeEqual,
  resolveInternalSecret,
  resolveTicketSecret,
  sha256Hex,
  verifyStreamTicket,
} from "../../src/lib/imu/ticket-core.mjs";

const MAX_RING_BUFFER = 300;
const STREAM_BACKPRESSURE_BYTES = 262_144;
const LAST_SEEN_TOUCH_INTERVAL_MS = 15_000;
const AUTH_TIMEOUT_MS = 8_000;

function safeJsonSend(ws, data) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

function parseBearerToken(authHeader) {
  if (typeof authHeader !== "string") return null;
  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith("bearer ")) return null;
  const token = trimmed.slice(7).trim();
  return token.length >= 16 && token.length <= 256 ? token : null;
}

function readHttpJson(req, maxBytes = 32_768) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function writeHttpJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

/**
 * Creates a standalone IMU WebSocket Acceptor server.
 *
 * WebSocket endpoints:
 *   - /ws/imu/ingest : Raspberry Pi WS clients push 6-axis raw frames (up to 6 sensors)
 *   - /ws/imu/stream : Authenticated web browsers subscribe to live telemetry & status
 *
 * Internal HTTP endpoints (loopback / Docker internal network):
 *   - GET  /health
 *   - GET  /internal/devices
 *   - POST /internal/recordings/start
 *   - POST /internal/recordings/stop
 */
export function createImuAcceptorServer(options) {
  const {
    pool,
    ticketSecret = resolveTicketSecret(process.env),
    internalSecret = resolveInternalSecret(process.env),
    chunkFlushMs = 1_000,
    chunkMaxFrames = 50,
    heartbeatIntervalMs = 15_000,
    telemetryIntervalMs = 66, // ~15 Hz ceiling to browser UI
    logger = console,
  } = options;

  if (!pool) {
    throw new Error("PostgreSQL pool is required for createImuAcceptorServer");
  }

  /** @type {Map<string, any>} */
  const devices = new Map();
  /** @type {Set<{ ws: WebSocket, deviceCode: string | null, alive: boolean, lastSentByDevice: Map<string, number> }>} */
  const subscribers = new Set();

  function getOrCreateDeviceState(deviceRow) {
    let state = devices.get(deviceRow.device_code);
    if (!state) {
      state = {
        dbId: deviceRow.id,
        deviceCode: deviceRow.device_code,
        label: deviceRow.label,
        ws: null,
        connected: false,
        connectedAtMs: null,
        lastFrameAtMs: null,
        lastTouchAtMs: 0,
        sampleRateHz: null,
        sensors: defaultSensorMap(),
        hzWindow: [],
        ringBuffer: [],
        lastSeq: null,
        totalSessionFrames: 0,
        droppedFrames: 0,
        recording: null,
      };
      devices.set(deviceRow.device_code, state);
    } else {
      state.dbId = deviceRow.id;
      state.label = deviceRow.label;
    }
    return state;
  }

  function computeMeasuredHz(state, nowMs) {
    const cutoff = nowMs - 2_000;
    while (state.hzWindow.length > 0 && state.hzWindow[0] < cutoff) {
      state.hzWindow.shift();
    }
    if (state.hzWindow.length < 2) return state.hzWindow.length === 1 ? 1 : 0;
    const spanMs = Math.max(250, nowMs - state.hzWindow[0]);
    return Number(((state.hzWindow.length * 1000) / spanMs).toFixed(1));
  }

  function serializeDevice(state, nowMs = Date.now()) {
    return {
      deviceCode: state.deviceCode,
      connected: state.connected,
      connectedAtMs: state.connectedAtMs,
      lastFrameAtMs: state.lastFrameAtMs,
      sampleRateHz: state.sampleRateHz,
      measuredHz: state.connected ? computeMeasuredHz(state, nowMs) : 0,
      sensors: state.sensors,
      activeRecordingId: state.recording ? state.recording.id : null,
      activeRecordingFrames: state.recording ? state.recording.totalFrames : 0,
      droppedFrames: state.recording ? state.recording.droppedFrames : state.droppedFrames,
      lastSeq: state.lastSeq,
    };
  }

  function broadcastEvent(deviceCode, event) {
    for (const sub of subscribers) {
      if (sub.deviceCode && sub.deviceCode !== deviceCode) continue;
      safeJsonSend(sub.ws, event);
    }
  }

  function broadcastTelemetry(state, latestFrame, nowMs) {
    const summary = serializeDevice(state, nowMs);
    const payload = {
      type: "telemetry",
      deviceCode: state.deviceCode,
      serverTimeMs: nowMs,
      measuredHz: summary.measuredHz,
      activeRecordingId: summary.activeRecordingId,
      activeRecordingFrames: summary.activeRecordingFrames,
      droppedFrames: summary.droppedFrames,
      frame: latestFrame,
    };
    const serialized = JSON.stringify(payload);
    for (const sub of subscribers) {
      if (sub.deviceCode && sub.deviceCode !== state.deviceCode) continue;
      if (sub.ws.readyState !== WebSocket.OPEN) continue;
      if (sub.ws.bufferedAmount > STREAM_BACKPRESSURE_BYTES) continue;
      const lastSent = sub.lastSentByDevice.get(state.deviceCode) ?? 0;
      if (nowMs - lastSent < telemetryIntervalMs) continue;
      sub.lastSentByDevice.set(state.deviceCode, nowMs);
      try {
        sub.ws.send(serialized);
      } catch {
        // Ignore broken browser sockets; heartbeat/close cleans up.
      }
    }
  }

  async function touchDeviceLastSeen(dbId, state, nowMs, force = false) {
    if (!force && nowMs - state.lastTouchAtMs < LAST_SEEN_TOUCH_INTERVAL_MS) return;
    state.lastTouchAtMs = nowMs;
    try {
      await pool.query(
        `UPDATE imu_devices SET last_seen_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [dbId],
      );
    } catch (err) {
      logger.error("[imu-acceptor] failed updating last_seen_at:", err.message);
    }
  }

  async function authenticateDeviceToken(rawToken) {
    if (!rawToken) return null;
    const hash = sha256Hex(rawToken);
    const result = await pool.query(
      `SELECT id, device_code, label, is_active FROM imu_devices WHERE token_hash = $1 LIMIT 1`,
      [hash],
    );
    const row = result.rows[0];
    if (!row || !row.is_active) return null;
    return row;
  }

  function queueChunkFlush(state) {
    const rec = state.recording;
    if (!rec || rec.buffer.length === 0) return Promise.resolve();
    const framesToPersist = rec.buffer.splice(0, rec.buffer.length);
    const chunkIndex = rec.nextChunkIndex++;
    const startedTsMs = framesToPersist[0].tsMs;
    const endedTsMs = framesToPersist[framesToPersist.length - 1].tsMs;
    const persistedTotal = rec.totalFrames;
    const persistedDropped = rec.droppedFrames;

    rec.flushChain = rec.flushChain
      .then(async () => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(
            `INSERT INTO imu_raw_chunks (recording_id, chunk_index, started_ts_ms, ended_ts_ms, frame_count, frames_json)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
            [
              rec.id,
              chunkIndex,
              String(startedTsMs),
              String(endedTsMs),
              framesToPersist.length,
              JSON.stringify(framesToPersist),
            ],
          );
          await client.query(
            `UPDATE imu_recordings SET frame_count = $1, dropped_frames = $2 WHERE id = $3`,
            [persistedTotal, persistedDropped, rec.id],
          );
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          logger.error(
            `[imu-acceptor] failed flushing chunk ${chunkIndex} for recording ${rec.id}:`,
            err.message,
          );
        } finally {
          client.release();
        }
      });

    return rec.flushChain;
  }

  async function startRecordingForDevice(params) {
    const { recordingId, deviceCode, sensorMap } = params;
    if (!Number.isInteger(recordingId) || recordingId <= 0) {
      throw Object.assign(new Error("Invalid recordingId"), { statusCode: 400 });
    }
    if (!isValidDeviceCode(deviceCode)) {
      throw Object.assign(new Error("Invalid deviceCode"), { statusCode: 400 });
    }
    const rowRes = await pool.query(
      `SELECT id, device_code, label, is_active FROM imu_devices WHERE device_code = $1 LIMIT 1`,
      [deviceCode],
    );
    const deviceRow = rowRes.rows[0];
    if (!deviceRow || !deviceRow.is_active) {
      throw Object.assign(new Error("IMU device not found or inactive"), { statusCode: 404 });
    }
    const state = getOrCreateDeviceState(deviceRow);
    if (state.recording) {
      throw Object.assign(
        new Error(`Device ${deviceCode} already has active recording ${state.recording.id}`),
        { statusCode: 409 },
      );
    }
    if (sensorMap) {
      const checked = validateSensorMap(sensorMap);
      if (checked.ok) {
        state.sensors = checked.sensors;
      }
    }
    const rec = {
      id: recordingId,
      nextChunkIndex: 0,
      buffer: [],
      totalFrames: 0,
      droppedFrames: 0,
      flushChain: Promise.resolve(),
      flushTimer: null,
    };
    rec.flushTimer = setInterval(() => {
      if (rec.buffer.length > 0) {
        void queueChunkFlush(state);
      }
    }, chunkFlushMs);
    rec.flushTimer.unref?.();
    state.recording = rec;

    if (state.connected && state.ws) {
      safeJsonSend(state.ws, {
        type: "control",
        command: "start_recording",
        recordingId,
        serverTimeMs: Date.now(),
      });
    }
    broadcastEvent(deviceCode, {
      type: "recording_status",
      deviceCode,
      recordingId,
      status: "recording",
      frameCount: 0,
      droppedFrames: 0,
    });
    return { ok: true, recordingId, deviceCode, connected: state.connected };
  }

  async function stopRecordingForDevice(params) {
    const { deviceCode, recordingId, finalStatus = "completed" } = params;
    let state = null;
    if (deviceCode && devices.has(deviceCode)) {
      state = devices.get(deviceCode);
    } else if (Number.isInteger(recordingId)) {
      for (const candidate of devices.values()) {
        if (candidate.recording?.id === recordingId) {
          state = candidate;
          break;
        }
      }
    }
    if (!state || !state.recording) {
      return { ok: true, alreadyStopped: true };
    }
    if (recordingId && state.recording.id !== recordingId) {
      throw Object.assign(new Error("Active recordingId mismatch"), { statusCode: 409 });
    }
    const rec = state.recording;
    if (rec.flushTimer) {
      clearInterval(rec.flushTimer);
      rec.flushTimer = null;
    }
    await queueChunkFlush(state);
    await rec.flushChain;

    const status = finalStatus === "aborted" ? "aborted" : "completed";
    await pool.query(
      `UPDATE imu_recordings
       SET status = $1, ended_at = NOW(), frame_count = $2, dropped_frames = $3
       WHERE id = $4`,
      [status, rec.totalFrames, rec.droppedFrames, rec.id],
    );
    state.recording = null;

    if (state.connected && state.ws) {
      safeJsonSend(state.ws, {
        type: "control",
        command: "stop_recording",
        recordingId: rec.id,
        serverTimeMs: Date.now(),
      });
    }
    broadcastEvent(state.deviceCode, {
      type: "recording_status",
      deviceCode: state.deviceCode,
      recordingId: rec.id,
      status,
      frameCount: rec.totalFrames,
      droppedFrames: rec.droppedFrames,
    });
    return {
      ok: true,
      recordingId: rec.id,
      deviceCode: state.deviceCode,
      status,
      frameCount: rec.totalFrames,
      droppedFrames: rec.droppedFrames,
    };
  }

  function isInternalAuthorized(req) {
    const supplied = req.headers["x-imu-internal-secret"];
    return typeof supplied === "string" && constantTimeEqual(supplied, internalSecret);
  }

  const httpServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      if (req.method === "GET" && url.pathname === "/health") {
        let activeRecordings = 0;
        let connectedDevices = 0;
        for (const state of devices.values()) {
          if (state.connected) connectedDevices++;
          if (state.recording) activeRecordings++;
        }
        writeHttpJson(res, 200, {
          ok: true,
          connectedDevices,
          activeRecordings,
          subscribers: subscribers.size,
          serverTimeMs: Date.now(),
        });
        return;
      }

      if (url.pathname.startsWith("/internal/")) {
        if (!isInternalAuthorized(req)) {
          writeHttpJson(res, 401, { error: "Unauthorized internal request" });
          return;
        }
        if (req.method === "GET" && url.pathname === "/internal/devices") {
          const nowMs = Date.now();
          const list = Array.from(devices.values()).map((state) => serializeDevice(state, nowMs));
          writeHttpJson(res, 200, { devices: list, serverTimeMs: nowMs });
          return;
        }
        if (req.method === "POST" && url.pathname === "/internal/recordings/start") {
          const body = await readHttpJson(req);
          const result = await startRecordingForDevice(body);
          writeHttpJson(res, 200, result);
          return;
        }
        if (req.method === "POST" && url.pathname === "/internal/recordings/stop") {
          const body = await readHttpJson(req);
          const result = await stopRecordingForDevice(body);
          writeHttpJson(res, 200, result);
          return;
        }
      }

      writeHttpJson(res, 404, { error: "Not found" });
    } catch (err) {
      const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
      writeHttpJson(res, status, { error: status >= 500 ? "Internal error" : err.message });
    }
  });

  const ingestWss = new WebSocketServer({
    noServer: true,
    maxPayload: IMU_MAX_MESSAGE_BYTES,
  });

  const streamWss = new WebSocketServer({
    noServer: true,
    maxPayload: 16_384,
  });

  ingestWss.on("connection", (ws, req, preAuthedDevice) => {
    let authedDevice = preAuthedDevice || null;
    let state = null;
    let helloDone = false;
    ws.isAlive = true;

    const bindState = (deviceRow) => {
      const target = getOrCreateDeviceState(deviceRow);
      if (target.ws && target.ws !== ws) {
        try {
          target.ws.close(4009, "Replaced by newer device connection");
        } catch {
          // Ignore close errors.
        }
      }
      const nowMs = Date.now();
      target.ws = ws;
      target.connected = true;
      target.connectedAtMs = nowMs;
      state = target;
      void touchDeviceLastSeen(deviceRow.id, target, nowMs, true);
      broadcastEvent(target.deviceCode, {
        type: "device_status",
        device: serializeDevice(target, nowMs),
      });
    };

    if (authedDevice) {
      bindState(authedDevice);
    }

    const authTimer = setTimeout(() => {
      if (!authedDevice || !helloDone) {
        safeJsonSend(ws, {
          type: "error",
          code: "HELLO_TIMEOUT",
          message: "Device must send valid hello handshake within 8 seconds",
        });
        ws.close(4001, "Hello handshake timeout");
      }
    }, AUTH_TIMEOUT_MS);
    authTimer.unref?.();

    ws.on("pong", () => {
      ws.isAlive = true;
    });

    ws.on("message", async (rawData, isBinary) => {
      ws.isAlive = true;
      if (isBinary) {
        safeJsonSend(ws, {
          type: "error",
          code: "BINARY_UNSUPPORTED",
          message: "Send UTF-8 JSON frames per IMU protocol v1",
        });
        return;
      }

      const text = rawData.toString("utf8");
      const parsed = validatePiMessage(text);
      if (!parsed.ok) {
        safeJsonSend(ws, { type: "error", code: parsed.code, message: parsed.error });
        return;
      }

      const msg = parsed.message;
      const nowMs = Date.now();

      if (msg.type === "ping") {
        safeJsonSend(ws, { type: "pong", tsMs: msg.tsMs ?? null, serverTimeMs: nowMs });
        return;
      }

      if (msg.type === "hello") {
        if (!authedDevice) {
          if (!msg.token) {
            safeJsonSend(ws, {
              type: "error",
              code: "UNAUTHORIZED",
              message: "Provide Authorization: Bearer <token> header or hello.token",
            });
            ws.close(4003, "Unauthorized");
            return;
          }
          try {
            authedDevice = await authenticateDeviceToken(msg.token);
          } catch (err) {
            logger.error("[imu-acceptor] DB auth failed:", err.message);
            ws.close(1011, "Authentication service unavailable");
            return;
          }
          if (!authedDevice) {
            safeJsonSend(ws, {
              type: "error",
              code: "UNAUTHORIZED",
              message: "Invalid or inactive device token",
            });
            ws.close(4003, "Unauthorized");
            return;
          }
          bindState(authedDevice);
        }

        if (authedDevice.device_code !== msg.deviceId) {
          safeJsonSend(ws, {
            type: "error",
            code: "DEVICE_MISMATCH",
            message: `Token belongs to ${authedDevice.device_code}, not ${msg.deviceId}`,
          });
          ws.close(4003, "Device ID mismatch");
          return;
        }

        helloDone = true;
        clearTimeout(authTimer);
        state.sampleRateHz = msg.sampleRateHz ?? state.sampleRateHz;
        if (!state.recording && msg.sensors?.length) {
          state.sensors = msg.sensors;
        }
        safeJsonSend(ws, {
          type: "ack",
          status: "ok",
          deviceId: state.deviceCode,
          serverTimeMs: nowMs,
          activeRecordingId: state.recording ? state.recording.id : null,
        });
        broadcastEvent(state.deviceCode, {
          type: "device_status",
          device: serializeDevice(state, nowMs),
        });
        return;
      }

      if (msg.type === "imu_batch") {
        if (!authedDevice || !state) {
          safeJsonSend(ws, {
            type: "error",
            code: "UNAUTHORIZED",
            message: "Authenticate via Bearer token and send hello before imu_batch",
          });
          ws.close(4003, "Unauthorized");
          return;
        }
        if (msg.deviceId !== state.deviceCode) {
          safeJsonSend(ws, {
            type: "error",
            code: "DEVICE_MISMATCH",
            message: "Batch deviceId does not match authenticated device",
          });
          return;
        }
        if (!helloDone) {
          // Allow seamless data ingestion when pre-authenticated via Authorization header.
          helloDone = true;
          clearTimeout(authTimer);
        }

        let droppedDelta = 0;
        if (state.lastSeq !== null && msg.seq > state.lastSeq + 1) {
          droppedDelta = msg.seq - state.lastSeq - 1;
        }
        state.lastSeq = msg.seq;
        state.droppedFrames += droppedDelta;
        state.lastFrameAtMs = nowMs;

        let latestStored = null;
        for (const frame of msg.frames) {
          const stored = {
            tsMs: frame.tsMs,
            seq: msg.seq,
            receivedAtMs: nowMs,
            sensors: frame.sensors,
          };
          latestStored = stored;
          state.totalSessionFrames++;
          state.hzWindow.push(nowMs);
          state.ringBuffer.push(stored);
          if (state.ringBuffer.length > MAX_RING_BUFFER) {
            state.ringBuffer.shift();
          }
          if (state.recording) {
            state.recording.buffer.push(stored);
            state.recording.totalFrames++;
          }
        }

        if (state.recording) {
          state.recording.droppedFrames += droppedDelta;
          if (state.recording.buffer.length >= chunkMaxFrames) {
            void queueChunkFlush(state);
          }
        }

        void touchDeviceLastSeen(authedDevice.id, state, nowMs, false);
        if (latestStored) {
          broadcastTelemetry(state, latestStored, nowMs);
        }
      }
    });

    ws.on("close", () => {
      clearTimeout(authTimer);
      if (state && state.ws === ws) {
        state.connected = false;
        state.ws = null;
        if (state.recording && state.recording.buffer.length > 0) {
          void queueChunkFlush(state);
        }
        broadcastEvent(state.deviceCode, {
          type: "device_status",
          device: serializeDevice(state, Date.now()),
        });
      }
    });
  });

  streamWss.on("connection", (ws, _req, ticketPayload) => {
    const sub = {
      ws,
      deviceCode: ticketPayload.deviceCode || null,
      alive: true,
      lastSentByDevice: new Map(),
    };
    subscribers.add(sub);

    ws.on("pong", () => {
      sub.alive = true;
    });

    ws.on("close", () => {
      subscribers.delete(sub);
    });

    const nowMs = Date.now();
    const snapshot = [];
    for (const state of devices.values()) {
      if (sub.deviceCode && sub.deviceCode !== state.deviceCode) continue;
      snapshot.push({
        ...serializeDevice(state, nowMs),
        latestFrame: state.ringBuffer[state.ringBuffer.length - 1] ?? null,
      });
    }
    safeJsonSend(ws, {
      type: "snapshot",
      serverTimeMs: nowMs,
      devices: snapshot,
    });
  });

  httpServer.on("upgrade", async (req, socket, head) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

      if (url.pathname === "/ws/imu/ingest") {
        const headerToken = parseBearerToken(req.headers.authorization);
        let preAuthedDevice = null;
        if (headerToken) {
          preAuthedDevice = await authenticateDeviceToken(headerToken);
          if (!preAuthedDevice) {
            socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
            socket.destroy();
            return;
          }
        }
        ingestWss.handleUpgrade(req, socket, head, (ws) => {
          ingestWss.emit("connection", ws, req, preAuthedDevice);
        });
        return;
      }

      if (url.pathname === "/ws/imu/stream") {
        const ticket = url.searchParams.get("ticket");
        const verified = verifyStreamTicket(ticket || "", ticketSecret);
        if (!verified.ok) {
          socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        streamWss.handleUpgrade(req, socket, head, (ws) => {
          streamWss.emit("connection", ws, req, verified.payload);
        });
        return;
      }

      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
    } catch (err) {
      logger.error("[imu-acceptor] upgrade error:", err.message);
      socket.write("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n");
      socket.destroy();
    }
  });

  const heartbeatTimer = setInterval(() => {
    for (const ws of ingestWss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
    for (const sub of subscribers) {
      if (!sub.alive) {
        sub.ws.terminate();
        subscribers.delete(sub);
        continue;
      }
      sub.alive = false;
      sub.ws.ping();
    }
  }, heartbeatIntervalMs);
  heartbeatTimer.unref?.();

  async function close() {
    clearInterval(heartbeatTimer);
    for (const state of devices.values()) {
      if (state.recording) {
        try {
          await stopRecordingForDevice({
            deviceCode: state.deviceCode,
            recordingId: state.recording.id,
            finalStatus: "aborted",
          });
        } catch (err) {
          logger.error("[imu-acceptor] error flushing recording on shutdown:", err.message);
        }
      }
    }
    for (const ws of ingestWss.clients) ws.close(1001, "Server shutting down");
    for (const sub of subscribers) sub.ws.close(1001, "Server shutting down");
    ingestWss.close();
    streamWss.close();
    await new Promise((resolve) => httpServer.close(resolve));
  }

  return {
    httpServer,
    ingestWss,
    streamWss,
    devices,
    startRecordingForDevice,
    stopRecordingForDevice,
    close,
  };
}
