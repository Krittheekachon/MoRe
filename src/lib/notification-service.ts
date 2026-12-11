import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { demoManifest } from "./demo-policy";
import type { Staff } from "./doctor-service";
import type { NotificationInbox } from "./notification-types";

export async function notifyPatientFirstLogin(patientId: number) {
  // The unique key also prevents duplicates from concurrent successful logins.
  await prisma.notification.createMany({
    data: [{ patient_id: patientId, event_type: "patient_first_login" }], skipDuplicates: true,
  });
}

async function notificationScope(staff: Staff): Promise<Prisma.NotificationWhereInput> {
  const synthetic = ((await demoManifest())?.patients ?? []).map(p => ({ patient_id: p.id, hn: p.hn, national_id_lookup: p.lookup }));
  const scope: Prisma.PatientProfileWhereInput = staff.demo
    ? { OR: synthetic.length ? synthetic : [{ patient_id: -1 }] } : { NOT: synthetic };
  return { event_type: "patient_first_login", patient: { AND: [scope, { user: { role: "patient", is_active: true } }] } };
}

export async function readNotificationInbox(staff: Staff): Promise<NotificationInbox> {
  const scope = await notificationScope(staff);
  const [rows, unread] = await prisma.$transaction([
    prisma.notification.findMany({ where: scope, orderBy: { id: "desc" }, take: 50,
      select: { id: true, patient_id: true, created_at: true, patient: { select: { full_name: true, hn: true } },
        reads: { where: { user_id: staff.id }, select: { user_id: true } } } }),
    prisma.notification.count({ where: { AND: [scope, { reads: { none: { user_id: staff.id } } }] } }),
  ], { isolationLevel: "RepeatableRead" });
  return { unread, throughId: rows[0]?.id ?? 0, items: rows.map(row => ({
    id: row.id, patientId: row.patient_id, title: "คนไข้ใหม่เข้าสู่ระบบ",
    body: `${row.patient.full_name}${row.patient.hn ? ` · HN ${row.patient.hn}` : ""} กรุณาตรวจสอบแผนกายภาพบำบัด`,
    createdAt: row.created_at.toISOString(), href: `/doctor/patients/${row.patient_id}/plan`, unread: row.reads.length === 0,
  })) };
}

export async function markNotificationsRead(staff: Staff, selection: { id: number } | { throughId: number }) {
  const scope = await notificationScope(staff);
  const ids = await prisma.notification.findMany({
    where: { AND: [scope, { id: "id" in selection ? selection.id : { lte: selection.throughId } }, { reads: { none: { user_id: staff.id } } }] },
    select: { id: true },
  });
  if (ids.length) await prisma.notificationRead.createMany({ data: ids.map(n => ({ notification_id: n.id, user_id: staff.id })), skipDuplicates: true });
  return { ok: true };
}
