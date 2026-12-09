"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { FormField } from "@/components/ui/form-field";
import { MoreLogo } from "@/components/ui/more-logo";
import { DisplaySettings } from "@/components/app/display-settings";
import styles from "./patient-recovery.module.css";
import { accountRequest } from "@/lib/account-client";
import "@/app/login.css";

export function PatientRecovery({ enabled }: { enabled: boolean }) {
  const [pending, setPending] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending || saved || !enabled) return;
    const values = new FormData(event.currentTarget);
    setPending(true); setError("");
    try { await accountRequest("/api/auth/patient-recovery", Object.fromEntries(values)); setSaved(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "กรุณาลองใหม่"); }
    finally { setPending(false); }
  }
  return <main className={`login-page ${styles.page}`}><div className="auth-display-toolbar"><DisplaySettings /></div><section className="login-content" aria-labelledby="recovery-heading"><MoreLogo size="hero" className="login-mark" /><header className="login-heading"><h1 id="recovery-heading">ลืมรหัสผ่าน</h1><p>กรอกข้อมูลเพื่อกำหนดรหัสผ่านใหม่</p></header><div className="login-panel">
    {!enabled ? <p role="status">การกู้รหัสแบบนี้ใช้ได้เฉพาะ development</p> : saved ? <p role="status">ตั้งรหัสผ่านใหม่แล้ว กรุณาเข้าสู่ระบบด้วยรหัสใหม่</p> : <form className={`login-form ${styles.form}`} onSubmit={submit}>
      <FormField id="recovery-id" name="nationalId" label="เลขบัตรประชาชน" inputMode="numeric" pattern="[0-9]{13}" minLength={13} maxLength={13} required autoComplete="username" />
      <FormField id="recovery-initial" name="initialPassword" label="รหัสตั้งต้น (สี่ตัวท้ายของเลขบัตรประชาชน)" type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} required autoComplete="off" />
      <FormField id="recovery-new" name="newPassword" label="รหัสผ่านใหม่" type="password" minLength={8} maxLength={128} required autoComplete="new-password" />
      <FormField id="recovery-confirm" name="confirmPassword" label="ยืนยันรหัสผ่านใหม่" type="password" minLength={8} maxLength={128} required autoComplete="new-password" />
      {error && <p className="field-error" role="alert">{error}</p>}
      <button className="auth-button primary" disabled={pending}>{pending ? "กำลังบันทึก…" : "ตั้งรหัสผ่านใหม่"}</button>
    </form>}
    <div className="login-registration"><Link className="auth-button outline" href="/login">กลับเข้าสู่ระบบ</Link></div></div>
  </section></main>;
}
