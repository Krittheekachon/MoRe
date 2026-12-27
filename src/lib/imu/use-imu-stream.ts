"use client";

import { useEffect, useRef, useState } from "react";
import type { LiveDeviceSummary, StoredImuFrame } from "./protocol";

export type StreamConnectionState = "connecting" | "connected" | "disconnected" | "error";

export type LiveDeviceTelemetry = LiveDeviceSummary & {
  latestFrame: StoredImuFrame | null;
};

type SnapshotMessage = {
  type: "snapshot";
  serverTimeMs: number;
  devices: LiveDeviceTelemetry[];
};

type DeviceStatusMessage = {
  type: "device_status";
  device: LiveDeviceSummary;
};

type TelemetryMessage = {
  type: "telemetry";
  deviceCode: string;
  serverTimeMs: number;
  measuredHz: number;
  activeRecordingId: number | null;
  activeRecordingFrames: number;
  droppedFrames: number;
  frame: StoredImuFrame;
};

type RecordingStatusMessage = {
  type: "recording_status";
  deviceCode: string;
  recordingId: number;
  status: string;
  frameCount: number;
  droppedFrames: number;
};

type StreamMessage =
  | SnapshotMessage
  | DeviceStatusMessage
  | TelemetryMessage
  | RecordingStatusMessage;

export function useImuStream(options: {
  enabled: boolean;
  onRecordingChange?: () => void;
}) {
  const { enabled, onRecordingChange } = options;
  const [connectionState, setConnectionState] = useState<StreamConnectionState>(
    enabled ? "connecting" : "disconnected",
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveByDevice, setLiveByDevice] = useState<Record<string, LiveDeviceTelemetry>>({});

  const storeRef = useRef<Map<string, LiveDeviceTelemetry>>(new Map());
  const dirtyRef = useRef(false);
  const onRecordingChangeRef = useRef(onRecordingChange);
  useEffect(() => {
    onRecordingChangeRef.current = onRecordingChange;
  }, [onRecordingChange]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    // Throttle React state updates to ~12 Hz while preserving latest frame in storeRef.
    const uiFlushTimer = setInterval(() => {
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      const next: Record<string, LiveDeviceTelemetry> = {};
      for (const [key, value] of storeRef.current.entries()) {
        next[key] = value;
      }
      setLiveByDevice(next);
    }, 80);

    const scheduleReconnect = (reason: string) => {
      if (cancelled) return;
      setConnectionState("disconnected");
      setErrorMessage(reason);
      const delayMs = Math.min(10_000, 1_000 * 2 ** Math.min(attempt, 4));
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        void connect();
      }, delayMs);
    };

    async function connect() {
      if (cancelled) return;
      setConnectionState("connecting");
      try {
        const res = await fetch("/api/imu/ticket", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const data = (await res.json().catch(() => ({}))) as { wsUrl?: string; error?: string };
        if (!res.ok || !data.wsUrl) {
          scheduleReconnect(data.error || "ไม่สามารถขอตั๋วเชื่อมต่อ WebSocket ได้");
          return;
        }
        if (cancelled) return;

        const socket = new WebSocket(data.wsUrl);
        ws = socket;

        socket.onopen = () => {
          if (cancelled) return;
          attempt = 0;
          setConnectionState("connected");
          setErrorMessage(null);
        };

        socket.onmessage = (event) => {
          if (cancelled || typeof event.data !== "string") return;
          let parsed: StreamMessage;
          try {
            parsed = JSON.parse(event.data) as StreamMessage;
          } catch {
            return;
          }
          if (parsed.type === "snapshot") {
            storeRef.current.clear();
            for (const item of parsed.devices) {
              storeRef.current.set(item.deviceCode, item);
            }
            dirtyRef.current = true;
            return;
          }
          if (parsed.type === "device_status") {
            const prev = storeRef.current.get(parsed.device.deviceCode);
            storeRef.current.set(parsed.device.deviceCode, {
              ...parsed.device,
              latestFrame: prev?.latestFrame ?? null,
            });
            dirtyRef.current = true;
            return;
          }
          if (parsed.type === "recording_status") {
            const prev = storeRef.current.get(parsed.deviceCode);
            if (prev) {
              storeRef.current.set(parsed.deviceCode, {
                ...prev,
                activeRecordingId: parsed.status === "recording" ? parsed.recordingId : null,
                activeRecordingFrames: parsed.status === "recording" ? parsed.frameCount : 0,
                droppedFrames: parsed.droppedFrames,
              });
              dirtyRef.current = true;
            }
            onRecordingChangeRef.current?.();
            return;
          }
          if (parsed.type === "telemetry") {
            const prev = storeRef.current.get(parsed.deviceCode);
            storeRef.current.set(parsed.deviceCode, {
              deviceCode: parsed.deviceCode,
              connected: true,
              connectedAtMs: prev?.connectedAtMs ?? parsed.serverTimeMs,
              lastFrameAtMs: parsed.serverTimeMs,
              sampleRateHz: prev?.sampleRateHz ?? null,
              measuredHz: parsed.measuredHz,
              sensors: prev?.sensors ?? [],
              activeRecordingId: parsed.activeRecordingId,
              activeRecordingFrames: parsed.activeRecordingFrames,
              droppedFrames: parsed.droppedFrames,
              lastSeq: parsed.frame.seq,
              latestFrame: parsed.frame,
            });
            dirtyRef.current = true;
          }
        };

        socket.onerror = () => {
          if (cancelled) return;
          setConnectionState("error");
        };

        socket.onclose = () => {
          if (cancelled) return;
          scheduleReconnect("การเชื่อมต่อ WebSocket ขาดหาย กำลังเชื่อมต่อใหม่...");
        };
      } catch {
        scheduleReconnect("ไม่สามารถเชื่อมต่อ IMU WebSocket Acceptor ได้");
      }
    }

    void connect();

    return () => {
      cancelled = true;
      clearInterval(uiFlushTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close(1000, "Component unmounted");
      }
    };
  }, [enabled]);

  return {
    connectionState: enabled ? connectionState : "disconnected",
    errorMessage: enabled ? errorMessage : null,
    liveByDevice,
  };
}
