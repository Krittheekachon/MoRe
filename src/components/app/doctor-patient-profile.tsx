"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, ClipboardList, Save, User } from "lucide-react";
import type { staffPatientData } from "@/lib/doctor-service";
import { calculateAge } from "@/lib/birth-date";
import { sexLabel as sexLabels, strokeLabel as strokeLabels } from "@/lib/demo-data";

type PatientData = Awaited<ReturnType<typeof staffPatientData>>;

const SIDE_LABELS: Record<string, string> = {
  left: "ข้างซ้าย",
  right: "ข้างขวา",
  both: "สองข้าง",
  none: "ไม่แยกข้าง",
};

function formatThaiDateShortYear(dateStr: string | null): string {
  if (!dateStr) return "-";
  const date = new Date(dateStr);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    calendar: "buddhist",
    timeZone: "Asia/Bangkok",
  }).format(date);
}

function formatThaiDateFull(dateStr: string | null): string {
  if (!dateStr) return "-";
  const date = new Date(dateStr);
  if (!Number.isFinite(date.getTime())) return "-";
  const formatted = new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "long",
    year: "numeric",
    calendar: "buddhist",
    timeZone: "Asia/Bangkok",
  }).format(date);
  return formatted.includes("พ.ศ.") ? formatted : formatted.replace(/(\d{4})$/, "พ.ศ. $1");
}

export function DoctorPatientProfileView({ data }: { data: PatientData }) {
  const router = useRouter();
  const { profile, plan, sessions } = data;

  const [notes, setNotes] = useState(profile.medical_notes || "");
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesStatus, setNotesStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Real session metrics aligned with DoctorPatientList (saved sessions count + date bounds)
  const sessionDates = Array.from(new Set(sessions.map((s) => s.date))).sort();
  const totalSessions = sessions.length;
  const startDate = sessionDates[0] || null;
  const latestDate = sessionDates[sessionDates.length - 1] || null;

  // Sex & stroke classification labels (Thai, no raw English DB enums)
  const normalizedSex = profile.sex?.trim().toLowerCase() ?? "";
  const sexLabel = profile.sex ? sexLabels[normalizedSex] || profile.sex : "-";
  const normalizedStroke = profile.stroke_type?.trim().toLowerCase() ?? "";
  const strokeText = profile.stroke_type ? strokeLabels[normalizedStroke] || profile.stroke_type : "-";

  // Derived age
  const age = profile.date_of_birth ? calculateAge(profile.date_of_birth) : null;
  const ageText = age !== null ? `${age} ปี` : "-";

  // Conditions list
  const conditions = profile.other_conditions
    ? profile.other_conditions
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean)
    : [];

  async function saveMedicalNotes(event: FormEvent) {
    event.preventDefault();
    if (savingNotes) return;
    setSavingNotes(true);
    setNotesStatus(null);
    try {
      const response = await fetch(`/api/doctor/patients/${profile.patient_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ medicalNotes: notes }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "บันทึกไม่สำเร็จ");
      setNotesStatus({ kind: "ok", text: "บันทึกหมายเหตุทีมรักษาแล้ว" });
      router.refresh();
    } catch (error) {
      setNotesStatus({
        kind: "err",
        text: error instanceof Error ? error.message : "เชื่อมต่อไม่ได้ กรุณาลองใหม่",
      });
    } finally {
      setSavingNotes(false);
    }
  }

  return (
    <div className="patient-personal-info-container">
      {/* Top action buttons */}
      <nav className="patient-detail-header-nav" aria-label="การนำทางผู้ป่วย">
        <Link href="/doctor" className="btn-nav-outline" id="back-to-patients-btn">
          <ArrowLeft size={18} aria-hidden="true" />
          <span>รายชื่อผู้ป่วย</span>
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <Link
            href={`/doctor/patients/${profile.patient_id}/plan`}
            className="btn-nav-outline"
            id="go-to-plan-btn"
          >
            <ClipboardList size={18} aria-hidden="true" />
            <span>แผนการฝึก</span>
          </Link>
          <Link
            href={`/doctor/patients/${profile.patient_id}/assessments`}
            className="btn-nav-outline"
            id="go-to-assessment-btn"
          >
            <span>สรุปการทำกายภาพ</span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </nav>

      {/* Breadcrumb */}
      <div className="patient-detail-breadcrumb" aria-label="Breadcrumb">
        <Link href="/doctor">รายชื่อผู้ป่วย</Link>
        <span className="separator">/</span>
        <span>{profile.full_name}</span>
        <span className="separator">/</span>
        <strong className="current-crumb">ข้อมูลผู้ป่วย</strong>
      </div>

      {/* 3 KPI Summary Cards */}
      <section className="patient-kpi-grid" aria-label="สรุปภาพรวมการทำกายภาพ">
        <article className="patient-kpi-card" id="kpi-total-sessions">
          <h2 className="kpi-card-title">ทำกายภาพรวมทั้งหมด</h2>
          <div className="kpi-card-value-wrap">
            <span className="kpi-card-value">{totalSessions}</span>
            <span className="kpi-card-unit">ครั้ง</span>
          </div>
        </article>

        <article className="patient-kpi-card" id="kpi-start-date">
          <h2 className="kpi-card-title">วันที่เริ่มทำ</h2>
          <div className="kpi-card-value-wrap">
            <span className="kpi-card-value">{formatThaiDateShortYear(startDate)}</span>
          </div>
        </article>

        <article className="patient-kpi-card" id="kpi-latest-date">
          <h2 className="kpi-card-title">วันที่ทำล่าสุด</h2>
          <div className="kpi-card-value-wrap">
            <span className="kpi-card-value">{formatThaiDateShortYear(latestDate)}</span>
          </div>
        </article>
      </section>

      {/* Section Heading */}
      <h1 className="patient-detail-section-title">ข้อมูลผู้ป่วย</h1>

      {/* Main Profile Card (DBML fields only) */}
      <section className="patient-profile-card" aria-label="รายละเอียดผู้ป่วย">
        {/* Left Column: Personal identity & real DBML stats */}
        <div className="profile-left-col">
          <div className="profile-user-summary">
            <div className="profile-avatar" aria-hidden="true">
              <User size={44} strokeWidth={1.5} />
            </div>
            <div className="profile-user-info">
              <h2 className="profile-user-name">{profile.full_name}</h2>
              <div className="profile-user-hn">HN: {profile.hn || "-"}</div>
              <p className="profile-user-sub">
                ว/ด/ป เกิด: {formatThaiDateFull(profile.date_of_birth)}
              </p>
            </div>
          </div>

          <div className="profile-stats-bar">
            <div className="stat-col">
              <span className="stat-label">เพศ</span>
              <strong className="stat-val">{sexLabel}</strong>
            </div>
            <div className="stat-col">
              <span className="stat-label">อายุ</span>
              <strong className="stat-val">{ageText}</strong>
            </div>
            <div className="stat-col">
              <span className="stat-label">วันที่ฝึกแล้ว</span>
              <strong className="stat-val">{sessionDates.length} วัน</strong>
            </div>
          </div>
        </div>

        {/* Right Column: Clinical details */}
        <div className="profile-right-col">
          <div className="profile-field-group">
            <h3 className="profile-field-label">ประเภทอาการหลอดเลือดสมอง (Stroke Classification)</h3>
            <div className="profile-pill-box">
              {strokeText}
            </div>
          </div>

          <div className="profile-field-group">
            <h3 className="profile-field-label">วันที่ตรวจพบ (Diagnosis Date)</h3>
            <div className="profile-pill-box">
              {formatThaiDateFull(profile.stroke_diagnosed_on)}
            </div>
          </div>

          <div className="profile-field-group">
            <h3 className="profile-field-label">โรคประจำตัว (Underlying Medical Conditions)</h3>
            <div className="profile-pill-list">
              {conditions.length > 0 ? (
                conditions.map((cond, idx) => (
                  <div className="profile-pill-box" key={idx}>
                    {cond}
                  </div>
                ))
              ) : (
                <div className="profile-pill-box">-</div>
              )}
            </div>
          </div>

          <div className="profile-field-group">
            <h3 className="profile-field-label">เบอร์ติดต่อ</h3>
            <div className="profile-pill-box">
              {profile.phone || "-"}
            </div>
          </div>
        </div>
      </section>

      {/* Active Rehabilitation Plan Summary + Direct Link to Assign/Change Plan */}
      <section className="doctor-plan-view-card" style={{ marginTop: "24px" }} aria-label="แผนการฟื้นฟูปัจจุบัน">
        <div className="doctor-plan-header">
          <div>
            <span className="doctor-plan-badge">
              <ClipboardList size={16} aria-hidden="true" /> แผนการฟื้นฟูปัจจุบัน
            </span>
            <h2 className="doctor-plan-title">{plan ? plan.name : "ยังไม่ได้มอบหมายแผนการฝึก"}</h2>
            {plan?.startsAt && (
              <p className="doctor-plan-date">
                เริ่มใช้งาน: {formatThaiDateFull(plan.startsAt)}
              </p>
            )}
          </div>
          <Link
            href={`/doctor/patients/${profile.patient_id}/plan`}
            className="command primary"
            id="manage-patient-plan-btn"
          >
            <ClipboardList size={18} aria-hidden="true" />
            <span>{plan ? "เปลี่ยน / จัดการแผน" : "มอบหมายแผนการฝึก"}</span>
          </Link>
        </div>

        {plan && plan.items.length > 0 ? (
          <div className="doctor-plan-items-grid">
            {plan.items.map((item) => (
              <div key={item.id} className="doctor-plan-item-card">
                <h3 className="doctor-plan-item-name">{item.exercise.name}</h3>
                <div className="doctor-plan-item-tags">
                  <span className="doctor-plan-tag">
                    {item.targetSets} เซต × {item.targetReps} ครั้ง
                  </span>
                  <span className="doctor-plan-tag">{item.sessionsPerDay} รอบ/วัน</span>
                  <span className="doctor-plan-tag">
                    {item.schedule === "daily" ? "ทุกวัน" : `วัน ${item.weekdays.join(", ")}`}
                  </span>
                  {item.side && (
                    <span className="doctor-plan-tag">{SIDE_LABELS[item.side] || item.side}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted" style={{ padding: "12px 0 0" }}>
            ผู้ป่วยรายนี้ยังไม่มีแผนการฝึกที่เปิดใช้งาน กดปุ่ม &ldquo;มอบหมายแผนการฝึก&rdquo; เพื่อเลือกแผนจากคอร์สกลางของแพทย์
          </p>
        )}
      </section>

      {/* Medical Notes (DBML patient_profiles.medical_notes) */}
      <section className="doctor-plan-view-card" style={{ marginTop: "20px" }} aria-label="บันทึกทีมรักษา">
        <form className="form-stack" onSubmit={saveMedicalNotes}>
          <label>
            <span>บันทึกทีมรักษา (Medical Notes)</span>
            <textarea
              rows={3}
              maxLength={10000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="บันทึกข้อสังเกต อาการ หรือคำแนะนำเพิ่มเติมสำหรับผู้ป่วยรายนี้..."
            />
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
            <button type="submit" className="command" disabled={savingNotes}>
              <Save size={18} aria-hidden="true" />
              <span>{savingNotes ? "กำลังบันทึก…" : "บันทึกหมายเหตุ"}</span>
            </button>
            {notesStatus && (
              <p
                role="status"
                className={notesStatus.kind === "err" ? "error-text" : "notice"}
                style={{ margin: 0 }}
              >
                {notesStatus.text}
              </p>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
