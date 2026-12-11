import { json, mutation } from "@/lib/account-http";
import { AccountError, onlyFields } from "@/lib/account-validation";
import { staffIdentity } from "@/lib/doctor-service";
import { markNotificationsRead, readNotificationInbox } from "@/lib/notification-service";

export async function GET() {
  try { return json(await readNotificationInbox(await staffIdentity())); }
  catch (error) { return json({ error: error instanceof AccountError ? error.message : "โหลดการแจ้งเตือนไม่สำเร็จ" }, error instanceof AccountError ? error.status : 503); }
}

export async function POST(request: Request) {
  return mutation(request, async data => {
    const staff = await staffIdentity();
    onlyFields(data, ["id", "throughId"]);
    if ((data.id === undefined) === (data.throughId === undefined)) throw new AccountError("ข้อมูลการแจ้งเตือนไม่ถูกต้อง");
    const value = data.id ?? data.throughId;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new AccountError("ข้อมูลการแจ้งเตือนไม่ถูกต้อง");
    return markNotificationsRead(staff, data.id !== undefined ? { id: value } : { throughId: value });
  });
}
