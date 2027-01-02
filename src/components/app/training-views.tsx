"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Award, BookmarkCheck, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronUp, ClipboardList, Info, Save, Search, Sliders, Stethoscope, Target, TrendingUp, X } from "lucide-react";
import { accountRequest } from "@/lib/account-client";
import { dateInThailand } from "@/lib/birth-date";
import { dateLabel, type PatientProfile } from "@/lib/demo-data";
import { trainingHref, type DailyTraining, type DailyTrainingItem, type PatientTrainingPlan, type TrainingHistory, type TrainingItem, type TrainingTemplate } from "@/lib/training-types";
import { EmptyState } from "./shell";
import { ExerciseGuidePage } from "./knee-exercise-guide";
import { isMockPlan } from "@/lib/mock-plan";
import { MockBadge } from "../ui/mock-badge";
import { ExerciseMedia } from "../ui/exercise-media";
import "./patient-home.css";
import "./patient-exercises.css";
import "./patient-plan.css";

const weekdays = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
const sides: Record<string, string> = { left: "ขาซ้าย", right: "ขาขวา", both: "ทั้งสองข้าง", none: "ไม่แยกข้าง" };
function dailySetsForItem(item: TrainingItem) {
  return item.targetSets * item.sessionsPerDay * (item.side === "both" ? 2 : 1);
}
function planTotalDailySets(items: TrainingItem[]) {
  return items.reduce((sum, item) => sum + dailySetsForItem(item), 0);
}
function itemPrescriptionLine(item: TrainingItem) {
  const totalDaily = dailySetsForItem(item);
  const perSide = item.targetSets * item.sessionsPerDay;
  const setsText = item.side === "both" ? `${totalDaily} เซต/วัน (ข้างละ ${perSide})` : `${totalDaily} เซต/วัน`;
  return `${setsText} · ${item.targetReps} ครั้ง/เซต`;
}
function schedule(item: TrainingItem) {
  return item.schedule === "weekly" ? item.weekdays.map(day => weekdays[day - 1]).join(" / ") : "ทุกวัน";
}
function SnapshotNotice({ today }: { today: DailyTraining }) {
  const future = today.activePlan?.startsAt && dateInThailand(new Date(today.activePlan.startsAt)) > today.date;
  if (!today.snapshotFromPreviousPlan && !future) return null;
  return (
    <p className="notice" role="status">
      <span className="notice-badge" aria-hidden="true">
        <Info size={17} strokeWidth={2.2} />
      </span>
      <span>
        <strong>เลือกแผนใหม่แล้ว</strong> · เป้าหมายของวันนี้คงเดิม แผนใหม่เริ่มใช้วันถัดไป
      </span>
    </p>
  );
}
export function TrainingCards({ today }: { today: DailyTraining }) {
  if (!today.items.length) {
    return (
      <section className="ex-empty-card" aria-label="ยังไม่มีรายการฝึกวันนี้">
        <span className="ex-empty-icon" aria-hidden="true">
          <ClipboardList size={26} strokeWidth={2} />
        </span>
        <h2>ยังไม่มีรายการฝึกวันนี้</h2>
        <p>เลือกแผนการฝึกที่แพทย์หรือนักกายภาพบำบัดแนะนำ เพื่อเริ่มต้นรายการฝึกประจำวันของคุณ</p>
        <Link className="ex-cta-primary" href="/patient/plan">
          <span>เลือกแผนการฝึก</span>
          <span className="ex-cta-arrow" aria-hidden="true">
            <ArrowRight size={18} strokeWidth={2.25} />
          </span>
        </Link>
      </section>
    );
  }

  const single = today.items.length === 1;

  return (
    <div className="ex-grid" data-single={single}>
      {today.items.map(item => {
        const doneSets = item.completedSets ?? item.savedSets;
        const progressSets = item.progressSets ?? Math.min(item.savedSets, item.targetSets);
        const pct = item.targetSets > 0 ? Math.min(100, Math.round((progressSets / item.targetSets) * 100)) : 0;
        const showSegments = item.targetSets > 1 && item.targetSets <= 12;
        const isCompleted = item.status === "completed";
        const sidePillLabel =
          item.side === "both" ? "ทั้งสองข้าง" : item.side === "left" ? "ขาซ้าย" : item.side === "right" ? "ขาขวา" : null;
        const statusLabel = isCompleted ? "ครบเป้าแล้ว" : item.status === "in_progress" ? "กำลังฝึก" : "ยังไม่เริ่ม";

        return (
          <article className="ex-card" data-complete={isCompleted} key={item.id}>
            <div className="ex-card-body">
              <ExerciseMedia mediaKey={item.exercise.mediaKey} name={item.exercise.name} variant="card" />

              <div className="ex-card-top">
                <div className="ex-meta-pills">
                  <span className="ex-module-pill">หมวด {item.exercise.module}</span>
                  {sidePillLabel && <span className="ex-side-pill">{sidePillLabel}</span>}
                </div>
                <span className="ex-status-pill" data-status={item.status}>
                  {isCompleted ? <CheckCircle2 size={14} aria-hidden="true" /> : <span className="ex-status-dot" aria-hidden="true" />}
                  {statusLabel}
                </span>
              </div>

              <div className={isCompleted ? "ex-title-wrap" : undefined}>
                <div className="ex-card-heading">
                  <div className="ex-name-row">
                    <h2>{item.exercise.name}</h2>
                    <Link
                      className="ex-info-icon-btn"
                      href={trainingHref(item, "guide")}
                      aria-label={`ดูรายละเอียดท่าฝึก ${item.exercise.name}`}
                      title="ดูรายละเอียดท่าฝึก"
                    >
                      <Info size={16} strokeWidth={2.2} aria-hidden="true" />
                    </Link>
                  </div>
                  {item.exercise.moduleName && <p className="ex-card-module-name">{item.exercise.moduleName}</p>}
                  <p className="ex-card-spec">
                    เป้าหมาย {item.targetSets} เซต · {item.targetReps} ครั้งต่อเซต
                  </p>
                </div>
                {isCompleted && (
                  <span className="ex-gold-seal" aria-hidden="true">
                    <Check size={22} strokeWidth={3} />
                  </span>
                )}
              </div>

              <div className="ex-progress-box">
                <div className="ex-progress-head">
                  <span>{isCompleted ? "ทำครบเป้าหมายวันนี้แล้ว" : "ความคืบหน้าวันนี้"}</span>
                  <span className="ex-progress-numbers">
                    <strong>{doneSets} / {item.targetSets} เซต</strong>
                    <span className="ex-progress-pct">{pct}%</span>
                  </span>
                </div>

                {showSegments ? (
                  <div className="ex-segments" role="progressbar" aria-label={`ความก้าวหน้า ${item.exercise.name}`} aria-valuemin={0} aria-valuemax={item.targetSets} aria-valuenow={Math.min(doneSets, item.targetSets)}>
                    {Array.from({ length: item.targetSets }, (_, index) => {
                      const filled = index < Math.floor(progressSets);
                      const partial = !filled && index < progressSets;
                      return <span key={index} className={`ex-segment ${filled ? "is-filled" : partial ? "is-partial" : ""}`} aria-hidden="true" />;
                    })}
                  </div>
                ) : (
                  <div className="ex-linear-track" role="progressbar" aria-label={`ความก้าวหน้า ${item.exercise.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                    <span className="ex-linear-fill" style={{ width: `${pct}%` }} />
                  </div>
                )}

                {item.sideProgress && (
                  <div className="ex-sides-grid">
                    {(["left", "right"] as const).map(sideKey => {
                      const sideStats = item.sideProgress![sideKey];
                      const sideDone = sideStats.completed >= sideStats.target;
                      const sidePct = sideStats.target > 0 ? Math.min(100, Math.round((sideStats.completed / sideStats.target) * 100)) : 0;
                      return (
                        <div className="ex-side-tile" data-done={sideDone} key={sideKey}>
                          <div className="ex-side-tile-head">
                            <span className="ex-side-label">
                              {sideDone && <Check size={13} strokeWidth={2.5} aria-hidden="true" />}
                              {sideKey === "left" ? "ขาซ้าย" : "ขาขวา"}
                            </span>
                            <span className="ex-side-value">{sideStats.completed} / {sideStats.target} เซต</span>
                          </div>
                          <div className="ex-side-bar" aria-hidden="true">
                            <span style={{ width: `${sidePct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {item.savedSets > doneSets && (
                  <p className="ex-saved-note">บันทึกผลแล้วทั้งหมด {item.savedSets} เซต (กลับมาทำต่อให้ครบได้)</p>
                )}
              </div>
            </div>

            {(item.canStart || item.savedSets > 0) && (
              <div className="ex-card-actions">
                {item.canStart && (
                  <Link className="ex-cta-primary" href={trainingHref(item, "camera")}>
                    <span>{item.status === "in_progress" ? "ฝึกต่อ" : "เริ่มฝึกท่านี้"}</span>
                    <span className="ex-cta-arrow" aria-hidden="true">
                      <ArrowRight size={18} strokeWidth={2.25} />
                    </span>
                  </Link>
                )}
                {item.savedSets > 0 && (
                  <Link className="ex-result-link" href={`/patient/progress/exercises/${item.id}?date=${today.date}#progress-results`}>
                    <span>ดูผลวันนี้</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
export function TrainingExercises({ today }: { patient?: PatientProfile; today: DailyTraining }) {
  const completedCount = today.items.filter(item => item.status === "completed").length;
  const completedSets = today.items.reduce((sum, item) => sum + (item.completedSets ?? item.savedSets), 0);
  const remainingSets = Math.max(
    0,
    today.totalSets - today.items.reduce((sum, item) => sum + (item.completedSets ?? Math.min(item.savedSets, item.targetSets)), 0),
  );

  return (
    <div className="patient-exercises">
      <header className="ex-header">
        <div className="ex-header-main">
          <h1>ท่าฝึกวันนี้</h1>
          <span className="ex-date-pill">
            <CalendarDays size={14} aria-hidden="true" />
            <span>วันนี้ · {dateLabel(today.date)}</span>
          </span>
        </div>
        <Link className="ex-manage-btn" href="/patient/plan">
          <Sliders size={15} aria-hidden="true" />
          <span>จัดการแผน</span>
        </Link>
      </header>

      <SnapshotNotice today={today} />

      {today.items.length > 0 && (
        <section className="ex-summary-card" aria-label="สรุปแผนการฝึกวันนี้">
          <div className="ex-summary-left">
            {today.activePlan && (
              <Link
                href="/patient/plan"
                className="ex-plan-link"
                title={`แผนการฝึก: ${today.activePlan.name} · คลิกเพื่อดูรายละเอียดแผน`}
              >
                <ClipboardList size={14} aria-hidden="true" />
                <span>แผน: {today.activePlan.name}</span>
              </Link>
            )}
            <p className="ex-summary-stats">
              <span><strong>{completedSets} / {today.totalSets}</strong> เซตที่ครบ</span>
              <span className="ex-summary-dot" aria-hidden="true">·</span>
              <span><strong>{completedCount} / {today.items.length}</strong> ท่าฝึก</span>
              <span className="ex-summary-dot" aria-hidden="true">·</span>
              <span>{remainingSets > 0 ? <>เหลือ <strong>{remainingSets}</strong> เซต</> : <strong>ครบตามแผนแล้ว</strong>}</span>
            </p>
          </div>

          <div className="ex-summary-right">
            <div className="ex-summary-progress-head">
              <span className="ex-summary-progress-label">ความคืบหน้ารวม</span>
              <strong className="ex-summary-pct">{today.percent}%</strong>
            </div>
            <div
              className="ex-linear-track"
              role="progressbar"
              aria-label="ความก้าวหน้ารวมวันนี้"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={today.percent}
            >
              <span className="ex-linear-fill" style={{ width: `${today.percent}%` }} />
            </div>
          </div>
        </section>
      )}

      <TrainingCards today={today} />
    </div>
  );
}
export function TrainingHome({ patient, today, history }: { patient: PatientProfile; today: DailyTraining; history: TrainingHistory }) {
  const next = today.items.find(item => item.canStart && item.status !== "completed");
  const completed = today.items.filter(item => item.status === "completed").length;
  const completedSets = today.items.reduce((sum, item) => sum + (item.completedSets ?? item.savedSets), 0);
  const remainingSets = Math.max(
    0,
    today.totalSets - today.items.reduce((sum, item) => sum + (item.completedSets ?? Math.min(item.savedSets, item.targetSets)), 0),
  );
  const allCompleted = today.items.length > 0 && completed === today.items.length;
  const activeWeekDays = history.week.filter(day => day.count > 0).length;
  const totalWeekSets = history.week.reduce((sum, day) => sum + day.count, 0);
  const { weekReps, weekCorrect, totalRecordedDays, totalSavedSets } = history.summary;
  const weekAccuracy = weekReps > 0 ? Math.round((weekCorrect / weekReps) * 100) : null;
  let streakDays = 0;
  const streakStart = history.week.length > 0 && history.week[history.week.length - 1].count === 0
    ? history.week.length - 2
    : history.week.length - 1;
  for (let i = streakStart; i >= 0; i--) {
    if (history.week[i].count > 0) streakDays++;
    else break;
  }

  return (
    <div className="patient-home">
      <header className="home-header">
        <div className="home-greeting">
          <h1>สวัสดี, {patient.full_name}</h1>
        </div>
      </header>

      <SnapshotNotice today={today} />

      <div className="home-bento-grid">
        {/* Primary focal card: Next exercise / Onboarding / Completed */}
        <section
          className={`home-card home-next-card ${next ? "home-next-card--actionable" : allCompleted ? "home-next-card--done" : "home-next-card--empty"}`}
          data-has-media={next ? "true" : undefined}
          aria-label="กิจกรรมแนะนำวันนี้"
        >
          <div className="home-next-layout">
            <div className="home-next-content">
              <div className="home-next-top">
                <div className="home-next-badges">
                  <span className="home-status-pill">
                    {allCompleted && <CheckCircle2 size={15} aria-hidden="true" />}
                    {next ? "ท่าฝึกถัดไป" : allCompleted ? "ฝึกครบตามแผนแล้ว" : today.items.length ? "แผนวันนี้" : "เริ่มต้นใช้งาน"}
                  </span>
                  {today.activePlan && (
                    <Link
                      href="/patient/exercises"
                      className="home-plan-chip"
                      title={`แผนการฝึก: ${today.activePlan.name} · คลิกเพื่อดูรายละเอียดแผน`}
                    >
                      <ClipboardList size={14} aria-hidden="true" />
                      <span>{today.activePlan.name}</span>
                    </Link>
                  )}
                </div>

                <div className="home-next-main-copy">
                  <div className="home-next-title-row">
                    <h2>
                      {next?.exercise.name
                        || (allCompleted
                          ? "บันทึกครบตามแผนของวันนี้แล้ว"
                          : today.items.length
                            ? "รายการฝึกยังไม่พร้อมเริ่ม"
                            : "ยังไม่มีแผนการฝึกสำหรับวันนี้")}
                    </h2>
                    {next && (
                      <Link
                        className="home-info-icon-btn"
                        href={trainingHref(next, "guide")}
                        aria-label={`ดูรายละเอียดท่าฝึก ${next.exercise.name}`}
                        title="ดูรายละเอียดท่าฝึก"
                      >
                        <Info size={17} strokeWidth={2.2} aria-hidden="true" />
                      </Link>
                    )}
                  </div>

                  <p className="home-next-detail">
                    {next
                      ? `เซตที่ ${(next.completedSets ?? next.savedSets) + 1} จาก ${next.targetSets} · ${next.targetReps} ครั้งต่อเซต`
                      : allCompleted
                        ? `ครบทั้งหมด ${completed} ท่า (${completedSets} เซต) ยอดเยี่ยมมาก`
                        : today.items.length
                          ? "ตรวจสอบรายการฝึกของคุณในหน้าแผนการฝึก"
                          : "เลือกแผนการฝึกที่แพทย์หรือนักกายภาพแนะนำเพื่อเริ่มฝึกประจำวัน"}
                  </p>
                </div>
              </div>

              <div className="home-next-actions">
                {next ? (
                  <>
                    <Link className="home-cta-primary" href={trainingHref(next, "camera")}>
                      <span>เริ่มฝึกท่านี้</span>
                      <span className="home-cta-arrow" aria-hidden="true">
                        <ArrowRight size={18} strokeWidth={2.25} />
                      </span>
                    </Link>
                    {today.items.length > 1 && (
                      <Link className="home-cta-ghost" href="/patient/progress#daily-exercises-heading">
                        ดูทั้งหมด ({today.items.length} ท่า)
                      </Link>
                    )}
                  </>
                ) : allCompleted ? (
                  <Link className="command primary" href="/patient/progress">
                    ดูความก้าวหน้า <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                ) : (
                  <Link className="command primary" href="/patient/plan">
                    เลือกแผนการฝึก <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                )}
              </div>
            </div>

            {next && (
              <div className="home-next-media">
                <ExerciseMedia mediaKey={next.exercise.mediaKey} name={next.exercise.name} variant="hero" />
              </div>
            )}
          </div>
        </section>

        {/* Secondary hero card: Progress in a nutshell bridging directly to /patient/progress */}
        <section className="home-card home-progress-card" data-complete={allCompleted || undefined} aria-label="สรุปการฝึกวันนี้">
          <div className="home-progress-top">
            <div className="home-progress-title-row">
              <div className="home-progress-heading">
                <span className="home-progress-emblem" data-complete={allCompleted || undefined} aria-hidden="true">
                  {allCompleted ? <Check size={18} strokeWidth={2.8} /> : <TrendingUp size={18} strokeWidth={2.2} />}
                </span>
                <h2>ความก้าวหน้าโดยสรุป</h2>
              </div>
              <Link className="home-progress-link" href="/patient/progress">
                <span>ดูความก้าวหน้า</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>

            <div className="home-progress-meter">
              <div className="home-progress-head">
                <div className="home-progress-label">
                  <span>
                    {allCompleted
                      ? `ครบทั้ง ${today.items.length} ท่าตามแผนวันนี้แล้ว`
                      : today.items.length > 0
                        ? `เป้าหมายวันนี้ · เหลือ ${remainingSets} เซต`
                        : "ยังไม่มีเป้าหมายวันนี้"}
                  </span>
                  {allCompleted && <span className="home-progress-done-tag">ครบเป้าหมาย</span>}
                </div>
                <strong className="home-progress-pct">{today.percent}%</strong>
              </div>

              <div
                className="home-progress-bar"
                role="progressbar"
                aria-label="ความก้าวหน้ารายวัน"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={today.percent}
              >
                <span
                  className="home-progress-fill"
                  style={{ width: `${today.percent}%` }}
                />
              </div>
            </div>
          </div>

          <dl className="home-kpis">
            <div
              className="home-kpi-tile"
              data-tone={allCompleted ? "gold" : completedSets > 0 ? "blue" : "emerald"}
            >
              <dt>
                <span className="home-kpi-icon" aria-hidden="true">
                  {allCompleted ? <Check size={13} strokeWidth={2.8} /> : <Target size={13} strokeWidth={2.2} />}
                </span>
                <span>แผนวันนี้</span>
              </dt>
              <dd>{completedSets}<span> / {today.totalSets} เซต</span></dd>
              <span className="home-kpi-sub">{completed} / {today.items.length} ท่าครบ</span>
            </div>

            <div
              className="home-kpi-tile"
              data-tone={weekAccuracy !== null && weekAccuracy >= 80 ? "emerald" : "neutral"}
            >
              <dt>
                <span className="home-kpi-icon" aria-hidden="true">
                  <CheckCircle2 size={13} strokeWidth={2.2} />
                </span>
                <span>ความถูกต้อง</span>
              </dt>
              <dd>{weekAccuracy !== null ? `${weekAccuracy}%` : "—"}</dd>
              <span className="home-kpi-sub">
                {weekReps > 0 ? `7 วัน · ${weekCorrect}/${weekReps} ครั้ง` : "รอผลบันทึก"}
              </span>
            </div>

            <div
              className="home-kpi-tile"
              data-tone={totalRecordedDays > 0 ? "blue" : "neutral"}
            >
              <dt>
                <span className="home-kpi-icon" aria-hidden="true">
                  <Award size={13} strokeWidth={2.2} />
                </span>
                <span>ผลสะสม</span>
              </dt>
              <dd>{totalRecordedDays}<span> วัน</span></dd>
              <span className="home-kpi-sub">
                {totalSavedSets > 0 ? `รวม ${totalSavedSets} เซต` : "เริ่มบันทึกวันนี้"}
              </span>
            </div>
          </dl>
        </section>

        {/* Row 2 left: 7-day consistency & streak card */}
        <section className="home-card home-week-card" aria-label="ประวัติ 7 วันที่ผ่านมา">
          <div className="home-card-head home-week-head">
            <div className="home-card-title">
              <CalendarDays size={18} className="home-week-icon" aria-hidden="true" />
              <h2>การฝึก 7 วันล่าสุด</h2>
            </div>
            <span className="home-week-date-pill">วันนี้ · {dateLabel(today.date)}</span>
          </div>

          <div className="home-streak-banner" data-active={streakDays > 0}>
            <div className="home-streak-flame" aria-hidden="true">
              <svg viewBox="0 0 64 68" fill="none">
                <defs>
                  <linearGradient id="homeStreakFlameGrad" x1="32" y1="4" x2="32" y2="64" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor={streakDays > 0 ? "#fbbf24" : "#cbd5d0"} />
                    <stop offset="55%" stopColor={streakDays > 0 ? "#f97316" : "#b2c2ba"} />
                    <stop offset="100%" stopColor={streakDays > 0 ? "#ea580c" : "#96aba0"} />
                  </linearGradient>
                </defs>
                <path
                  d="M34.5 5C34.5 5 46 15.5 46 27.5C46 29.8 45.4 31.9 44.5 33.7C47.8 31.4 50 27.4 50 23C55.2 28.4 58 35.1 58 42.2C58 55.6 46.6 64 32 64C17.4 64 6 55.6 6 42.2C6 31.4 13.4 22.8 18.8 17.5C18.4 21.3 20.1 24.7 22.4 26.8C22.2 18.6 27.1 10.6 34.5 5Z"
                  fill="url(#homeStreakFlameGrad)"
                />
              </svg>
              <span className="home-streak-num">{streakDays}</span>
            </div>
            <div className="home-streak-copy">
              <strong>{streakDays > 0 ? `ฝึกต่อเนื่อง ${streakDays} วันติดกัน!` : "เริ่มสร้างสถิติต่อเนื่องวันนี้"}</strong>
              <span>ฝึกแล้ว {activeWeekDays} / 7 วัน · รวมทั้งหมด {totalWeekSets} เซต</span>
            </div>
          </div>

          <div className="home-week-strip">
            {history.week.map(day => {
              const date = new Date(`${day.date}T00:00:00Z`);
              const hasResults = day.count > 0;
              const isToday = day.date === today.date;
              return (
                <Link
                  key={day.date}
                  href={`/patient/progress?date=${day.date}`}
                  className="home-week-day"
                  data-has-results={hasResults}
                  data-today={isToday}
                  aria-label={`ดูความก้าวหน้าวันที่ ${dateLabel(day.date)} (${day.count} เซต)`}
                  title={`ดูความก้าวหน้าวันที่ ${dateLabel(day.date)}`}
                >
                  <span className="home-week-weekday">{isToday ? "วันนี้" : ["อา.", ...weekdays.slice(0, 6)][date.getUTCDay()]}</span>
                  <span className="home-week-circle">
                    <span>{date.getUTCDate()}</span>
                  </span>
                  <span className="home-week-count">{hasResults ? `${day.count} เซต` : "–"}</span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Row 2 right: Recent saved sets */}
        <section className="home-card home-recent-card" aria-label="ผลการฝึกล่าสุด">
          <div className="home-card-head">
            <h2>ผลการฝึกล่าสุด</h2>
            {history.recent.length > 0 && (
              <Link className="home-text-link" href="/patient/progress">
                ดูทั้งหมด <ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          </div>
          {!history.recent.length ? (
            <div className="home-recent-empty-wrap">
              <p className="home-recent-empty">ยังไม่มีเซตที่บันทึกใน 7 วันที่ผ่านมา</p>
              <span className="home-recent-empty-sub">เมื่อบันทึกผลฝึกครั้งแรก รายการล่าสุดจะแสดงที่นี่</span>
            </div>
          ) : (
            <ul className="home-recent-list">
              {history.recent.map(set => {
                const hitTarget = set.reps >= set.targetReps;
                const sideText = set.side === "left" ? "ขาซ้าย" : set.side === "right" ? "ขาขวา" : null;
                return (
                  <li key={set.id}>
                    <Link
                      href={`/patient/progress/exercises/${set.dailyId}?date=${set.date}#progress-results`}
                      className="home-recent-row"
                      data-complete={hitTarget}
                    >
                      <span className="home-recent-badge" data-complete={hitTarget} aria-hidden="true">
                        {hitTarget ? <CheckCircle2 size={20} strokeWidth={2.2} /> : <BookmarkCheck size={20} strokeWidth={2.1} />}
                      </span>
                      <div className="home-recent-main">
                        <div className="home-recent-title-row">
                          <strong>{set.exercise}</strong>
                          {sideText && <span className="home-recent-side">{sideText}</span>}
                        </div>
                        <span>
                          {dateLabel(set.date)}
                          {set.seconds !== null ? ` · ${set.seconds} วินาที` : ""}
                        </span>
                      </div>
                      <div className="home-recent-right">
                        <span className="home-recent-reps">{set.reps} / {set.targetReps} ครั้ง</span>
                        <span className="home-recent-status" data-complete={hitTarget}>
                          {hitTarget ? "ครบเป้า" : "บันทึกแล้ว"}
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
export function TrainingPlanSelection({ templates, activePlan, today, demo = false, isRootTab = false }: { templates: TrainingTemplate[]; activePlan: PatientTrainingPlan | null; today?: DailyTraining; demo?: boolean; isRootTab?: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<number | null>(null);
  const [showActiveExercises, setShowActiveExercises] = useState(true);
  // Keep the editing draft as text: Number("") would force a zero on deletion.
  const [sets, setSets] = useState("1"); const [reps, setReps] = useState("5"); const [side, setSide] = useState<"left" | "right">("left");
  const [query, setQuery] = useState(""); const [pending, setPending] = useState(false); const [error, setError] = useState("");
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const confirmTitleId = useId();

  function exerciseGuideHref(code: string, preview = false) {
    if (preview) return `/patient/exercises/${encodeURIComponent(code)}/guide?preview=1`;
    const daily = today?.items.find(item => item.exercise.code === code);
    return daily ? trainingHref(daily, "guide") : `/patient/exercises/${encodeURIComponent(code)}/guide`;
  }

  function exerciseResultHref(code: string) {
    const daily = today?.items.find(item => item.exercise.code === code);
    if (daily && today && daily.savedSets > 0) {
      return `/patient/progress/exercises/${daily.id}?date=${today.date}#progress-results`;
    }
    return null;
  }

  // Avoid duplicating the active plan in the selectable list unless it's a configurable mock camera-test plan.
  const selectableTemplates = templates.filter(
    template => template.id !== activePlan?.templateId || isMockPlan(template.code),
  );
  const showSearch = selectableTemplates.length > 4;
  const search = query.trim().toLowerCase();
  const visible = selectableTemplates.filter(template =>
    !search || `${template.name} ${template.description ?? ""} ${template.items.map(item => item.exercise.name).join(" ")}`.toLowerCase().includes(search),
  );
  const selectedTemplate = selectableTemplates.find(template => template.id === selected) ?? null;
  const selectedIsMock = Boolean(selectedTemplate && isMockPlan(selectedTemplate.code));

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (selectedTemplate && !dialog.open) {
      dialog.showModal();
    } else if (!selectedTemplate && dialog.open) {
      dialog.close();
    }
  }, [selectedTemplate]);

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      dialog.returnValue = "";
      if (!pending) {
        setSelected(null);
        setError("");
      }
    };
    const onCancel = (event: Event) => {
      if (pending) event.preventDefault();
    };
    dialog.addEventListener("close", onClose);
    dialog.addEventListener("cancel", onCancel);
    return () => {
      dialog.removeEventListener("close", onClose);
      dialog.removeEventListener("cancel", onCancel);
    };
  }, [pending]);

  function closeConfirmModal() {
    if (pending) return;
    setSelected(null);
    setError("");
    if (confirmDialogRef.current?.open) {
      confirmDialogRef.current.close();
    }
  }

  function isOutsideConfirmDialog(e: React.PointerEvent<HTMLDialogElement>) {
    const dialog = confirmDialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
  }

  async function select() {
    if (!selected || pending) return;
    const mock = isMockPlan(selectableTemplates.find(template => template.id === selected)?.code);
    const targetSets = Number(sets), targetReps = Number(reps);
    if (mock && (!sets.trim() || !Number.isInteger(targetSets) || targetSets < 1 || targetSets > 20)) {
      setError("กรุณาระบุจำนวนเซตเป็นจำนวนเต็มตั้งแต่ 1–20"); return;
    }
    if (mock && (!reps.trim() || !Number.isInteger(targetReps) || targetReps < 1 || targetReps > 100)) {
      setError("กรุณาระบุครั้งต่อเซตเป็นจำนวนเต็มตั้งแต่ 1–100"); return;
    }
    setPending(true); setError("");
    try {
      await accountRequest("/api/patient/training/plan", { templateId: selected, ...(mock ? { cameraTest: { sets: targetSets, reps: targetReps, side } } : {}) });
      if (confirmDialogRef.current?.open) confirmDialogRef.current.close();
      setSelected(null);
      router.push("/patient");
      router.refresh();
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "กรุณาลองใหม่"); }
    finally { setPending(false); }
  }

  const activePlanTitle = activePlan
    ? (activePlan.name.startsWith("PLAN-HN-") || activePlan.name.startsWith("MP-") ? "แผนฟื้นฟูประจำตัวของคุณ" : activePlan.name)
    : "";

  return (
    <div className="patient-plan">
      <header className="plan-header">
        {!isRootTab && (
          <Link className="plan-back-link" href="/patient">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>กลับหน้าหลัก</span>
          </Link>
        )}
        <div className="plan-header-copy">
          <h1>แผนการฝึกของคุณ</h1>
          <p>
            {activePlan
              ? "ตรวจสอบรายการท่าฝึกของแผนปัจจุบัน หรือเปลี่ยนเป็นแผนที่แพทย์แนะนำ (หากเปลี่ยนระหว่างวัน แผนใหม่จะเริ่มใช้วันพรุ่งนี้)"
              : "เลือกแผนการฝึกที่แพทย์หรือนักกายภาพบำบัดแนะนำ เพื่อเริ่มต้นรายการฝึกประจำวัน"}
          </p>
        </div>
      </header>

      {demo && (
        <div className="plan-demo-note" role="status">
          <Info size={18} aria-hidden="true" />
          <div>
            <strong>โหมดทดสอบระบบ (Demo)</strong>
            <p>แผนสังเคราะห์สำหรับทดลองระบบ MoRe ไม่ใช่แผนรักษาจริงที่แพทย์ยืนยัน</p>
          </div>
        </div>
      )}

      {activePlan && (
        <section className="plan-active-box" aria-label="แผนการฝึกที่กำลังใช้งาน">
          <div className="plan-active-bar">
            <div className="plan-active-bar-copy">
              <div className="plan-active-badges">
                <span className="plan-active-pill">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>กำลังใช้งานอยู่</span>
                </span>
                {isMockPlan(activePlan.templateCode) && <MockBadge />}
              </div>
              <h2>{activePlanTitle}</h2>
              {isMockPlan(activePlan.templateCode) ? (
                <p className="plan-active-mock-note">ข้อมูลทดสอบกล้องและระบบ ไม่ใช่แผนรักษาจากแพทย์</p>
              ) : activePlan.description ? (
                <p className="plan-active-sub">{activePlan.description}</p>
              ) : null}
            </div>

            <div className="plan-active-right">
              <div className="plan-active-stats">
                <div className="plan-stat-chip">
                  <strong>{activePlan.items.length}</strong>
                  <span>ท่าฝึก</span>
                </div>
                <div className="plan-stat-chip">
                  <strong>{planTotalDailySets(activePlan.items)}</strong>
                  <span>เซต / วัน</span>
                </div>
              </div>

              <button
                type="button"
                className="plan-active-toggle"
                aria-expanded={showActiveExercises}
                aria-controls="active-plan-exercises"
                onClick={() => setShowActiveExercises(v => !v)}
              >
                <span>{showActiveExercises ? "ซ่อนรายการท่าฝึก" : `แสดงรายการท่าฝึก (${activePlan.items.length} ท่า)`}</span>
                {showActiveExercises ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
              </button>
            </div>
          </div>

          {showActiveExercises && (
            <div id="active-plan-exercises" className="plan-active-body">
              <div className="plan-ex-grid" data-single={activePlan.items.length === 1}>
                {activePlan.items.map(item => {
                  const sideTag = item.side && item.side !== "none" ? sides[item.side] : null;
                  const resultHref = exerciseResultHref(item.exercise.code);
                  return (
                    <article className="plan-ex-card" key={item.id}>
                      <div className="plan-ex-cover">
                        <ExerciseMedia mediaKey={item.exercise.mediaKey} name={item.exercise.name} variant="card" />
                      </div>
                      <div className="plan-ex-body">
                        <div className="plan-ex-pills">
                          <span className="plan-module-pill">หมวด {item.exercise.module}</span>
                          {sideTag && <span className="plan-side-pill">{sideTag}</span>}
                        </div>

                        <div className="plan-ex-title-block">
                          <div className="plan-ex-title-wrap">
                            <h3 className="plan-ex-name">{item.exercise.name}</h3>
                            <Link
                              className="plan-info-icon-btn"
                              href={exerciseGuideHref(item.exercise.code)}
                              aria-label={`ดูรายละเอียดท่าฝึก ${item.exercise.name}`}
                              title="ดูรายละเอียดและวิธีฝึก"
                            >
                              <Info size={15} strokeWidth={2.2} aria-hidden="true" />
                            </Link>
                          </div>
                          {item.exercise.moduleName && (
                            <p className="plan-ex-module-desc">{item.exercise.moduleName}</p>
                          )}
                        </div>

                        <p className="plan-ex-rx">
                          {itemPrescriptionLine(item)} <span>· {schedule(item)}</span>
                        </p>

                        {item.instructions && (
                          <div className="plan-doctor-note">
                            <span className="plan-doctor-note-label">
                              <Stethoscope size={14} strokeWidth={2.2} aria-hidden="true" />
                              <span>คำแนะนำจากแพทย์ / นักกายภาพ</span>
                            </span>
                            <p>{item.instructions}</p>
                          </div>
                        )}

                        <div className="plan-ex-footer">
                          <Link className="plan-ex-guide-link" href={exerciseGuideHref(item.exercise.code)}>
                            <span>ดูรายละเอียดและวิธีฝึก</span>
                            <ArrowRight size={14} aria-hidden="true" />
                          </Link>
                          {resultHref && (
                            <Link className="plan-ex-detail-link" href={resultHref}>
                              <span>ดูผลวันนี้</span>
                              <ArrowRight size={14} aria-hidden="true" />
                            </Link>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="plan-alt-section" aria-label={activePlan ? "แผนอื่นที่เลือกได้" : "แผนการฝึกที่มีให้เลือก"}>
        <div className="plan-alt-head">
          <h2>{activePlan ? "เปลี่ยนเป็นแผนอื่น" : "แผนการฝึกที่มีให้เลือก"}</h2>
          {selectableTemplates.length > 0 && (
            <span className="plan-alt-count">{selectableTemplates.length} แผน</span>
          )}
        </div>

        {showSearch && (
          <div className="plan-search-box">
            <Search size={18} className="plan-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="plan-search-field"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="ค้นหาชื่อแผน หรือชื่อท่าฝึก..."
              suppressHydrationWarning
            />
            {query && (
              <button
                type="button"
                className="plan-search-clear"
                onClick={() => setQuery("")}
                aria-label="ล้างคำค้นหา"
              >
                <X size={16} />
              </button>
            )}
          </div>
        )}

        {!templates.length ? (
          <EmptyState title="ยังไม่มีแผนการฝึกที่พร้อมให้เลือก">
            <p>กรุณาติดต่อแพทย์หรือนักกายภาพบำบัดเพื่อจัดแผนฝึกให้คุณ</p>
          </EmptyState>
        ) : !selectableTemplates.length ? (
          <p className="plan-single-note">
            ขณะนี้คุณกำลังใช้แผนเดียวที่มีอยู่ในระบบ หากต้องการปรับจำนวนเซตหรือเพิ่มท่าฝึก กรุณาติดต่อทีมรักษา
          </p>
        ) : !visible.length ? (
          <EmptyState title="ไม่พบแผนที่ตรงกับคำค้น" />
        ) : (
          <div className="plan-alt-list">
            {visible.map(template => {
              const isSelected = selected === template.id;
              const isMock = isMockPlan(template.code);
              const totalSets = planTotalDailySets(template.items);
              const inlinePreview = template.items.length <= 2;

              const renderRows = () => (
                <div className="plan-alt-rows">
                  {template.items.map(item => {
                    const sideTag = item.side && item.side !== "none" ? sides[item.side] : null;
                    return (
                      <div className="plan-alt-row" key={item.id}>
                        <ExerciseMedia mediaKey={item.exercise.mediaKey} name={item.exercise.name} variant="compact" />
                        <div className="plan-alt-row-copy">
                          <div className="plan-alt-row-top">
                            <span className="plan-ex-name">{item.exercise.name}</span>
                            <Link
                              className="plan-info-icon-btn"
                              href={exerciseGuideHref(item.exercise.code, true)}
                              aria-label={`ดูรายละเอียดท่าฝึก ${item.exercise.name}`}
                              title="ดูรายละเอียดท่าฝึก"
                            >
                              <Info size={15} strokeWidth={2.2} aria-hidden="true" />
                            </Link>
                            {sideTag && <span className="plan-side-pill">{sideTag}</span>}
                          </div>
                          <p className="plan-ex-rx">
                            {itemPrescriptionLine(item)} <span>· {schedule(item)}</span>
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );

              return (
                <article
                  key={template.id}
                  className="plan-alt-card"
                  data-selected={isSelected}
                >
                  <div className="plan-alt-top">
                    <div className="plan-alt-info">
                      <div className="plan-alt-title-row">
                        <h3>{template.name}</h3>
                        {isMock && <MockBadge />}
                      </div>
                      {template.description && (
                        <p className="plan-alt-desc">{template.description}</p>
                      )}
                      <p className="plan-alt-metrics">
                        <span>{template.items.length} ท่าฝึก</span>
                        <span aria-hidden="true">·</span>
                        <span>{totalSets} เซต/วัน</span>
                      </p>
                    </div>

                    <div className="plan-alt-action">
                      <button
                        type="button"
                        className="plan-choose-btn"
                        data-selected={isSelected}
                        disabled={pending}
                        onClick={() => {
                          setError("");
                          setSelected(isSelected ? null : template.id);
                        }}
                      >
                        {isSelected ? (
                          <>
                            <Check size={16} strokeWidth={2.5} aria-hidden="true" />
                            <span>เลือกแล้ว</span>
                          </>
                        ) : (
                          <span>{isMock && template.id === activePlan?.templateId ? "ปรับค่าทดสอบ" : "เลือกแผนนี้"}</span>
                        )}
                      </button>
                    </div>
                  </div>

                  {inlinePreview ? (
                    renderRows()
                  ) : (
                    <details className="plan-alt-details" open={isSelected || undefined}>
                      <summary className="plan-alt-summary">
                        <span>ดูท่าฝึกในแผนนี้ ({template.items.length} ท่า)</span>
                        <ChevronDown size={18} aria-hidden="true" />
                      </summary>
                      {renderRows()}
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <dialog
        ref={confirmDialogRef}
        className="plan-confirm-dialog"
        aria-labelledby={confirmTitleId}
        {...({ closedby: pending ? "none" : "any" } as Record<string, string>)}
        onPointerDown={e => {
          if (pending || "closedBy" in HTMLDialogElement.prototype) return;
          pressedOutsideRef.current = isOutsideConfirmDialog(e);
        }}
        onPointerUp={e => {
          if (pending || "closedBy" in HTMLDialogElement.prototype) return;
          if (pressedOutsideRef.current && isOutsideConfirmDialog(e)) closeConfirmModal();
          pressedOutsideRef.current = false;
        }}
      >
        {selectedTemplate && (
          <>
            <div className="plan-dialog-header">
              <div className="plan-dialog-heading">
                <h1 id={confirmTitleId}>
                  {activePlan ? "ยืนยันการเปลี่ยนแผนการฝึก" : "ยืนยันการเลือกแผนการฝึก"}
                </h1>
                <p>ตรวจสอบรายละเอียดแผนใหม่ก่อนยืนยัน</p>
              </div>
              <button
                type="button"
                className="plan-dialog-close"
                aria-label="ปิดหน้าต่างยืนยัน"
                disabled={pending}
                onClick={closeConfirmModal}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="plan-dialog-body">
              <div className="plan-dialog-summary">
                <div className="plan-alt-title-row">
                  <strong>{selectedTemplate.name}</strong>
                  {selectedIsMock && <MockBadge />}
                </div>
                {selectedTemplate.description && (
                  <p className="plan-dialog-desc">{selectedTemplate.description}</p>
                )}
                <div className="plan-dialog-meta">
                  <span>{selectedTemplate.items.length} ท่าฝึก</span>
                  <span aria-hidden="true">·</span>
                  <span>{planTotalDailySets(selectedTemplate.items)} เซต / วัน</span>
                </div>
              </div>

              {selectedIsMock && (
                <div className="plan-test-box">
                  <div className="plan-test-head">
                    <Sliders size={16} aria-hidden="true" />
                    <strong>ตั้งค่าทดสอบระบบกล้อง</strong>
                  </div>

                  <div className="plan-test-grid">
                    <label className="plan-test-field">
                      <span>จำนวนเซต (1–20)</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={20}
                        step={1}
                        value={sets}
                        disabled={pending}
                        onChange={event => setSets(event.target.value)}
                      />
                    </label>
                    <label className="plan-test-field">
                      <span>ครั้งต่อเซต (1–100)</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={100}
                        step={1}
                        value={reps}
                        disabled={pending}
                        onChange={event => setReps(event.target.value)}
                      />
                    </label>
                    <label className="plan-test-field">
                      <span>ข้างที่ฝึก</span>
                      <select
                        value={side}
                        disabled={pending}
                        onChange={event => setSide(event.target.value as "left" | "right")}
                      >
                        <option value="left">ขาซ้าย</option>
                        <option value="right">ขาขวา</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}

              {activePlan && (
                <p className="plan-dialog-notice" role="status">
                  <Info size={16} aria-hidden="true" />
                  <span>หากวันนี้มีรายการฝึกของแผนเดิมแล้ว แผนใหม่จะเริ่มมีผลในวันพรุ่งนี้</span>
                </p>
              )}

              {error && <p className="plan-error-banner" role="alert">{error}</p>}
            </div>

            <div className="plan-dialog-footer">
              <button
                type="button"
                className="plan-cancel-btn"
                disabled={pending}
                autoFocus
                onClick={closeConfirmModal}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                className="plan-save-btn"
                disabled={pending}
                onClick={select}
              >
                <Save size={16} aria-hidden="true" />
                <span>{pending ? "กำลังบันทึก…" : activePlan ? "ยืนยันเปลี่ยนแผน" : "เริ่มใช้แผนนี้"}</span>
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

export function TrainingGuide({ item, preview = false }: { item: DailyTrainingItem; preview?: boolean }) {
  const sideText = sides[item.side || ""] || (item.exercise.supportsSide ? "เลือกก่อนฝึก" : "ไม่แยกข้าง");
  return (
    <ExerciseGuidePage
      code={item.exercise.code}
      name={item.exercise.name}
      english={item.exercise.english}
      moduleNumber={item.exercise.module}
      sideLabel={sideText}
      cameraView={item.exercise.view}
      mediaKey={item.exercise.mediaKey}
      tutorial={item.exercise.tutorial}
      instructions={item.instructions}
      cameraHref={trainingHref(item, "camera")}
      canStart={!preview && item.canStart}
      completed={!preview && item.status === "completed"}
      backHref="/patient/exercises"
      backLabel="กลับไปหน้าท่าฝึก"
      targetSets={item.targetSets}
      targetReps={item.targetReps}
    />
  );
}
