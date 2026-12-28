import "dotenv/config";
import { WebSocket } from "ws";
import { IMU_DEFAULT_SENSOR_IDS } from "../src/lib/imu/protocol-core.mjs";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key.startsWith("--") && i + 1 < argv.length) {
      args[key.slice(2)] = argv[++i];
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const url = args.url || process.env.IMU_MOCK_URL || `ws://127.0.0.1:${process.env.IMU_WS_PORT || 3002}/ws/imu/ingest`;
const deviceId = args.device || process.env.IMU_DEVICE_ID || "pi-imu-01";
const token = args.token || process.env.IMU_DEVICE_TOKEN || "";
const sampleRateHz = Math.max(1, Math.min(200, Number(args.hz || 50)));
const batchSize = Math.max(1, Math.min(50, Number(args.batch || 5)));

if (!token) {
  console.error("Missing device token. Pass --token <IMU_DEVICE_TOKEN> or set IMU_DEVICE_TOKEN in environment.");
  console.error("Example:");
  console.error("  node scripts/mock-imu-pi.mjs --url ws://127.0.0.1:3002/ws/imu/ingest --device pi-imu-01 --token imu_...");
  process.exit(2);
}

const startBootMs = Date.now();
let seq = 0;
let reconnectAttempt = 0;
let stopped = false;

function buildSyntheticFrame(tsMs) {
  const t = tsMs / 1000;
  const sensors = {};
  for (let i = 0; i < IMU_DEFAULT_SENSOR_IDS.length; i++) {
    const id = IMU_DEFAULT_SENSOR_IDS[i];
    const phase = i * 0.55;
    // Simulate gentle leg/trunk motion with gravity (~9.81 m/s^2) on ay and realistic gyro oscillation.
    const angleRad = 0.65 * Math.sin(2 * Math.PI * 0.45 * t + phase);
    const omega = 0.65 * 2 * Math.PI * 0.45 * Math.cos(2 * Math.PI * 0.45 * t + phase);
    const jitter = () => (Math.random() - 0.5) * 0.04;
    sensors[id] = {
      ax: Number((9.81 * Math.sin(angleRad) + jitter()).toFixed(4)),
      ay: Number((9.81 * Math.cos(angleRad) + jitter()).toFixed(4)),
      az: Number((0.15 * Math.sin(t + phase) + jitter()).toFixed(4)),
      gx: Number((omega * 10 + jitter()).toFixed(4)),
      gy: Number((omega * 45 + jitter()).toFixed(4)),
      gz: Number((omega * 5 + jitter()).toFixed(4)),
    };
  }
  return { tsMs, sensors };
}

function connect() {
  if (stopped) return;
  console.log(`[mock-pi] connecting to ${url} as ${deviceId} (${sampleRateHz} Hz, batch=${batchSize})...`);
  const ws = new WebSocket(url, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  let sendTimer = null;

  ws.on("open", () => {
    reconnectAttempt = 0;
    console.log(`[mock-pi] connected; sending hello handshake...`);
    ws.send(
      JSON.stringify({
        type: "hello",
        protocolVersion: 1,
        deviceId,
        sampleRateHz,
        sensors: IMU_DEFAULT_SENSOR_IDS.map((id) => ({ id, placement: "unassigned" })),
      }),
    );

    const frameIntervalMs = 1000 / sampleRateHz;
    const batchIntervalMs = Math.max(10, Math.round(frameIntervalMs * batchSize));
    sendTimer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const nowOffset = Date.now() - startBootMs;
      const frames = [];
      for (let i = 0; i < batchSize; i++) {
        const tsMs = Math.max(0, Math.round(nowOffset - (batchSize - 1 - i) * frameIntervalMs));
        frames.push(buildSyntheticFrame(tsMs));
      }
      ws.send(
        JSON.stringify({
          type: "imu_batch",
          deviceId,
          seq: ++seq,
          frames,
        }),
      );
    }, batchIntervalMs);
  });

  ws.on("message", (data) => {
    try {
      const msg = JSON.parse(data.toString("utf8"));
      console.log(`[mock-pi] <- server:`, JSON.stringify(msg));
    } catch {
      console.log(`[mock-pi] <- raw:`, data.toString("utf8"));
    }
  });

  ws.on("error", (err) => {
    console.error(`[mock-pi] ws error: ${err.message}`);
  });

  ws.on("close", (code, reason) => {
    if (sendTimer) clearInterval(sendTimer);
    if (stopped) return;
    const delayMs = Math.min(10_000, 1_000 * 2 ** Math.min(reconnectAttempt++, 4));
    console.log(`[mock-pi] disconnected (code=${code}, reason=${reason.toString() || "none"}); retrying in ${delayMs}ms...`);
    setTimeout(connect, delayMs);
  });
}

process.on("SIGINT", () => {
  stopped = true;
  console.log("\n[mock-pi] stopped.");
  process.exit(0);
});

connect();
