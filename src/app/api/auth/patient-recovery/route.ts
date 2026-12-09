import { prisma } from "@/lib/prisma";
import { mutation } from "@/lib/account-http";
import { AccountError, nationalId, onlyFields, password } from "@/lib/account-validation";
import { constantEqual, hashPassword, nationalIdLookup } from "@/lib/account-security";
import { accountSession } from "@/lib/account-session";
import { limitAttempts } from "@/lib/account-rate-limit";

export async function POST(request: Request) {
  return mutation(request, async data => {
    if (process.env.NODE_ENV !== "development") throw new AccountError("การกู้รหัสแบบนี้เปิดเฉพาะ development", 403);
    onlyFields(data, ["nationalId", "initialPassword", "newPassword", "confirmPassword"]);
    limitAttempts("patient-recovery-global", 30);
    const id = nationalId(data), lookup = nationalIdLookup(id);
    limitAttempts(`patient-recovery:${lookup}`, 5);
    const initial = password(data, "initialPassword", 4);
    const next = password(data, "newPassword");
    if (next !== password(data, "confirmPassword")) throw new AccountError("กรุณายืนยันรหัสผ่านใหม่ให้ตรงกัน");
    const profile = await prisma.patientProfile.findUnique({ where: { national_id_lookup: lookup }, select: { patient_id: true, user: { select: { password_hash: true, is_active: true, role: true } } } });
    if (!constantEqual(initial, id.slice(-4)) || !profile?.user.is_active || profile.user.role !== "patient") throw new AccountError("ข้อมูลกู้รหัสไม่ถูกต้อง", 400);
    const hash = await hashPassword(next);
    const updated = await prisma.user.updateMany({ where: { id: profile.patient_id, role: "patient", is_active: true, password_hash: profile.user.password_hash }, data: { password_hash: hash, password_change_required: false, updated_at: new Date() } });
    if (updated.count !== 1) throw new AccountError("กรุณาลองใหม่", 409);
    (await accountSession()).destroy();
    return { ok: true };
  });
}
