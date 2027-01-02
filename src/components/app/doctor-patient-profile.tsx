"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FileText,
  Info,
  Save,
  Stethoscope,
  X,
} from "lucide-react";
import type { staffPatientData } from "@/lib/doctor-service";
import { calculateAge } from "@/lib/birth-date";
import { sexLabel as sexLabels, strokeLabel as strokeLabels } from "@/lib/demo-data";
import { DoctorPatientHeader } from "./doctor-patient-header";
import styles from "./doctor-clinical.module.css";

type PatientData = Awaited<ReturnType<typeof staffPatientData>>;

function formatThaiDateShort(dateStr: string | null): string {
  if (!dateStr) return "-";
  const date = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    calendar: "buddhist",
    timeZone: "Asia/Bangkok",
  }).format(date);
}

function formatThaiDateFull(dateStr: string | null): string {
  if (!dateStr) return "-";
  const date = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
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

function formatPostStrokeDuration(diagnosedOn: string | null, today: string): string | null {
  if (!diagnosedOn) return null;
  const start = new Date(`${diagnosedOn.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${today.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start) return null;
  const totalDays = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (totalDays < 30) return `ระยะหลังเกิดโรค ${totalDays} วัน`;
  const totalMonths = Math.floor(totalDays / 30);
  if (totalMonths < 12) return `ระยะหลังเกิดโรค ${totalMonths} เดือน`;
  const years = Math.floor(totalMonths / 12);
  const remMonths = totalMonths % 12;
  return remMonths > 0 ? `ระยะหลังเกิดโรค ${years} ปี ${remMonths} เดือน` : `ระยะหลังเกิดโรค ${years} ปี`;
}

export function DoctorPatientProfileView({ data }: { data: PatientData }) {
  const router = useRouter();
  const { profile, plan, sessions, today, treatmentStatus, treatmentEndedAt } = data;

  const [notes, setNotes] = useState(profile.medical_notes || "");
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesStatus, setNotesStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [endModalOpen, setEndModalOpen] = useState(false);
  const [endingTreatment, setEndingTreatment] = useState(false);
  const [endError, setEndError] = useState("");
  const endDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = endDialogRef.current;
    if (!dialog) return;
    if (endModalOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [endModalOpen]);

  const summary = useMemo(() => {
    const uniqueDates = Array.from(new Set(sessions.map(s => s.date))).sort();
    let reps = 0;
    let correct = 0;
    for (const s of sessions) {
      for (const set of s.sets) {
        reps += set.repetitions.length;
        correct += set.repetitions.filter(r => r.correct).length;
      }
    }
    return {
      activeDays: uniqueDates.length,
      latestDate: uniqueDates[uniqueDates.length - 1] ?? null,
      accuracy: reps > 0 ? Math.round((correct / reps) * 100) : null,
      reps,
    };
  }, [sessions]);

  const normalizedSex = profile.sex?.trim().toLowerCase() ?? "";
  const sexText = profile.sex ? sexLabels[normalizedSex] || profile.sex : "-";
  const normalizedStroke = profile.stroke_type?.trim().toLowerCase() ?? "";
  const strokeText = profile.stroke_type ? strokeLabels[normalizedStroke] || profile.stroke_type : "-";
  const age = profile.date_of_birth ? calculateAge(profile.date_of_birth) : null;
  const postStrokeLabel = formatPostStrokeDuration(profile.stroke_diagnosed_on, today);
  const conditions = profile.other_conditions
    ? profile.other_conditions
        .split(",")
        .map(c => c.trim())
        .filter(Boolean)
    : [];
  const cleanPlanName = plan?.name ? plan.name.replace(/^DEMO\s+/, "") : null;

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

  async function confirmEndTreatment() {
    if (endingTreatment) return;
    setEndingTreatment(true);
    setEndError("");
    try {
      const response = await fetch(`/api/doctor/patients/${profile.patient_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ treatmentStatus: "ended" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "อัปเดตสถานะไม่สำเร็จ");
      setEndModalOpen(false);
      router.refresh();
    } catch (error) {
      setEndError(error instanceof Error ? error.message : "เชื่อมต่อไม่ได้ กรุณาลองใหม่");
    } finally {
      setEndingTreatment(false);
    }
  }

  return (
    <div className={styles.page}>
      <DoctorPatientHeader profile={profile} plan={plan} treatmentStatus={treatmentStatus} activeTab="profile" />

      {/* 2-Column Focused Clinical Chart + Medical Notes (Zero Duplication with Tabs 2 & 3) */}
      <div className={styles.profileDetailGrid}>
        <section className={styles.sectionCard} aria-labelledby="patient-clinical-info-heading">
          <div className={styles.sectionHead}>
            <div className={styles.sectionTitleGroup}>
              <div className={styles.sectionTitleRow}>
                <h2 id="patient-clinical-info-heading">
                  <Stethoscope size={19} aria-hidden="true" />
                  <span>ข้อมูลประวัติและอาการทางคลินิก</span>
                </h2>
              </div>
              <p className={styles.sectionSub}>ข้อมูลพื้นฐานทางคลินิกสำหรับประกอบการประเมินและวางแผนฟื้นฟู</p>
            </div>
          </div>

          <div className={styles.strokeCallout}>
            <div className={styles.strokeCalloutHead}>
              <span className={styles.strokeCalloutLabel}>การวินิจฉัยโรคหลอดเลือดสมอง</span>
              {postStrokeLabel && <span className={styles.countPill}>{postStrokeLabel}</span>}
            </div>
            <strong className={styles.strokeCalloutValue}>{strokeText}</strong>
            <span className={styles.strokeCalloutSub}>
              วันที่ตรวจพบ: {formatThaiDateFull(profile.stroke_diagnosed_on)}
            </span>
          </div>

          <dl className={styles.infoGrid}>
            <div className={styles.infoTile}>
              <dt>วัน/เดือน/ปีเกิด (อายุ)</dt>
              <dd>
                {formatThaiDateFull(profile.date_of_birth)}
                {age !== null ? ` (${age} ปี)` : ""}
              </dd>
            </div>
            <div className={styles.infoTile}>
              <dt>เพศ / เบอร์ติดต่อ</dt>
              <dd>
                {sexText} · {profile.phone || "ไม่ระบุ"}
              </dd>
            </div>
            <div className={styles.infoTile} style={{ gridColumn: "1 / -1" }}>
              <dt>โรคประจำตัว (Underlying Conditions)</dt>
              <dd>
                {conditions.length > 0 ? (
                  <div className={styles.conditionPills}>
                    {conditions.map((c, idx) => (
                      <span key={idx} className={styles.conditionPill}>
                        {c}
                      </span>
                    ))}
                  </div>
                ) : (
                  "ไม่มีข้อมูลโรคประจำตัว"
                )}
              </dd>
            </div>
          </dl>
        </section>

        <section className={styles.sectionCard} aria-labelledby="doctor-notes-heading">
          <div className={styles.sectionHead}>
            <div className={styles.sectionTitleGroup}>
              <div className={styles.sectionTitleRow}>
                <h2 id="doctor-notes-heading">
                  <FileText size={19} aria-hidden="true" />
                  <span>บันทึกทีมรักษา (Medical Notes)</span>
                </h2>
              </div>
              <p className={styles.sectionSub}>
                ข้อสังเกต อาการอ่อนแรง ข้อควรระวัง หรือแนวทางปรับแผนสำหรับผู้ป่วยรายนี้
              </p>
            </div>
          </div>

          <form onSubmit={saveMedicalNotes} style={{ display: "flex", flexDirection: "column", gap: "12px", flex: 1 }}>
            <textarea
              className={styles.notesTextarea}
              style={{ flex: 1, minHeight: "172px" }}
              rows={7}
              maxLength={10000}
              aria-label="บันทึกทีมรักษา"
              value={notes}
              onChange={event => setNotes(event.target.value)}
              placeholder="บันทึกข้อสังเกต อาการ หรือคำแนะนำเพิ่มเติมสำหรับผู้ป่วยรายนี้..."
            />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
              <button type="submit" className={styles.primaryBtn} disabled={savingNotes}>
                <Save size={16} aria-hidden="true" />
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

      {/* Compact Clinical Bridge Strip -> Assessments & Plan Management */}
      <section className={styles.bridgeGrid} aria-label="ทางลัดติดตามผลการฟื้นฟูและแผนการรักษา">
        <article className={styles.bridgeCard}>
          <div className={styles.bridgeBody}>
            <span className={styles.bridgeLabel}>
              <Activity size={14} aria-hidden="true" />
              <span>ผลการฟื้นฟูล่าสุด</span>
            </span>
            <strong className={styles.bridgeHeadline}>
              {summary.accuracy !== null
                ? `ความถูกต้องเฉลี่ย ${summary.accuracy}% · ฝึกสะสม ${summary.activeDays} วัน`
                : "ยังไม่มีประวัติผลการฝึกที่บันทึก"}
            </strong>
            <p className={styles.bridgeSub}>
              {summary.latestDate
                ? `ฝึกล่าสุด ${formatThaiDateShort(summary.latestDate)} · รวม ${summary.reps} ครั้ง`
                : "เมื่อผู้ป่วยบันทึกผลจากกล้อง กราฟจำนวนครั้งและ ROM จะแสดงในหน้าผลการฟื้นฟู"}
            </p>
          </div>
          <Link
            href={`/doctor/patients/${profile.patient_id}/assessments`}
            className={styles.primaryBtn}
            id="go-to-assessment-btn"
          >
            <span>ดูกราฟและผลการฟื้นฟู</span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </article>

        <article className={styles.bridgeCard} data-tone={treatmentStatus === "ended" ? "gold" : undefined}>
          <div className={styles.bridgeBody}>
            <span className={styles.bridgeLabel}>
              <ClipboardList size={14} aria-hidden="true" />
              <span>สถานะแผนการรักษา</span>
            </span>
            <strong className={styles.bridgeHeadline}>
              {cleanPlanName
                ? `${cleanPlanName} (${plan?.items.length ?? 0} ท่า)`
                : treatmentStatus === "ended"
                  ? "สิ้นสุดการรักษาแล้ว"
                  : "ยังไม่ได้มอบหมายแผนการฝึก"}
            </strong>
            <p className={styles.bridgeSub}>
              {plan?.startsAt
                ? `เริ่มใช้แผน ${formatThaiDateShort(plan.startsAt)} · ปรับท่าหรือเกณฑ์มุมเฉพาะรายได้`
                : treatmentStatus === "ended" && treatmentEndedAt
                  ? `ปิดแผนเมื่อ ${formatThaiDateShort(treatmentEndedAt)} · ไม่แจ้งเตือนในรายการติดตามผล`
                  : "เลือกแผนมาตรฐานจากคอร์สกลางให้ผู้ป่วยเริ่มฝึก"}
            </p>
          </div>
          <div className={styles.bridgeActions}>
            {treatmentStatus === "active" && (
              <button
                type="button"
                className={styles.secondaryBtn}
                id="end-treatment-btn"
                onClick={() => { setEndError(""); setEndModalOpen(true); }}
              >
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>สิ้นสุดการรักษา</span>
              </button>
            )}
            <Link
              href={`/doctor/patients/${profile.patient_id}/plan`}
              className={styles.secondaryBtn}
              id="manage-patient-plan-btn"
            >
              <span>{plan ? "จัดการแผนและเกณฑ์มุม" : treatmentStatus === "ended" ? "เริ่มแผนใหม่" : "มอบหมายแผน"}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </article>
      </section>

      {/* End of Treatment Confirmation Dialog */}
      <dialog
        ref={endDialogRef}
        className={styles.confirmDialog}
        aria-labelledby="end-treatment-dialog-title"
        onCancel={event => {
          event.preventDefault();
          if (!endingTreatment) setEndModalOpen(false);
        }}
        onClick={event => {
          if (event.target === endDialogRef.current && !endingTreatment) setEndModalOpen(false);
        }}
      >
        <header className={styles.confirmDialogHeader} data-tone="gold">
          <div>
            <h2 id="end-treatment-dialog-title">ยืนยันการสิ้นสุดการรักษา</h2>
            <p>ปิดแผนการฝึกปัจจุบันและนำออกจากรายการแจ้งเตือนติดตามผล</p>
          </div>
          <button
            type="button"
            className={styles.dialogCloseBtn}
            aria-label="ปิดหน้าต่าง"
            disabled={endingTreatment}
            onClick={() => setEndModalOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.confirmDialogBody}>
          <div className={styles.confirmTargetCard}>
            <strong>{profile.full_name}</strong>
            <span>
              HN {profile.hn || "-"} {cleanPlanName ? `· แผนปัจจุบัน: ${cleanPlanName}` : ""}
            </span>
          </div>

          <div className={styles.confirmInfoBox}>
            <Info size={16} aria-hidden="true" />
            <div>
              <p>
                เมื่อยืนยัน ผู้ป่วยรายนี้จะถูกเปลี่ยนสถานะเป็น <strong>สิ้นสุดการรักษา</strong> และจะไม่ถูกแจ้งเตือนในรายการ
                &ldquo;ขาดการฝึกเกิน 7 วัน&rdquo; โดยประวัติการฝึกและผลการประเมินทั้งหมดจะยังคงเก็บไว้ครบถ้วน
                หากต้องการกลับมาฟื้นฟูในอนาคตสามารถมอบหมายแผนใหม่ได้ทันที
              </p>
            </div>
          </div>

          {endError && (
            <p className="error-text" role="alert" style={{ margin: 0 }}>
              {endError}
            </p>
          )}

          <div className={styles.confirmDialogFooter}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={endingTreatment}
              onClick={() => setEndModalOpen(false)}
            >
              ยกเลิก
            </button>
            <button
              type="button"
              className={styles.goldSolidBtn}
              disabled={endingTreatment}
              onClick={confirmEndTreatment}
            >
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{endingTreatment ? "กำลังบันทึก…" : "ยืนยันสิ้นสุดการรักษา"}</span>
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
