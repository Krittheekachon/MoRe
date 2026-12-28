import { prisma } from "@/lib/prisma";
import { json, mutation } from "@/lib/account-http";
import { AccountError, onlyFields } from "@/lib/account-validation";
import { requireImuOperator } from "@/lib/imu/auth";
import { fetchLiveDevices, resolvePublicWsBase } from "@/lib/imu/acceptor-client";
import { defaultSensorMap, isValidDeviceCode } from "@/lib/imu/protocol";
import { generateDeviceToken, sha256Hex } from "@/lib/imu/ticket";

export async function GET(request: Request) {
  try {
    await requireImuOperator();
    const [dbDevices, live] = await Promise.all([
      prisma.imuDevice.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          device_code: true,
          label: true,
          is_active: true,
          last_seen_at: true,
          created_at: true,
        },
      }),
      fetchLiveDevices(),
    ]);

    const liveMap = new Map(live.devices.map((item) => [item.deviceCode, item]));
    const wsBase = resolvePublicWsBase(request);
    const devices = dbDevices.map((d) => {
      const runtime = liveMap.get(d.device_code);
      return {
        id: d.id,
        deviceCode: d.device_code,
        label: d.label,
        isActive: d.is_active,
        lastSeenAt: d.last_seen_at ? d.last_seen_at.toISOString() : null,
        createdAt: d.created_at.toISOString(),
        connected: runtime?.connected ?? false,
        connectedAtMs: runtime?.connectedAtMs ?? null,
        lastFrameAtMs: runtime?.lastFrameAtMs ?? null,
        sampleRateHz: runtime?.sampleRateHz ?? null,
        measuredHz: runtime?.measuredHz ?? 0,
        sensors: runtime?.sensors ?? defaultSensorMap(),
        activeRecordingId: runtime?.activeRecordingId ?? null,
        activeRecordingFrames: runtime?.activeRecordingFrames ?? 0,
        droppedFrames: runtime?.droppedFrames ?? 0,
      };
    });

    return json({
      acceptorReachable: live.reachable,
      ingestUrl: `${wsBase}/ws/imu/ingest`,
      devices,
    });
  } catch (error) {
    if (error instanceof AccountError) return json({ error: error.message }, error.status);
    return json({ error: "ระบบไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง" }, 503);
  }
}

export async function POST(request: Request) {
  return mutation(request, async (input) => {
    await requireImuOperator();
    onlyFields(input, ["deviceCode", "label"]);
    const deviceCode = typeof input.deviceCode === "string" ? input.deviceCode.trim() : "";
    const label = typeof input.label === "string" ? input.label.trim() : "";
    if (!isValidDeviceCode(deviceCode)) {
      throw new AccountError("รหัสอุปกรณ์ต้องมี 2-60 ตัวอักษร (a-z, 0-9, ., _, -) เช่น pi-imu-01", 400);
    }
    if (label.length < 1 || label.length > 120) {
      throw new AccountError("กรุณาระบุชื่อเรียกอุปกรณ์ (1-120 ตัวอักษร)", 400);
    }

    const existing = await prisma.imuDevice.findUnique({
      where: { device_code: deviceCode },
      select: { id: true },
    });
    if (existing) {
      throw new AccountError(`รหัสอุปกรณ์ ${deviceCode} มีอยู่ในระบบแล้ว`, 409);
    }

    const token = generateDeviceToken();
    const tokenHash = sha256Hex(token);
    const created = await prisma.imuDevice.create({
      data: {
        device_code: deviceCode,
        label,
        token_hash: tokenHash,
        is_active: true,
      },
      select: {
        id: true,
        device_code: true,
        label: true,
        is_active: true,
        created_at: true,
      },
    });

    return {
      device: {
        id: created.id,
        deviceCode: created.device_code,
        label: created.label,
        isActive: created.is_active,
        createdAt: created.created_at.toISOString(),
      },
      // Shown once so the operator can configure the Raspberry Pi client.
      token,
      ingestUrl: `${resolvePublicWsBase(request)}/ws/imu/ingest`,
    };
  });
}
