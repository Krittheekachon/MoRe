import { prisma } from "@/lib/prisma";
import { mutation } from "@/lib/account-http";
import { AccountError } from "@/lib/account-validation";
import { requireImuOperator } from "@/lib/imu/auth";
import { generateDeviceToken, sha256Hex } from "@/lib/imu/ticket";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return mutation(request, async () => {
    await requireImuOperator();
    const { id } = await context.params;
    const deviceId = Number(id);
    if (!Number.isInteger(deviceId) || deviceId <= 0) {
      throw new AccountError("รหัสอุปกรณ์ไม่ถูกต้อง", 400);
    }

    const existing = await prisma.imuDevice.findUnique({
      where: { id: deviceId },
      select: { id: true, device_code: true },
    });
    if (!existing) {
      throw new AccountError("ไม่พบอุปกรณ์ IMU นี้", 404);
    }

    const token = generateDeviceToken();
    await prisma.imuDevice.update({
      where: { id: deviceId },
      data: {
        token_hash: sha256Hex(token),
        updated_at: new Date(),
      },
    });

    return {
      deviceId: existing.id,
      deviceCode: existing.device_code,
      token,
    };
  });
}
