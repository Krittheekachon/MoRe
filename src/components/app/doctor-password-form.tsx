"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { accountRequest } from "@/lib/account-client";
import { PageHeading } from "./shell";
import styles from "./change-password.module.css";

export function DoctorPasswordForm() {
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setError("");
    setSuccess(false);
    setPending(true);
    try {
      await accountRequest("/api/auth/password", { current: data.get("current"), new: data.get("new"), confirm: data.get("confirm") });
      form.reset();
      setSuccess(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "กรุณาลองใหม่");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeading title="เปลี่ยนรหัสผ่าน" back="/doctor" />
      <form className={`form-stack ${styles.card}`} onSubmit={submit}>
        <p className="muted">บัญชีนี้ใช้ร่วมกันในทีม การเปลี่ยนรหัสผ่านจะมีผลกับทุกคนที่ใช้บัญชีนี้</p>
        <div className={styles.fields}>
          <label>
            <span>รหัสผ่านปัจจุบัน</span>
            <input name="current" type="password" required maxLength={128} autoComplete="current-password" />
          </label>
          <label>
            <span>รหัสผ่านใหม่</span>
            <input name="new" type="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder="อย่างน้อย 8 ตัวอักษร" />
          </label>
          <label>
            <span>ยืนยันรหัสผ่านใหม่</span>
            <input name="confirm" type="password" required minLength={8} maxLength={128} autoComplete="new-password" />
          </label>
        </div>
        {error && <p role="alert" className="error-text">{error}</p>}
        <div className="action-row">
          <button className="command primary" disabled={pending}>
            <KeyRound size={18} />
            <span>{pending ? "กำลังบันทึก…" : "บันทึกรหัสผ่าน"}</span>
          </button>
          <Link className="command" href="/doctor">ยกเลิก</Link>
        </div>
        {success && <p className="notice" role="status">เปลี่ยนรหัสผ่านเรียบร้อยแล้ว</p>}
      </form>
    </div>
  );
}
