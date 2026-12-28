import { prisma } from "@/lib/prisma";
import { json } from "@/lib/account-http";
import { AccountError } from "@/lib/account-validation";
import { requireImuOperator } from "@/lib/imu/auth";
import type { ImuSensorSlot, StoredImuFrame } from "@/lib/imu/protocol";

function csvCell(value: unknown): string {
  const s = String(value ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireImuOperator();
    const { id } = await context.params;
    const recordingId = Number(id);
    if (!Number.isInteger(recordingId) || recordingId <= 0) {
      throw new AccountError("รหัสรอบบันทึกไม่ถูกต้อง", 400);
    }

    const url = new URL(request.url);
    const format = url.searchParams.get("format") === "csv" ? "csv" : "json";

    const recording = await prisma.imuRecording.findUnique({
      where: { id: recordingId },
      include: {
        device: { select: { device_code: true, label: true } },
        chunks: { orderBy: { chunk_index: "asc" } },
      },
    });
    if (!recording) {
      throw new AccountError("ไม่พบรอบบันทึก IMU นี้", 404);
    }

    const sensorMap = Array.isArray(recording.sensor_map_json)
      ? (recording.sensor_map_json as ImuSensorSlot[])
      : [];
    const placementById = new Map(sensorMap.map((s) => [s.id, s.placement]));
    const filenameBase = `imu-rec-${recording.id}-${recording.device.device_code}`;

    if (format === "csv") {
      const lines = [
        "chunk_index,seq,ts_ms,received_at_ms,sensor_id,placement,ax,ay,az,gx,gy,gz",
      ];
      for (const chunk of recording.chunks) {
        const frames = Array.isArray(chunk.frames_json)
          ? (chunk.frames_json as StoredImuFrame[])
          : [];
        for (const frame of frames) {
          for (const [sensorId, reading] of Object.entries(frame.sensors || {})) {
            lines.push(
              [
                chunk.chunk_index,
                frame.seq,
                frame.tsMs,
                frame.receivedAtMs,
                sensorId,
                placementById.get(sensorId) ?? "unassigned",
                reading.ax,
                reading.ay,
                reading.az,
                reading.gx,
                reading.gy,
                reading.gz,
              ]
                .map(csvCell)
                .join(","),
            );
          }
        }
      }
      return new Response(lines.join("\n") + "\n", {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filenameBase}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const payload = {
      recording: {
        id: recording.id,
        deviceCode: recording.device.device_code,
        deviceLabel: recording.device.label,
        status: recording.status,
        sampleRateHz: recording.sample_rate_hz,
        sensorMap,
        notes: recording.notes,
        startedAt: recording.started_at.toISOString(),
        endedAt: recording.ended_at ? recording.ended_at.toISOString() : null,
        frameCount: recording.frame_count,
        droppedFrames: recording.dropped_frames,
      },
      chunks: recording.chunks.map((c) => ({
        chunkIndex: c.chunk_index,
        startedTsMs: Number(c.started_ts_ms),
        endedTsMs: Number(c.ended_ts_ms),
        frameCount: c.frame_count,
        receivedAt: c.received_at.toISOString(),
        frames: c.frames_json,
      })),
    };

    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filenameBase}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof AccountError) return json({ error: error.message }, error.status);
    return json({ error: "ระบบไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง" }, 503);
  }
}
