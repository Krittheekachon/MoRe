import "dotenv/config";
import pg from "pg";
import { createImuAcceptorServer } from "./server.mjs";

const host = process.env.IMU_WS_HOST || "127.0.0.1";
const port = Number(process.env.IMU_WS_PORT || 3002);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid IMU_WS_PORT: ${process.env.IMU_WS_PORT}`);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required for the IMU WebSocket Acceptor.");
}

const pool = new pg.Pool({ connectionString, max: 10 });
const acceptor = createImuAcceptorServer({ pool });

acceptor.httpServer.listen(port, host, () => {
  console.log(`[imu-acceptor] listening on http://${host}:${port} (WS: /ws/imu/ingest, /ws/imu/stream)`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[imu-acceptor] received ${signal}, flushing active recordings and closing...`);
  try {
    await acceptor.close();
    await pool.end();
  } finally {
    process.exit(0);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
