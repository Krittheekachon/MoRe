import { prisma } from "@/lib/prisma";
import { json, mutation } from "@/lib/account-http";
import { AccountError, onlyFields } from "@/lib/account-validation";
import { requireImuOperator } from "@/lib/imu/auth";
import { notifyStartRecording } from "@/lib/imu/acceptor-client";
import { defaultSensorMap, isValidDeviceCode, validateSensorMap } from "@/lib/imu/protocol";

export async function GET() {
  try {
    await requireImuOperator();
    const rows = await prisma.imuRecording.findMany({
      orderBy: { id: "desc" },
      take: 30,
      include: {
        device: { select: { device_code: true, label: true } },
        _count: { select: { chunks: true } },
      },
    });

    return json({
      recordings: rows.map((row) => ({
        id: row.id,
        deviceId: row.device_id,
        deviceCode: row.device.device_code,
        deviceLabel: row.device.label,
        status: row.status,
        sampleRateHz: row.sample_rate_hz,
        sensorMap: row.sensor_map_json,
        notes: row.notes,
        startedAt: row.started_at.toISOString(),
        endedAt: row.ended_at ? row.ended_at.toISOString() : null,
        frameCount: row.frame_count,
        droppedFrames: row.dropped_frames,
        chunkCount: row._count.chunks,
      })),
    });
  } catch (error) {
    if (error instanceof AccountError) return json({ error: error.message }, error.status);
    return json({ error: "ระบบไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง" }, 503);
  }
}

export async function POST(request: Request) {
  return mutation(request, async (input) => {
    const operator = await requireImuOperator();
    onlyFields(input, ["deviceCode", "sensorMap", "sampleRateHz", "notes"]);
    const deviceCode = typeof input.deviceCode === "string" ? input.deviceCode.trim() : "";
    if (!isValidDeviceCode(deviceCode)) {
      throw new AccountError("กรุณาเลือกอุปกรณ์ IMU ที่ถูกต้อง", 400);
    }

    const device = await prisma.imuDevice.findUnique({
      where: { device_code: deviceCode },
      select: { id: true, device_code: true, is_active: true },
    });
    if (!device || !device.is_active) {
      throw new AccountError("ไม่พบอุปกรณ์ IMU หรืออุปกรณ์ถูกปิดใช้งาน", 404);
    }

    const active = await prisma.imuRecording.findFirst({
      where: { device_id: device.id, status: "recording" },
      select: { id: true },
    });
    if (active) {
      throw new AccountError(`อุปกรณ์นี้กำลังบันทึกอยู่ในรอบ #${active.id} กรุณาหยุดรอบเดิมก่อน`, 409);
    }

    let sensorMap = defaultSensorMap();
    if (input.sensorMap !== undefined) {
      const checked = validateSensorMap(input.sensorMap);
      if (!checked.ok) {
        throw new AccountError(checked.error, 400);
      }
      sensorMap = checked.sensors;
    }

    let sampleRateHz: number | null = null;
    if (input.sampleRateHz !== undefined && input.sampleRateHz !== null) {
      if (
        typeof input.sampleRateHz !== "number" ||
        !Number.isInteger(input.sampleRateHz) ||
        input.sampleRateHz < 1 ||
        input.sampleRateHz > 500
      ) {
        throw new AccountError("ค่าความถี่ (Hz) ต้องเป็นจำนวนเต็มระหว่าง 1-500", 400);
      }
      sampleRateHz = input.sampleRateHz;
    }

    const notes =
      typeof input.notes === "string" && input.notes.trim().length > 0
        ? input.notes.trim().slice(0, 500)
        : null;

    const recording = await prisma.imuRecording.create({
      data: {
        device_id: device.id,
        started_by_user_id: operator.userId,
        status: "recording",
        sample_rate_hz: sampleRateHz,
        sensor_map_json: sensorMap,
        notes,
      },
    });

    try {
      const ack = await notifyStartRecording({
        recordingId: recording.id,
        deviceCode: device.device_code,
        sensorMap,
      });
      return {
        recording: {
          id: recording.id,
          deviceCode: device.device_code,
          status: recording.status,
          startedAt: recording.started_at.toISOString(),
          sensorMap,
          connected: ack.connected,
        },
      };
    } catch (err) {
      await prisma.imuRecording.update({
        where: { id: recording.id },
        data: { status: "aborted", ended_at: new Date() },
      });
      const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 503;
      const message =
        status === 409
          ? "อุปกรณ์นี้มีรอบบันทึกที่ทำงานอยู่บนเซิร์ฟเวอร์ WebSocket แล้ว"
          : "ไม่สามารถติดต่อตัวรับ IMU WebSocket ได้ กรุณาตรวจสอบว่าบริการ imu-acceptor เปิดอยู่";
      throw new AccountError(message, status);
    }
  });
}
