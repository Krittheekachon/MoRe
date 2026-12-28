import { mutation } from "@/lib/account-http";
import { AccountError, onlyFields } from "@/lib/account-validation";
import { requireImuOperator } from "@/lib/imu/auth";
import { resolvePublicWsBase } from "@/lib/imu/acceptor-client";
import { isValidDeviceCode } from "@/lib/imu/protocol";
import { resolveTicketSecret, signStreamTicket } from "@/lib/imu/ticket";

const TICKET_TTL_MS = 60_000;

export async function POST(request: Request) {
  return mutation(request, async (input) => {
    const operator = await requireImuOperator();
    onlyFields(input, ["deviceCode"]);
    let deviceCode: string | null = null;
    if (input.deviceCode !== undefined && input.deviceCode !== null && input.deviceCode !== "") {
      if (!isValidDeviceCode(input.deviceCode)) {
        throw new AccountError("รหัสอุปกรณ์ไม่ถูกต้อง", 400);
      }
      deviceCode = input.deviceCode;
    }

    const secret = resolveTicketSecret(process.env);
    const nowMs = Date.now();
    const ticket = signStreamTicket(
      { sub: operator.userId, role: operator.role, deviceCode },
      secret,
      TICKET_TTL_MS,
      nowMs,
    );
    const wsBase = resolvePublicWsBase(request);
    return {
      wsUrl: `${wsBase}/ws/imu/stream?ticket=${encodeURIComponent(ticket)}`,
      expiresAtMs: nowMs + TICKET_TTL_MS,
    };
  });
}
