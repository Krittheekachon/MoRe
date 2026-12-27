import "server-only";

import type { ImuSensorSlot, LiveDeviceSummary } from "./protocol";
import { resolveInternalSecret } from "./ticket";

function internalBaseUrl() {
  const configured = process.env.IMU_ACCEPTOR_INTERNAL_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const port = process.env.IMU_WS_PORT || "3002";
  return `http://127.0.0.1:${port}`;
}

async function internalRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const secret = resolveInternalSecret(process.env);
  const res = await fetch(`${internalBaseUrl()}${path}`, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(3500),
    headers: {
      "Content-Type": "application/json",
      "X-IMU-Internal-Secret": secret,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `IMU acceptor error (${res.status})`;
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function fetchLiveDevices(): Promise<{
  reachable: boolean;
  devices: LiveDeviceSummary[];
}> {
  try {
    const data = await internalRequest<{ devices: LiveDeviceSummary[] }>("/internal/devices", {
      method: "GET",
    });
    return { reachable: true, devices: Array.isArray(data.devices) ? data.devices : [] };
  } catch {
    return { reachable: false, devices: [] };
  }
}

export async function notifyStartRecording(input: {
  recordingId: number;
  deviceCode: string;
  sensorMap: ImuSensorSlot[];
}) {
  return internalRequest<{ ok: boolean; recordingId: number; deviceCode: string; connected: boolean }>(
    "/internal/recordings/start",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function notifyStopRecording(input: {
  recordingId: number;
  deviceCode?: string;
  finalStatus?: "completed" | "aborted";
}) {
  return internalRequest<{
    ok: boolean;
    alreadyStopped?: boolean;
    recordingId?: number;
    frameCount?: number;
    droppedFrames?: number;
    status?: string;
  }>("/internal/recordings/stop", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function resolvePublicWsBase(request: Request): string {
  const configured = process.env.IMU_PUBLIC_WS_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  const authOrigin = process.env.AUTH_ORIGIN?.trim();
  if (authOrigin) {
    try {
      const originUrl = new URL(authOrigin);
      const wsProto = originUrl.protocol === "https:" ? "wss:" : "ws:";
      if (originUrl.protocol === "https:") {
        return `${wsProto}//${originUrl.host}`;
      }
      const wsPort = process.env.IMU_WS_PORT || "3002";
      return `${wsProto}//${originUrl.hostname}:${wsPort}`;
    } catch {
      // Fallback to request URL below.
    }
  }
  const reqUrl = new URL(request.url);
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const isHttps = forwardedProto === "https" || reqUrl.protocol === "https:";
  const hostHeader = request.headers.get("host") || reqUrl.host;
  if (isHttps) {
    return `wss://${hostHeader}`;
  }
  const hostname = hostHeader.split(":")[0] || reqUrl.hostname || "localhost";
  const wsPort = process.env.IMU_WS_PORT || "3002";
  return `ws://${hostname}:${wsPort}`;
}
