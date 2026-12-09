"use client";

import { MoreLogo } from "@/components/ui/more-logo";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Eye, EyeOff } from "lucide-react";
import { FormField } from "@/components/ui/form-field";
import { DisplaySettings } from "@/components/app/display-settings";
import "@/app/login.css";

export function OtherAuth({ recovery = false }: { recovery?: boolean }) {
  const [status, setStatus] = useState("");
  const [loginName, setLoginName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (recovery) {
      setStatus("ยังไม่เปิดบริการกู้คืนบัญชีอัตโนมัติ กรุณาติดต่อทีมรักษาเพื่อยืนยันตัวตน");
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/auth/doctor/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loginName, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "เข้าสู่ระบบไม่ได้");
      router.push(data.destination);
      router.refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "เชื่อมต่อไม่ได้ กรุณาลองใหม่");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={`login-page login-page--doctor${recovery ? " login-page--recovery" : ""}`}>
      <div className="auth-shell auth-shell--mirror">
        <aside className="auth-brand-panel">
          <div className="auth-brand-head">
            <MoreLogo size="hero" className="login-mark" />
            <span className="auth-role-chip">บุคลากร</span>
          </div>

          <div className="auth-brand-copy">
            <p className="auth-eyebrow">สำหรับแพทย์ นักกายภาพบำบัด และเจ้าหน้าที่</p>
            <p className="auth-brand-headline">ดูแลผู้ป่วย<br />จากข้อมูลการฝึกจริง</p>
            <ol className="auth-facts">
              <li>
                <span className="auth-fact-num">01</span>
                <span className="auth-fact-body">
                  <strong>รายชื่อผู้ป่วยในความดูแล</strong>
                  <small>ค้นหาด้วยชื่อ HN หรือเลขบัตรประชาชน</small>
                </span>
              </li>
              <li>
                <span className="auth-fact-num">02</span>
                <span className="auth-fact-body">
                  <strong>ประวัติการประเมิน</strong>
                  <small>ผลรายเซสชัน เซต และครั้งที่ทำได้จริง</small>
                </span>
              </li>
              <li>
                <span className="auth-fact-num">03</span>
                <span className="auth-fact-body">
                  <strong>แผนฟื้นฟูและเป้าหมาย</strong>
                  <small>เทมเพลตแผนที่มอบหมายและเป้าหมายรายวัน</small>
                </span>
              </li>
            </ol>
          </div>

          <p className="auth-brand-note">เข้าถึงข้อมูลผู้ป่วยตามบทบาทที่ระบบกำหนด</p>

          <svg className="auth-brand-art auth-brand-art--doctor" viewBox="0 0 420 180" aria-hidden="true" focusable="false">
            <path d="M0 96H118L134 62L154 132L170 78L184 96H246L262 74L278 112L292 96H420" />
          </svg>
        </aside>

        <section className="auth-form-panel" aria-labelledby="other-auth-heading">
          <div className="login-content">
            <div className="auth-form-top">
              <span className="auth-form-kicker">สำหรับบุคลากร</span>
              <DisplaySettings />
            </div>

            <header className="login-heading">
              <h1 id="other-auth-heading">
                {recovery ? "กู้คืนรหัสผ่าน" : "เข้าสู่ระบบบุคลากร"}
              </h1>
              <p>
                {recovery
                  ? "ติดต่อทีมผู้ดูแลระบบเพื่อยืนยันตัวตนและรีเซ็ตรหัสผ่าน"
                  : "ใช้บัญชีที่ทีมผู้ดูแลระบบออกให้สำหรับการทำงาน"}
              </p>
            </header>

            <div className="login-panel">
              <form className="login-form" onSubmit={submit} noValidate>
                {!recovery ? (
                  <>
                    <FormField
                      id="doctor-login-name"
                      name="login-name"
                      label="ชื่อเข้าสู่ระบบ"
                      placeholder="กรอกชื่อเข้าสู่ระบบบุคลากร"
                      autoComplete="username"
                      maxLength={30}
                      required
                      value={loginName}
                      onChange={(e) => setLoginName(e.target.value)}
                    />

                    <FormField
                      id="doctor-password"
                      name="password"
                      label="รหัสผ่าน"
                      placeholder="กรอกรหัสผ่าน"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      trailing={
                        <button
                          className="password-toggle"
                          type="button"
                          title={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                          aria-label={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                          aria-pressed={showPassword}
                          aria-controls="doctor-password"
                          onClick={() => setShowPassword((prev) => !prev)}
                        >
                          {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                        </button>
                      }
                    />
                  </>
                ) : (
                  <p className="auth-recovery-note">
                    ระบบยังไม่เปิดให้กู้คืนรหัสผ่านด้วยตนเอง กรุณาติดต่อผู้ดูแลระบบของหน่วยงานเพื่อยืนยันตัวตนและตั้งรหัสผ่านใหม่
                  </p>
                )}

                {status && (
                  <div role="alert" className="auth-alert-box">
                    {status}
                  </div>
                )}

                <button className="auth-button primary" type="submit" disabled={busy}>
                  <span>
                    {busy
                      ? "กำลังเข้าสู่ระบบ…"
                      : recovery
                      ? "ตรวจสอบช่องทางกู้คืน"
                      : "เข้าสู่ระบบบุคลากร"}
                  </span>
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
              </form>

              {!recovery && (
                <p className="auth-account-note">
                  ลืมรหัสผ่าน? <Link href="/forgot-password">ติดต่อผู้ดูแลระบบ</Link>
                </p>
              )}
            </div>

            <div className="auth-role-switch">
              <Link href="/">
                <ArrowLeft size={16} aria-hidden="true" />
                กลับไปเลือกประเภทผู้ใช้
              </Link>
            </div>

            <footer className="login-footer auth-form-footer">
              <p>ระบบฟื้นฟูผู้ป่วยโรคหลอดเลือดสมอง MoRe</p>
            </footer>
          </div>
        </section>
      </div>
    </main>
  );
}
