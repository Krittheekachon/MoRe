"use client";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useState, useEffect, useRef, type FormEvent } from "react";
import { Plus, Save, Pencil, Search, ArrowRight, ClipboardList, UsersRound, Clock, AlertCircle, CheckCircle2, ArrowUpDown, X, Info, Sparkles, Check } from "lucide-react";
import { PageHeading } from "./shell";
import type { staffPatientData, staffTemplates, staffCatalog } from "@/lib/doctor-service";
import { ResultsHistory } from "./results-views";
import { DoctorPlanCriteriaEditor } from "./doctor-plan-criteria";
import { DoctorPatientHeader } from "./doctor-patient-header";
import { requestId as newRequestId } from "@/lib/request-id";
import clinicalStyles from "./doctor-clinical.module.css";

async function submit(url: string, method: string, body: unknown) {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json(); if (!response.ok) throw new Error(data.error || "ดำเนินการไม่สำเร็จ"); return data;
}
type Templates = Awaited<ReturnType<typeof staffTemplates>>;
type Catalog = Awaited<ReturnType<typeof staffCatalog>>;
type PatientData = Awaited<ReturnType<typeof staffPatientData>>;
export type DoctorPatient = {
  patient_id: number;
  hn: string | null;
  full_name: string;
  sex: string | null;
  birthDate: string | null;
  age: number | null;
  phone: string | null;
  activePlanName?: string | null;
  treatmentStatus?: "active" | "ended" | "awaiting_plan";
  treatmentEndedAt?: string | null;
  sessionCount: number;
  activeDaysCount?: number;
  latestSessionDate?: string | null;
  lastUpdated: string | null;
};

function formatThaiDate(dateStr: string | null): string {
  if (!dateStr) return "-";
  const date = new Date(dateStr);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    calendar: "buddhist",
    timeZone: "Asia/Bangkok",
  }).format(date);
}

function getPageNumbers(currentPage: number, totalPages: number): (number | string)[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const current = currentPage + 1;
  if (current <= 4) return [1, 2, 3, 4, "...", totalPages];
  if (current >= totalPages - 3) return [1, "...", totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  return [1, "...", current - 1, current, current + 1, "...", totalPages];
}

const PAGE_SIZE_STORAGE_KEY = "more_doctor_page_size";

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function diffIsoDays(laterDate: string, earlierDate: string): number {
  const a = new Date(`${laterDate}T00:00:00Z`).getTime();
  const b = new Date(`${earlierDate}T00:00:00Z`).getTime();
  return Math.round((a - b) / 86400000);
}

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const;

export function DoctorPatientList({ patients, todayDate }: { patients: DoctorPatient[]; todayDate?: string }) {
  const [query, setQuery] = useState("");
  const [rosterFilter, setRosterFilter] = useState<"all" | "inactive" | "no_plan" | "ended">("all");
  const [sortBy, setSortBy] = useState<"followup" | "recent" | "name" | "hn">("followup");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);

  const sevenDaysAgo = todayDate ? shiftIsoDate(todayDate, -6) : null;
  const isPatientEnded = (p: DoctorPatient) => p.treatmentStatus === "ended";
  const isPatientAwaitingPlan = (p: DoctorPatient) =>
    p.treatmentStatus ? p.treatmentStatus === "awaiting_plan" : !p.activePlanName;
  const isPatientInactive = (p: DoctorPatient) => {
    // Discharged / end-of-treatment patients are never flagged in look-out alerts.
    if (isPatientEnded(p)) return false;
    if (!sevenDaysAgo) return p.sessionCount === 0;
    return !p.latestSessionDate || p.latestSessionDate < sevenDaysAgo;
  };
  const inactiveCount = patients.filter(isPatientInactive).length;
  const noPlanCount = patients.filter(isPatientAwaitingPlan).length;
  const endedCount = patients.filter(isPatientEnded).length;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = localStorage.getItem(PAGE_SIZE_STORAGE_KEY);
        if (saved) {
          const parsed = parseInt(saved, 10);
          if ((PAGE_SIZE_OPTIONS as readonly number[]).includes(parsed)) {
            setPageSize(parsed);
          }
        }
      } catch {}
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function updatePageSize(num: number) {
    setPageSize(num);
    setPage(0);
    try {
      localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(num));
    } catch {}
  }

  const q = query.trim().toLowerCase();
  const filtered = patients
    .filter(patient => {
      if (rosterFilter === "inactive" && !isPatientInactive(patient)) return false;
      if (rosterFilter === "no_plan" && !isPatientAwaitingPlan(patient)) return false;
      if (rosterFilter === "ended" && !isPatientEnded(patient)) return false;
      if (!q) return true;
      return (
        patient.full_name.toLowerCase().includes(q) ||
        (patient.hn && patient.hn.toLowerCase().includes(q))
      );
    })
    .slice()
    .sort((a, b) => {
      if (sortBy === "followup") {
        // Priority: awaiting plan -> inactive active patients -> active on-track -> ended treatment
        const rank = (p: DoctorPatient) => {
          if (isPatientEnded(p)) return 3;
          if (isPatientAwaitingPlan(p)) return 0;
          if (isPatientInactive(p)) return 1;
          return 2;
        };
        const ra = rank(a);
        const rb = rank(b);
        if (ra !== rb) return ra - rb;
        const aDate = a.latestSessionDate || "";
        const bDate = b.latestSessionDate || "";
        if (aDate !== bDate) return aDate.localeCompare(bDate);
        return a.full_name.localeCompare(b.full_name, "th");
      }
      if (sortBy === "recent") {
        const aDate = a.latestSessionDate || "";
        const bDate = b.latestSessionDate || "";
        if (aDate !== bDate) return bDate.localeCompare(aDate);
        return a.full_name.localeCompare(b.full_name, "th");
      }
      if (sortBy === "hn") {
        return (a.hn || "").localeCompare(b.hn || "", undefined, { numeric: true });
      }
      return a.full_name.localeCompare(b.full_name, "th");
    });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const startIdx = currentPage * pageSize;
  const rows = filtered.slice(startIdx, startIdx + pageSize);

  return (
    <div className={clinicalStyles.page}>
      {/* MoRe Signature Emerald-Teal Focal Header with Integrated Clinical Triage Cards */}
      <section className={clinicalStyles.rosterHeroCard} aria-label="ภาพรวมรายชื่อผู้ป่วยในการดูแล">
        <div className={clinicalStyles.rosterHeroTop}>
          <div className={clinicalStyles.rosterHeroCopy}>
            <h1 aria-label="ผู้ป่วย">รายชื่อผู้ป่วยในการดูแล</h1>
            <p>ติดตามความสม่ำเสมอการฝึกฟื้นฟู ค้นหาผู้ป่วยที่ต้องดูแลใกล้ชิด และจัดการแผนการรักษา</p>
          </div>
          <Link href="/doctor/templates" className={clinicalStyles.heroPlanChip}>
            <ClipboardList size={16} aria-hidden="true" />
            <span>จัดการแผนกลาง</span>
          </Link>
        </div>

        <div className={clinicalStyles.kpiGrid3} role="group" aria-label="ตัวกรองสรุปผู้ป่วย">
          <button
            type="button"
            className={`${clinicalStyles.kpiCard} ${clinicalStyles.kpiCardBtn}`}
            data-tone="emerald"
            data-selected={rosterFilter === "all" || undefined}
            aria-pressed={rosterFilter === "all"}
            onClick={() => { setRosterFilter("all"); setPage(0); }}
          >
            <div className={clinicalStyles.kpiHead}>
              <span className={clinicalStyles.kpiLabel}>ผู้ป่วยในการดูแลทั้งหมด</span>
              <span className={clinicalStyles.kpiIcon} aria-hidden="true">
                <UsersRound size={16} />
              </span>
            </div>
            <div className={clinicalStyles.kpiValueRow}>
              <strong className={clinicalStyles.kpiValue}>{patients.length}</strong>
              <span className={clinicalStyles.kpiUnit}>ราย</span>
            </div>
            <p className={clinicalStyles.kpiSub}>แสดงรายชื่อผู้ป่วยทั้งหมดในระบบ</p>
          </button>

          <button
            type="button"
            className={`${clinicalStyles.kpiCard} ${clinicalStyles.kpiCardBtn}`}
            data-tone={inactiveCount > 0 ? "danger" : undefined}
            data-selected={rosterFilter === "inactive" || undefined}
            aria-pressed={rosterFilter === "inactive"}
            onClick={() => { setRosterFilter(f => f === "inactive" ? "all" : "inactive"); setPage(0); }}
          >
            <div className={clinicalStyles.kpiHead}>
              <span className={clinicalStyles.kpiLabel}>ขาดการฝึกเกิน 7 วัน (ต้องติดตาม)</span>
              <span className={clinicalStyles.kpiIcon} aria-hidden="true">
                {inactiveCount > 0 ? <Clock size={16} /> : <CheckCircle2 size={16} />}
              </span>
            </div>
            <div className={clinicalStyles.kpiValueRow}>
              <strong className={clinicalStyles.kpiValue}>{inactiveCount}</strong>
              <span className={clinicalStyles.kpiUnit}>ราย</span>
            </div>
            <p className={clinicalStyles.kpiSub}>
              {inactiveCount > 0 ? "คลิกเพื่อกรองผู้ป่วยที่ควรติดตาม" : "ผู้ป่วยทุกรายฝึกต่อเนื่องใน 7 วันล่าสุด"}
            </p>
          </button>

          <button
            type="button"
            className={`${clinicalStyles.kpiCard} ${clinicalStyles.kpiCardBtn}`}
            data-tone={noPlanCount > 0 ? "danger" : undefined}
            data-selected={rosterFilter === "no_plan" || undefined}
            aria-pressed={rosterFilter === "no_plan"}
            onClick={() => { setRosterFilter(f => f === "no_plan" ? "all" : "no_plan"); setPage(0); }}
          >
            <div className={clinicalStyles.kpiHead}>
              <span className={clinicalStyles.kpiLabel}>รอมอบหมายแผนการฝึก</span>
              <span className={clinicalStyles.kpiIcon} aria-hidden="true">
                {noPlanCount > 0 ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
              </span>
            </div>
            <div className={clinicalStyles.kpiValueRow}>
              <strong className={clinicalStyles.kpiValue}>{noPlanCount}</strong>
              <span className={clinicalStyles.kpiUnit}>ราย</span>
            </div>
            <p className={clinicalStyles.kpiSub}>
              {noPlanCount > 0 ? "คลิกเพื่อกรองผู้ป่วยที่ยังไม่มีแผน" : "ผู้ป่วยทุกรายมีแผนการฝึกแล้ว"}
            </p>
          </button>
        </div>
      </section>

      {/* Modern Clinical Roster Table Card */}
      <section className={clinicalStyles.rosterCard} aria-label="ตารางรายชื่อผู้ป่วย">
        <div className={clinicalStyles.rosterToolbar}>
          <div className={clinicalStyles.rosterSearchWrap}>
            <Search size={17} className={clinicalStyles.rosterSearchIcon} aria-hidden="true" />
            <input
              type="search"
              className={clinicalStyles.rosterSearchInput}
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder="ค้นหาด้วยชื่อ หรือ HN"
              aria-label="ค้นหาด้วยชื่อ หรือ HN"
            />
            {query && (
              <button
                type="button"
                className={clinicalStyles.rosterSearchClear}
                aria-label="ล้างคำค้นหา"
                onClick={() => { setQuery(""); setPage(0); }}
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className={clinicalStyles.rosterToolbarRight}>
            {endedCount > 0 && rosterFilter !== "ended" && (
              <button
                type="button"
                className={clinicalStyles.resetChip}
                onClick={() => { setRosterFilter("ended"); setPage(0); }}
              >
                <CheckCircle2 size={13} aria-hidden="true" />
                <span>สิ้นสุดการรักษา ({endedCount})</span>
              </button>
            )}

            {rosterFilter !== "all" && (
              <button
                type="button"
                className={clinicalStyles.activeFilterChip}
                onClick={() => { setRosterFilter("all"); setPage(0); }}
              >
                <span>
                  กำลังกรอง:{" "}
                  {rosterFilter === "inactive"
                    ? "ขาดการฝึกเกิน 7 วัน"
                    : rosterFilter === "ended"
                      ? "สิ้นสุดการรักษา"
                      : "รอมอบหมายแผน"}
                </span>
                <X size={13} aria-hidden="true" />
              </button>
            )}

            <label className={clinicalStyles.rosterSortWrap}>
              <ArrowUpDown size={14} aria-hidden="true" />
              <span>เรียงตาม</span>
              <select
                value={sortBy}
                onChange={e => { setSortBy(e.target.value as typeof sortBy); setPage(0); }}
                aria-label="เรียงลำดับรายชื่อผู้ป่วย"
              >
                <option value="followup">ต้องติดตามก่อน</option>
                <option value="recent">ฝึกล่าสุดก่อน</option>
                <option value="name">ชื่อ ก–ฮ</option>
                <option value="hn">เลข HN</option>
              </select>
            </label>
          </div>
        </div>

        {!filtered.length ? (
          <div className={clinicalStyles.emptyPanel}>
            <strong>{patients.length === 0 ? "ยังไม่มีผู้ป่วยลงทะเบียนในระบบ" : "ไม่พบผู้ป่วยตามเงื่อนไขที่เลือก"}</strong>
            <p>
              {patients.length === 0
                ? "เมื่อผู้ป่วยลงทะเบียนในระบบ รายชื่อจะแสดงที่นี่โดยอัตโนมัติ"
                : "ลองเปลี่ยนคำค้นหาด้วยชื่อหรือเลข HN หรือล้างตัวกรองเพื่อดูผู้ป่วยทั้งหมด"}
            </p>
            {(query || rosterFilter !== "all") && (
              <button
                type="button"
                className={clinicalStyles.secondaryBtn}
                style={{ marginTop: "8px" }}
                onClick={() => {
                  setQuery("");
                  setRosterFilter("all");
                  setPage(0);
                }}
              >
                แสดงผู้ป่วยทั้งหมด
              </button>
            )}
          </div>
        ) : (
          <div className={clinicalStyles.rosterTable} role="table" aria-label="รายชื่อผู้ป่วย">
            <div className={clinicalStyles.rosterHeaderRow} role="row">
              <span role="columnheader">HN</span>
              <span role="columnheader">ผู้ป่วย</span>
              <span role="columnheader">แผนการฝึกปัจจุบัน</span>
              <span role="columnheader">การฝึกล่าสุด</span>
              <span role="columnheader" className={clinicalStyles.rosterColActionHead}>รายละเอียด</span>
            </div>

            {rows.map(patient => {
              const sexLabel = patient.sex
                ? patient.sex.toLowerCase() === "male" || patient.sex === "ชาย"
                  ? "ชาย"
                  : patient.sex.toLowerCase() === "female" || patient.sex === "หญิง"
                  ? "หญิง"
                  : patient.sex
                : "-";
              const ageAndSex = patient.age !== null ? `${patient.age} ปี · ${sexLabel}` : sexLabel !== "-" ? sexLabel : "-";
              const activeDays = patient.activeDaysCount ?? 0;
              const ended = isPatientEnded(patient);
              const inactive = isPatientInactive(patient);
              const daysAgo =
                todayDate && patient.latestSessionDate
                  ? Math.max(0, diffIsoDays(todayDate, patient.latestSessionDate))
                  : null;

              const statusHeadline = ended
                ? "สิ้นสุดการรักษา"
                : patient.latestSessionDate
                  ? formatThaiDate(patient.latestSessionDate)
                  : "ยังไม่เคยฝึก";

              const statusSubtext = ended
                ? patient.treatmentEndedAt
                  ? `ปิดแผน ${formatThaiDate(patient.treatmentEndedAt)} · สะสม ${activeDays} วัน`
                  : `ไม่แจ้งเตือนติดตาม · สะสม ${activeDays} วัน`
                : !patient.latestSessionDate
                  ? "ยังไม่มีประวัติบันทึก"
                  : daysAgo === 0
                    ? `ฝึกวันนี้ · สะสม ${activeDays} วัน`
                    : daysAgo === 1
                      ? `เมื่อวาน · สะสม ${activeDays} วัน`
                      : daysAgo !== null && daysAgo >= 7
                        ? `เว้นมา ${daysAgo} วัน · สะสม ${activeDays} วัน`
                        : `สะสม ${activeDays} วัน (${patient.sessionCount} รอบ)`;

              return (
                <article className={`${clinicalStyles.rosterRow} patient-row`} role="row" key={patient.patient_id}>
                  <div role="cell">
                    <span className={clinicalStyles.rosterHn}>{patient.hn || "-"}</span>
                  </div>
                  <div role="cell" className={clinicalStyles.rosterPatientCell}>
                    <h2 className={clinicalStyles.rosterName}>{patient.full_name}</h2>
                    <p className={clinicalStyles.rosterSub}>{ageAndSex}</p>
                  </div>
                  <div role="cell" className={clinicalStyles.rosterColPlan}>
                    {ended ? (
                      <span className={clinicalStyles.statePill} data-tone="gold">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        <span>สิ้นสุดการรักษา</span>
                      </span>
                    ) : patient.activePlanName ? (
                      <span className={clinicalStyles.planTagPill} title={patient.activePlanName}>
                        {patient.activePlanName}
                      </span>
                    ) : (
                      <span className={clinicalStyles.statePill} data-tone="danger">
                        ยังไม่มีแผน
                      </span>
                    )}
                  </div>
                  <div role="cell" className={clinicalStyles.rosterStatusCell}>
                    <span
                      className={clinicalStyles.statePill}
                      data-tone={
                        ended
                          ? "gold"
                          : inactive
                            ? "danger"
                            : daysAgo !== null && daysAgo <= 1
                              ? "emerald"
                              : "blue"
                      }
                    >
                      {statusHeadline}
                    </span>
                    <span className={clinicalStyles.rosterStatusSub}>{statusSubtext}</span>
                  </div>
                  <div role="cell" className={clinicalStyles.rosterColAction}>
                    <Link
                      className={clinicalStyles.detailCta}
                      href={`/doctor/patients/${patient.patient_id}`}
                    >
                      <span>ตรวจสอบ</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Clean Table Footer: Range summary + Rows per page + Pagination */}
        <div className={clinicalStyles.rosterFooter}>
          <div className={clinicalStyles.rosterFooterLeft}>
            <span className={clinicalStyles.rosterRangeText}>
              {filtered.length > 0
                ? `แสดง ${startIdx + 1}–${Math.min(startIdx + pageSize, filtered.length)} จาก ${filtered.length} ราย`
                : "0 รายการ"}
            </span>
            <label className={clinicalStyles.rosterPageSizeSelect}>
              <span>ต่อหน้า</span>
              <select
                value={pageSize}
                onChange={e => updatePageSize(Number(e.target.value))}
                aria-label="จำนวนรายชื่อต่อหน้า"
              >
                {PAGE_SIZE_OPTIONS.map(opt => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="doctor-overview-pagination">
            <button
              type="button"
              className="page-nav-btn"
              disabled={currentPage === 0}
              onClick={() => setPage(p => Math.max(0, p - 1))}
            >
              ก่อนหน้า
            </button>

            <div className="page-numbers">
              {getPageNumbers(currentPage, totalPages).map((p, idx) =>
                typeof p === "number" ? (
                  <button
                    key={p}
                    type="button"
                    className={`page-num-btn ${p === currentPage + 1 ? "active" : ""}`}
                    onClick={() => setPage(p - 1)}
                    aria-current={p === currentPage + 1 ? "page" : undefined}
                  >
                    {p}
                  </button>
                ) : (
                  <span key={`ellipsis-${idx}`} className="page-ellipsis" aria-hidden="true">
                    ...
                  </span>
                ),
              )}
            </div>

            <button
              type="button"
              className="page-nav-btn"
              disabled={currentPage >= totalPages - 1}
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
            >
              ถัดไป
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
export function ConnectedPatientTabs({ id }: { id: number }) {
  const pathname = usePathname();
  const isProfile = pathname === `/doctor/patients/${id}`;
  const isAssessments = pathname.startsWith(`/doctor/patients/${id}/assessments`);
  const isPlan = pathname.startsWith(`/doctor/patients/${id}/plan`);

  return (
    <nav className="view-tabs" aria-label="ข้อมูลผู้ป่วย">
      <Link href={`/doctor/patients/${id}`} aria-current={isProfile ? "page" : undefined}>
        ข้อมูลส่วนตัว
      </Link>
      <Link href={`/doctor/patients/${id}/assessments`} aria-current={isAssessments ? "page" : undefined}>
        ประวัติผลการฝึก
      </Link>
      <Link href={`/doctor/patients/${id}/plan`} aria-current={isPlan ? "page" : undefined}>
        แผนการฝึก
      </Link>
    </nav>
  );
}
export function DoctorPatientConnected({ data, templates, planOnly = false }: { data: PatientData; templates: Templates; planOnly?: boolean }) {
  const router = useRouter(); const profile = data.profile;
  const [notes, setNotes] = useState(profile.medical_notes || ""); const [templateId, setTemplateId] = useState(String(data.plan?.templateId || ""));
  const [status, setStatus] = useState(""); const [busy, setBusy] = useState(false);
  const [endModalOpen, setEndModalOpen] = useState(false);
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

  async function write(plan: boolean) {
    if (busy) return; setBusy(true); setStatus("");
    try { await submit(`/api/doctor/patients/${profile.patient_id}`, plan ? "POST" : "PATCH", plan ? { templateId: Number(templateId) } : { medicalNotes: notes }); setStatus("บันทึกแล้ว"); router.refresh(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "เชื่อมต่อไม่ได้"); } finally { setBusy(false); }
  }

  async function confirmEndTreatment() {
    if (busy) return;
    setBusy(true);
    setEndError("");
    setStatus("");
    try {
      await submit(`/api/doctor/patients/${profile.patient_id}`, "PATCH", { treatmentStatus: "ended" });
      setEndModalOpen(false);
      setStatus("อัปเดตสถานะเป็นสิ้นสุดการรักษาแล้ว · ผู้ป่วยจะไม่แสดงในรายการแจ้งเตือนขาดการฝึก");
      router.refresh();
    } catch (error) {
      setEndError(error instanceof Error ? error.message : "เชื่อมต่อไม่ได้");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={clinicalStyles.page}>
      <DoctorPatientHeader
        profile={profile}
        plan={data.plan}
        treatmentStatus={data.treatmentStatus}
        activeTab={planOnly ? "plan" : "profile"}
      />
      {!planOnly && (
        <>
          <dl className="profile-grid">
            {[["วันเกิด", profile.date_of_birth], ["เพศ", profile.sex], ["โทรศัพท์", profile.phone], ["ชนิดโรคหลอดเลือดสมอง", profile.stroke_type], ["วันที่วินิจฉัย", profile.stroke_diagnosed_on], ["โรคอื่น", profile.other_conditions]].map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value || "-"}</dd></div>
            ))}
          </dl>
          <form className="form-stack" onSubmit={event => { event.preventDefault(); write(false); }}>
            <label><span>บันทึกทีมรักษา</span><textarea value={notes} maxLength={10000} onChange={event => setNotes(event.target.value)} /></label>
            <button className="command" disabled={busy}><Save size={18} />บันทึกข้อมูล</button>
          </form>
        </>
      )}
      {/* Card 1: Active Plan Summary & Prescription Cards */}
      <section className={clinicalStyles.sectionCard} aria-labelledby="patient-active-plan-heading">
        <div className={clinicalStyles.sectionHead}>
          <div className={clinicalStyles.sectionTitleGroup}>
            <div className={clinicalStyles.sectionTitleRow}>
              <h2 id="patient-active-plan-heading">
                <ClipboardList size={19} aria-hidden="true" />
                <span>
                  {data.plan
                    ? data.plan.name.replace(/^DEMO\s+/, "")
                    : data.treatmentStatus === "ended"
                      ? "สิ้นสุดการรักษาแล้ว"
                      : "ยังไม่ได้มอบหมายแผนการฝึก"}
                </span>
              </h2>
              {data.plan ? (
                <span className={clinicalStyles.statePill} data-tone="emerald">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  <span>แผนที่กำลังใช้งาน</span>
                </span>
              ) : data.treatmentStatus === "ended" ? (
                <span className={clinicalStyles.statePill} data-tone="gold">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  <span>สิ้นสุดการรักษา</span>
                </span>
              ) : (
                <span className={clinicalStyles.statePill} data-tone="danger">
                  <span>รอมอบหมายแผน</span>
                </span>
              )}
            </div>
            {data.plan?.startsAt ? (
              <p className={clinicalStyles.sectionSub}>
                เริ่มใช้งาน: {formatThaiDate(data.plan.startsAt)} · ทั้งหมด {data.plan.items.length} ท่าฝึก
              </p>
            ) : data.treatmentStatus === "ended" && data.treatmentEndedAt ? (
              <p className={clinicalStyles.sectionSub}>
                ปิดแผนเมื่อ {formatThaiDate(data.treatmentEndedAt)} · ไม่แจ้งเตือนในรายการติดตามผลขาดการฝึก
              </p>
            ) : (
              <p className={clinicalStyles.sectionSub}>เลือกแผนมาตรฐานด้านล่างเพื่อมอบหมายให้ผู้ป่วยเริ่มฝึกฟื้นฟู</p>
            )}
          </div>

          {data.treatmentStatus === "active" && (
            <button
              type="button"
              className={clinicalStyles.secondaryBtn}
              disabled={busy}
              onClick={() => { setEndError(""); setEndModalOpen(true); }}
            >
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>สิ้นสุดการรักษา</span>
            </button>
          )}
        </div>

        {data.plan && data.plan.items.length > 0 ? (
          <div className={clinicalStyles.templateExerciseGrid}>
            {data.plan.items.map(item => {
              const sideText =
                item.side === "both"
                  ? "ทั้งสองข้าง"
                  : item.side === "left"
                    ? "ข้างซ้าย"
                    : item.side === "right"
                      ? "ข้างขวา"
                      : "ไม่แยกข้าง";
              const totalDailySets = item.targetSets * item.sessionsPerDay * (item.side === "both" ? 2 : 1);
              const isAiReady =
                item.exercise.code === "seated-leg-raise" || item.exercise.code === "demo-knee-extension";
              return (
                <div key={item.id} className={clinicalStyles.templateExerciseTile}>
                  <div className={clinicalStyles.templateExerciseTileHead}>
                    <strong>{item.exercise.name}</strong>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "5px", flexWrap: "wrap" }}>
                      {isAiReady && (
                        <span className={clinicalStyles.aiReadyPill}>
                          <Sparkles size={11} aria-hidden="true" />
                          <span>AI พร้อม</span>
                        </span>
                      )}
                      <span className={clinicalStyles.sidePill}>{sideText}</span>
                    </div>
                  </div>
                  <p className={clinicalStyles.templateExerciseSpec}>
                    <span>{item.targetSets} เซต × {item.targetReps} ครั้ง</span>
                    <span aria-hidden="true">·</span>
                    <span>วันละ {item.sessionsPerDay} รอบ</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.schedule === "daily" ? "ทุกวัน" : `วัน ${item.weekdays.join(", ")}`}</span>
                    <span aria-hidden="true">·</span>
                    <strong>รวม {totalDailySets} เซต/วัน</strong>
                  </p>
                  {item.instructions?.trim() && (
                    <p className={clinicalStyles.templateExerciseNote}>{item.instructions.trim()}</p>
                  )}
                </div>
              );
            })}
          </div>
        ) : data.treatmentStatus === "ended" ? (
          <div className={clinicalStyles.emptyPanel}>
            <strong>ผู้ป่วยรายนี้สิ้นสุดการรักษาแล้ว</strong>
            <p>สามารถเลือกแผนมาตรฐานด้านล่างได้ทุกเมื่อหากต้องการกลับมาเริ่มการฟื้นฟูรอบใหม่</p>
          </div>
        ) : (
          <div className={clinicalStyles.emptyPanel}>
            <strong>ยังไม่มีแผนการฝึกที่เปิดใช้งาน</strong>
            <p>เลือกแผนมาตรฐานด้านล่างเพื่อมอบหมายแผนการฝึกให้ผู้ป่วยรายนี้</p>
          </div>
        )}
      </section>

      {/* Card 2: Per-Patient Angle Criteria */}
      {data.plan && <DoctorPlanCriteriaEditor patientId={profile.patient_id} items={data.plan.items} />}

      {/* Card 3: Assign / Switch Central Rehabilitation Template (Interactive Preview Cards) */}
      <section className={clinicalStyles.sectionCard} aria-labelledby="assign-plan-heading">
        <div className={clinicalStyles.sectionHead}>
          <div className={clinicalStyles.sectionTitleGroup}>
            <div className={clinicalStyles.sectionTitleRow}>
              <h2 id="assign-plan-heading">
                <ClipboardList size={19} aria-hidden="true" />
                <span>{data.treatmentStatus === "ended" ? "เริ่มแผนการฟื้นฟูใหม่" : "เปลี่ยน / มอบหมายแผนการฝึกกลาง"}</span>
              </h2>
              <span className={clinicalStyles.countPill}>{templates.length} แผนพร้อมใช้</span>
            </div>
            <p className={clinicalStyles.sectionSub}>
              เลือกแม่แบบแผนฟื้นฟูมาตรฐานเพื่อตรวจสอบรายการท่าและมอบหมายให้ผู้ป่วยรายนี้
            </p>
          </div>
        </div>

        <form onSubmit={event => { event.preventDefault(); write(true); }} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {templates.length === 0 ? (
            <div className={clinicalStyles.emptyPanel}>
              <strong>ยังไม่มีแผนการฝึกกลางในระบบ</strong>
              <p>สร้างแผนกลางได้ที่เมนู &ldquo;แผนกลาง&rdquo; เพื่อนำมามอบหมายให้ผู้ป่วย</p>
            </div>
          ) : (
            <div className={clinicalStyles.planTemplateGrid} role="radiogroup" aria-label="เลือกแผนการฝึกกลาง">
              {templates.map(template => {
                const isSelected = templateId === String(template.id);
                const isCurrent = data.plan?.templateId === template.id;
                const cleanName = template.name_th.replace(/^DEMO\s+/, "");
                const cleanDesc = template.description?.replace(/^สังเคราะห์ ไม่ใช่แผนรักษา\n/, "").trim();
                return (
                  <button
                    key={template.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={clinicalStyles.planTemplateOption}
                    data-selected={isSelected || undefined}
                    onClick={() => setTemplateId(String(template.id))}
                  >
                    <div className={clinicalStyles.planTemplateOptionHead}>
                      <strong>{cleanName}</strong>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "5px", flexShrink: 0 }}>
                        <span className={clinicalStyles.modulePill}>v.{template.version_number}</span>
                        {isCurrent && (
                          <span className={clinicalStyles.statePill} data-tone="emerald">
                            <Check size={11} strokeWidth={2.8} aria-hidden="true" />
                            <span>แผนปัจจุบัน</span>
                          </span>
                        )}
                      </div>
                    </div>
                    {cleanDesc && <p className={clinicalStyles.planTemplateDesc}>{cleanDesc}</p>}
                    <div className={clinicalStyles.planTemplateExList}>
                      {template.exercises.map(ex => (
                        <span key={ex.id} className={clinicalStyles.planTemplateExChip}>
                          {ex.exercise.name_th} ({ex.target_sets}×{ex.target_reps_per_set})
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className={clinicalStyles.planAssignFooter}>
            <p className={clinicalStyles.sectionSub} style={{ margin: 0 }}>
              หากผู้ป่วยมีรายการฝึกของวันนี้แล้ว แผนใหม่จะเริ่มมีผลในวันถัดไปโดยไม่แก้ไขผลเดิม
            </p>
            <button type="submit" className={clinicalStyles.primaryBtn} disabled={busy || !templateId}>
              <Save size={16} aria-hidden="true" />
              <span>{busy ? "กำลังบันทึก…" : "ใช้แผนนี้กับผู้ป่วย"}</span>
            </button>
          </div>
        </form>
      </section>

      {status && (
        <div className={clinicalStyles.chartNoteBanner} role="status">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{status}</span>
        </div>
      )}
      {!planOnly && <ResultsHistory sessions={data.sessions} base={`/doctor/patients/${profile.patient_id}`} />}

      <dialog
        ref={endDialogRef}
        className={clinicalStyles.confirmDialog}
        aria-labelledby="plan-end-treatment-title"
        onCancel={event => {
          event.preventDefault();
          if (!busy) setEndModalOpen(false);
        }}
        onClick={event => {
          if (event.target === endDialogRef.current && !busy) setEndModalOpen(false);
        }}
      >
        <header className={clinicalStyles.confirmDialogHeader} data-tone="gold">
          <div>
            <h2 id="plan-end-treatment-title">ยืนยันการสิ้นสุดการรักษา</h2>
            <p>ปิดแผนการฝึกปัจจุบันและนำออกจากรายการแจ้งเตือนติดตามผล</p>
          </div>
          <button
            type="button"
            className={clinicalStyles.dialogCloseBtn}
            aria-label="ปิดหน้าต่าง"
            disabled={busy}
            onClick={() => setEndModalOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className={clinicalStyles.confirmDialogBody}>
          <div className={clinicalStyles.confirmTargetCard}>
            <strong>{profile.full_name}</strong>
            <span>HN {profile.hn || "-"} {data.plan ? `· แผนปัจจุบัน: ${data.plan.name}` : ""}</span>
          </div>

          <div className={clinicalStyles.confirmInfoBox}>
            <Info size={16} aria-hidden="true" />
            <div>
              <p>
                เมื่อยืนยัน ผู้ป่วยรายนี้จะถูกเปลี่ยนสถานะเป็น <strong>สิ้นสุดการรักษา</strong> และจะไม่ถูกแจ้งเตือนในรายการ
                &ldquo;ขาดการฝึกเกิน 7 วัน&rdquo; โดยประวัติการฝึกเดิมยังคงอยู่ครบถ้วน
              </p>
            </div>
          </div>

          {endError && (
            <p className="error-text" role="alert" style={{ margin: 0 }}>
              {endError}
            </p>
          )}

          <div className={clinicalStyles.confirmDialogFooter}>
            <button
              type="button"
              className={clinicalStyles.secondaryBtn}
              disabled={busy}
              onClick={() => setEndModalOpen(false)}
            >
              ยกเลิก
            </button>
            <button
              type="button"
              className={clinicalStyles.goldSolidBtn}
              disabled={busy}
              onClick={confirmEndTreatment}
            >
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{busy ? "กำลังบันทึก…" : "ยืนยันสิ้นสุดการรักษา"}</span>
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
type Item = { exerciseId: number; side: string | null; sets: number; reps: number; frequency: number; schedule: string; weekdays: number[]; instructions: string };
export function DoctorTemplateEditor({ templates, catalog }: { templates: Templates; catalog: Catalog }) {
  const router = useRouter(); const [baseId, setBaseId] = useState<number | null>(null); const [name, setName] = useState(""); const [description, setDescription] = useState(""); const [items, setItems] = useState<Item[]>([]);
  const [requestId, setRequestId] = useState(""); const [busy, setBusy] = useState(false); const [uncertain, setUncertain] = useState(false); const [status, setStatus] = useState("");
  function edit(template?: Templates[number]) {
    setBaseId(template?.id ?? null); setName(template?.name_th.replace(/^DEMO /, "") || ""); setDescription(template?.description || "");
    setItems(template?.exercises.map(item => ({ exerciseId: item.exercise_id, side: item.selected_side, sets: item.target_sets, reps: item.target_reps_per_set, frequency: item.sessions_per_day, schedule: item.schedule_type, weekdays: item.weekdays.map(day => day.weekday), instructions: item.instructions || "" })) || []);
    setRequestId(newRequestId()); setStatus("");
  }
  function update(id: number, changes: Partial<Item>) { setItems(items.map(item => item.exerciseId === id ? { ...item, ...changes } : item)); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setUncertain(true); setStatus("");
    const identity = requestId || newRequestId(); setRequestId(identity);
    try { await submit("/api/doctor/templates", "POST", { requestId: identity, baseId, name, description, items }); setUncertain(false); setBaseId(null); setItems([]); setName(""); setDescription(""); setRequestId(""); setStatus("บันทึกเวอร์ชันแล้ว แผนผู้ป่วยเดิมไม่เปลี่ยน"); router.refresh(); }
    catch (error) { setStatus(`${error instanceof Error ? error.message : "เชื่อมต่อไม่ได้"} · ลองบันทึกคำขอเดิมอีกครั้ง`); } finally { setBusy(false); }
  }
  return <><PageHeading title="แผนกลาง" /><div className="exercise-list">{templates.map(template => <article className="exercise-row" key={template.id}><div><h2>{template.name_th} v{template.version_number}</h2>{template.exercises.map(item => <p key={item.id}>{item.exercise.name_th} · {item.target_sets} × {item.target_reps_per_set} · {item.sessions_per_day} รอบ/วัน</p>)}</div><button className="command" disabled={busy || uncertain} onClick={() => edit(template)}><Pencil size={18} />แก้ไขเป็นเวอร์ชันใหม่</button></article>)}</div>
    <button className="command" disabled={busy || uncertain} onClick={() => edit()}><Plus size={18} />แผนใหม่</button><form className="form-stack results-set" onSubmit={save}><h2>{baseId ? "แก้ไขแผน (สร้างเวอร์ชันใหม่)" : "สร้างแผนกลาง"}</h2><fieldset disabled={busy || uncertain}><label>ชื่อแผน<input required value={name} maxLength={145} onChange={event => setName(event.target.value)} /></label><label>รายละเอียด<textarea value={description} maxLength={5000} onChange={event => setDescription(event.target.value)} /></label>
    {catalog.map(exercise => { const item = items.find(row => row.exerciseId === exercise.id); return <section className="plan-exercise" key={exercise.id}><label><input type="checkbox" checked={!!item} onChange={event => setItems(event.target.checked ? [...items, { exerciseId: exercise.id, side: exercise.supports_side_selection ? "left" : null, sets: 1, reps: 1, frequency: 1, schedule: "daily", weekdays: [], instructions: "" }] : items.filter(row => row.exerciseId !== exercise.id))} />{exercise.name_th}</label>{item && <div className="form-grid">{([ ["sets", "เซต"], ["reps", "ครั้ง/เซต"], ["frequency", "รอบ/วัน"] ] as const).map(([key, label]) => <label key={key}>{label}<input type="number" min={1} max={32767} required value={item[key]} onChange={event => update(exercise.id, { [key]: Number(event.target.value) })} /></label>)}{exercise.supports_side_selection && <label>ข้าง<select value={item.side || ""} onChange={event => update(exercise.id, { side: event.target.value || null })}><option value="">เลือกก่อนฝึก</option><option value="left">ซ้าย</option><option value="right">ขวา</option></select></label>}<label>ตาราง<select value={item.schedule} onChange={event => update(exercise.id, { schedule: event.target.value })}><option value="daily">ทุกวัน</option><option value="weekly">เลือกวัน</option></select></label>{item.schedule === "weekly" && <fieldset><legend>วันฝึก</legend>{["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"].map((day, index) => <label key={day}><input type="checkbox" checked={item.weekdays.includes(index + 1)} onChange={event => update(exercise.id, { weekdays: event.target.checked ? [...item.weekdays, index + 1] : item.weekdays.filter(value => value !== index + 1) })} />{day}</label>)}</fieldset>}<label>คำแนะนำ<textarea value={item.instructions} maxLength={5000} onChange={event => update(exercise.id, { instructions: event.target.value })} /></label></div>}</section>; })}</fieldset>
    <button className="command primary" disabled={busy || !items.length}><Save size={18} />{busy ? "กำลังบันทึก" : uncertain ? "ลองบันทึกคำขอเดิม" : "บันทึกแผน"}</button>{uncertain && !busy && <button type="button" className="command" onClick={() => { setUncertain(false); setRequestId(newRequestId()); }}>แก้ข้อมูลเป็นคำขอใหม่</button>}{status && <p role="status" className="notice">{status}</p>}</form></>;
}
