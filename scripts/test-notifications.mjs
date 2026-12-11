import assert from "node:assert/strict";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createJiti } from "jiti";
import { request, chromium } from "@playwright/test";
import dotenv from "dotenv";
dotenv.config({ quiet: true });
const origin = process.env.MORE_TEST_ORIGIN || "https://localhost:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
assert.ok(["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL).hostname));
const j = createJiti(import.meta.url, { alias: { "@": path.resolve("src"), "server-only": path.resolve("node_modules/next/dist/compiled/server-only/empty.js") } });
const { prisma } = await j.import(path.resolve("src/lib/prisma.ts"));
const security = await j.import(path.resolve("src/lib/account-security.ts"));
const service = await j.import(path.resolve("src/lib/notification-service.ts"));
const tag = randomUUID().slice(0, 8), password = randomUUID();
const users = [], patients = [], contexts = [];
let checks = 0, browser;
const check = (ok, label) => { assert.ok(ok, label); checks++; };
const newContext = async () => { const c = await request.newContext({ baseURL: origin, ignoreHTTPSErrors: true, extraHTTPHeaders: { Origin: origin } }); contexts.push(c); return c; };
async function inbox(c) { const r = await c.get("/api/doctor/notifications"); check(r.ok(), "inbox available"); return r.json(); }
try {
  const now = new Date(), hash = await security.hashPassword(password);
  for (const role of ["doctor", "therapist", "admin"]) {
    const user = await prisma.user.create({ data: { role, login_name: `notify-${tag}-${role}`, display_name: `Notification fixture ${role}`, password_hash: hash, created_at: now, updated_at: now } });
    users.push(user.id);
    const c = await newContext();
    check((await c.post("/api/auth/doctor/login", { data: { loginName: user.login_name, password } })).ok(), "staff login");
  }
  for (let i = 0; i < 2; i++) {
    const nationalId = `0${String(BigInt(`0x${randomUUID().replaceAll("-", "").slice(0, 12)}`) % 1000000000000n).padStart(12, "0")}`;
    const user = await prisma.user.create({ data: { role: "patient", display_name: `Notification fixture ${tag} ${i}`, password_hash: hash, created_at: now, updated_at: now,
      patientProfile: { create: { full_name: `Notification fixture ${tag} ${i}`, national_id_lookup: security.nationalIdLookup(nationalId), national_id_encrypted: security.encryptNationalId(nationalId), updated_at: now } } } });
    users.push(user.id); patients.push({ id: user.id, nationalId });
  }
  const [doctor, therapist, admin] = contexts;
  const anonymous = await newContext(), patient = await newContext();
  check((await anonymous.get("/api/doctor/notifications")).status() === 401, "anonymous denied");
  check(await prisma.notification.count({ where: { patient_id: { in: patients.map(p => p.id) } } }) === 0, "no notification before login");
  check((await patient.post("/api/auth/login", { data: { nationalId: patients[0].nationalId, password: "wrong-password" } })).status() === 401, "failed login denied");
  check(await prisma.notification.count({ where: { patient_id: patients[0].id } }) === 0, "failed login creates no notification");
  check((await patient.post("/api/auth/login", { data: { nationalId: patients[0].nationalId, password } })).ok(), "first patient login succeeds");
  check((await patient.get("/api/doctor/notifications")).status() === 403, "patient denied inbox");
  check((await patient.post("/api/doctor/notifications", { data: { throughId: 1 } })).status() === 403, "patient denied read mutation");
  const first = (await inbox(doctor)).items.find(n => n.patientId === patients[0].id);
  check(first?.unread && first.href === `/doctor/patients/${patients[0].id}/plan`, "real notification and correct plan link");
  check(!/national_id|password_hash|binding|lookup|encrypted/.test(JSON.stringify(first)), "safe DTO");
  await patient.post("/api/auth/login", { data: { nationalId: patients[0].nationalId, password } });
  await Promise.all(Array.from({ length: 6 }, () => service.notifyPatientFirstLogin(patients[0].id)));
  check(await prisma.notification.count({ where: { patient_id: patients[0].id } }) === 1, "repeat and concurrent events deduplicated");
  const snapshot = (await inbox(doctor)).throughId;
  await service.notifyPatientFirstLogin(patients[1].id);
  check((await doctor.post("/api/doctor/notifications", { data: { throughId: snapshot } })).ok(), "read snapshot");
  const after = await inbox(doctor);
  check(!after.items.find(n => n.id === first.id).unread && after.items.find(n => n.patientId === patients[1].id).unread, "new event remains unread after read-all snapshot");
  check((await inbox(therapist)).items.find(n => n.id === first.id).unread, "read state isolated by staff account");
  check((await inbox(admin)).items.some(n => n.id === first.id), "admin can read staff inbox");
  check((await doctor.post("/api/doctor/notifications", { data: { id: first.id, throughId: first.id } })).status() === 400, "ambiguous selection rejected");
  check((await doctor.post("/api/doctor/notifications", { data: { id: -1 } })).status() === 400, "invalid id rejected");
  check((await doctor.post("/api/doctor/notifications", { headers: { Origin: "https://cross-site.invalid" }, data: { id: first.id } })).status() === 403, "cross-origin mutation rejected");
  check(!(await service.readNotificationInbox({ id: users[0], demo: true })).items.some(n => patients.some(p => p.id === n.patientId)), "demo inbox excludes real scope");
  await service.markNotificationsRead({ id: users[0], demo: true }, { throughId: after.throughId });
  check((await inbox(doctor)).items.find(n => n.patientId === patients[1].id).unread, "demo read cannot modify normal-scope notifications");

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const bc = await browser.newContext({ ignoreHTTPSErrors: true, storageState: await doctor.storageState() });
  const page = await bc.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin + "/doctor");
  await page.locator(".doctor-notify-trigger").waitFor();
  for (const [width, height] of [[390, 844], [834, 1056], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.locator(".doctor-notify-trigger").click();
    await page.locator(".doctor-notify-item").filter({ hasText: `Notification fixture ${tag} 1` }).waitFor();
    check(await page.locator(".doctor-notify-panel").evaluate(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }), "bell panel fits viewport");
    await page.keyboard.press("Escape");
    check(await page.locator(".doctor-notify-trigger").evaluate(e => e === document.activeElement), "Escape restores focus");
  }
  await page.locator(".doctor-notify-trigger").click();
  await page.locator(".doctor-notify-item").filter({ hasText: `Notification fixture ${tag} 1` }).click();
  await page.waitForURL(`**/doctor/patients/${patients[1].id}/plan`);
  check(true, "notification navigates to actual patient plan");
  await page.reload();
  check(!(await inbox(doctor)).items.find(n => n.patientId === patients[1].id).unread, "read state survives reload");
  await prisma.notificationRead.deleteMany({ where: { notification_id: first.id, user_id: users[0] } });
  await page.locator(".doctor-notify-trigger").click();
  await page.getByRole("button", { name: "อ่านทั้งหมด", exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.doctor-notify-readall')?.disabled);
  check((await inbox(doctor)).unread === 0, "UI mark all persisted");
  await page.keyboard.press("Escape");
  await page.route("**/api/doctor/notifications", route => route.request().method() === "GET"
    ? route.fulfill({ status: 503, json: { error: "fixture outage" } }) : route.continue());
  await page.locator(".doctor-notify-trigger").click();
  await page.locator('.doctor-notify-status[role="alert"]').waitFor();
  check(await page.getByRole("button", { name: "ลองใหม่", exact: true }).isVisible(), "fetch failure offers retry");
  await page.unroute("**/api/doctor/notifications");
  await page.getByRole("button", { name: "ลองใหม่", exact: true }).click();
  await page.locator('.doctor-notify-status[role="alert"]').waitFor({ state: "detached" });
  check(true, "retry recovers inbox");
  await page.keyboard.press("Escape");
  await page.route("**/api/doctor/notifications", route => route.fulfill({ json: { items: [], unread: 0, throughId: 0 } }));
  await page.locator(".doctor-notify-trigger").click();
  await page.getByText("ยังไม่มีการแจ้งเตือนคนไข้ใหม่", { exact: true }).waitFor();
  check(true, "empty inbox has clear message");
  check(errors.length === 0, "no browser page errors");
  console.log(`Notification checks passed: ${checks}`);
} finally {
  if (browser) await browser.close();
  await Promise.all(contexts.map(c => c.dispose()));
  await prisma.notificationRead.deleteMany({ where: { OR: [{ user_id: { in: users } }, { notification: { patient_id: { in: patients.map(p => p.id) } } }] } });
  await prisma.notification.deleteMany({ where: { patient_id: { in: patients.map(p => p.id) } } });
  await prisma.patientProfile.deleteMany({ where: { patient_id: { in: patients.map(p => p.id) } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
}
