import { prisma } from "@/lib/prisma";
import { mutation } from "@/lib/account-http";
import { AccountError } from "@/lib/account-validation";
import { requireImuOperator } from "@/lib/imu/auth";
import { notifyStopRecording } from "@/lib/imu/acceptor-client";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return mutation(request, async () => {
    await requireImuOperator();
    const { id } = await context.params;
    const recordingId = Number(id);
    if (!Number.isInteger(recordingId) || recordingId <= 0) {
      throw new AccountError("รหัสรอบบันทึกไม่ถูกต้อง", 400);
    }

    const recording = await prisma.imuRecording.findUnique({
      where: { id: recordingId },
      include: { device: { select: { device_code: true } } },
    });
    if (!recording) {
      throw new AccountError("ไม่พบรอบบันทึก IMU นี้", 404);
    }
    if (recording.status !== "recording") {
      return {
        recording: {
          id: recording.id,
          status: recording.status,
          frameCount: recording.frame_count,
          droppedFrames: recording.dropped_frames,
          endedAt: recording.ended_at?.toISOString() ?? null,
        },
      };
    }

    try {
      await notifyStopRecording({
        recordingId: recording.id,
        deviceCode: recording.device.device_code,
        finalStatus: "completed",
      });
    } catch {
      // If acceptor was restarted/offline, still finalize the DB row cleanly.
    }

    const updated = await prisma.imuRecording.findUnique({
      where: { id: recording.id },
      include: { _count: { select: { chunks: true } } },
    });
    if (updated && updated.status === "recording") {
      const finalized = await prisma.imuRecording.update({
        where: { id: recording.id },
        data: { status: "completed", ended_at: new Date() },
      });
      return {
        recording: {
          id: finalized.id,
          status: finalized.status,
          frameCount: finalized.frame_count,
          droppedFrames: finalized.dropped_frames,
          endedAt: finalized.ended_at?.toISOString() ?? null,
        },
      };
    }

    return {
      recording: {
        id: updated!.id,
        status: updated!.status,
        frameCount: updated!.frame_count,
        droppedFrames: updated!.dropped_frames,
        endedAt: updated!.ended_at?.toISOString() ?? null,
        chunkCount: updated!._count.chunks,
      },
    };
  });
}
