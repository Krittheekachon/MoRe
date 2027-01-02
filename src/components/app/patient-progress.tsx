"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  History,
  Info,
  Timer,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { EmptyState } from "./shell";
import { ExerciseMedia } from "../ui/exercise-media";
import type { PatientProgress, ProgressDay } from "@/lib/patient-progress";
import "./patient-exercises.css";
import styles from "./patient-progress.module.css";

const shortDate = (date: string) =>
  new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00Z`));

const shiftIsoDate = (date: string, deltaDays: number) => {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + deltaDays);
  return next.toISOString().slice(0, 10);
};

const formatDuration = (seconds: number) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins <= 0) return `${secs} วินาที`;
  return secs > 0 ? `${mins} นาที ${secs} วิ` : `${mins} นาที`;
};

const shortTime = (iso: string | null) => {
  if (!iso) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find(p => p.type === "hour")?.value;
  const minute = parts.find(p => p.type === "minute")?.value;
  return hour && minute ? `${hour}:${minute} น.` : null;
};

const savedTimeMs = (iso: string | null) => {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
};

const statusLabel = (d: ProgressDay, todayDate?: string) => {
  if (d.completed) return "ครบตามแผน";
  const isPastDay = Boolean(todayDate && d.date < todayDate);
  if (d.sets.length) return isPastDay ? "บันทึกบางส่วน" : "กำลังฝึก";
  return isPastDay ? "ไม่มีบันทึก" : "ยังไม่เริ่ม";
};

const statusTone = (d: ProgressDay) =>
  d.completed ? "completed" : d.sets.length ? "in_progress" : "not_started";

const sideLabel = (side: string | null) =>
  side === "left" ? "ข้างซ้าย" : side === "right" ? "ข้างขวา" : side === "both" ? "สองข้าง" : "ไม่แยกข้าง";

const overviewUrl = (date: string) => `/patient/progress?date=${date}`;

function remember(url: string) {
  try {
    sessionStorage.setItem(`more-progress-scroll:${url}`, String(window.scrollY));
  } catch {
    /* Browser storage is optional. */
  }
}

function StatusPill({ day, todayDate }: { day: ProgressDay; todayDate?: string }) {
  const tone = statusTone(day);
  return (
    <span className={styles.badge} data-status={tone}>
      {tone === "completed" && <Check size={13} strokeWidth={2.8} aria-hidden="true" />}
      {tone === "in_progress" && <BookmarkCheck size={13} strokeWidth={2.3} aria-hidden="true" />}
      <span>{statusLabel(day, todayDate)}</span>
    </span>
  );
}

const DEFAULT_VISIBLE_HISTORY = 4;

function TrainingHistory({
  days,
  selectedDate,
  backDate,
  todayDate,
}: {
  days: ProgressDay[];
  selectedDate: string;
  backDate: string;
  todayDate?: string;
}) {
  const isTodaySelected = selectedDate === todayDate;
  const [scope, setScope] = useState<"daily" | "all">("daily");
  const [hidden, setHidden] = useState(false);
  const [expandedAll, setExpandedAll] = useState(false);

  // Per-set daily history for the currently selected date (newest saved set first)
  const dailySets = days
    .filter(d => d.date === selectedDate && d.sets.length > 0)
    .flatMap(d =>
      d.sets.map((s, index) => {
        const prior = d.sets
          .slice(0, index)
          .filter(p => p.side === s.side && p.count >= p.target).length;
        return { day: d, set: s, setNo: prior + 1 };
      }),
    )
    .sort((a, b) => savedTimeMs(b.set.savedAt) - savedTimeMs(a.set.savedAt) || b.set.id - a.set.id);

  const dailyCompletedSets = dailySets.filter(entry => entry.set.count >= entry.set.target).length;
  const dailyTotalReps = dailySets.reduce((sum, entry) => sum + entry.set.count, 0);

  // All-time recorded exercise days (for optional cross-day lookup)
  const allRecorded = days
    .filter(d => d.sets.length)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id);
  const allCompletedCount = allRecorded.filter(d => d.completed).length;
  const allTotalReps = allRecorded.reduce((sum, d) => sum + d.count, 0);
  const latestDate = allRecorded[0]?.date ?? null;

  const visibleDaily = expandedAll ? dailySets : dailySets.slice(0, DEFAULT_VISIBLE_HISTORY);
  const hiddenDailyCount = Math.max(0, dailySets.length - visibleDaily.length);
  const visibleAll = expandedAll ? allRecorded : allRecorded.slice(0, DEFAULT_VISIBLE_HISTORY);
  const hiddenAllCount = Math.max(0, allRecorded.length - visibleAll.length);

  const activeCount = scope === "daily" ? dailySets.length : allRecorded.length;

  return (
    <section id="progress-history" className={styles.sectionBlock} aria-labelledby="history-heading">
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitleGroup}>
          <h2 id="history-heading" className={styles.sectionTitle}>
            <History size={19} strokeWidth={2.1} aria-hidden="true" />
            <span>{scope === "daily" ? `ประวัติการฝึก${isTodaySelected ? "วันนี้" : "รายวัน"}` : "ประวัติการฝึกทั้งหมด"}</span>
          </h2>
          {activeCount > 0 && (
            <span className={styles.countPill}>
              {scope === "daily" ? `${dailySets.length} เซตที่บันทึก` : `${allRecorded.length} รายการ`}
            </span>
          )}
        </div>
      </div>

      <div className={styles.historyBox} data-expanded={!hidden}>
        <div className={styles.historyBoxHeader}>
          <div className={styles.historySummaryCopy}>
            <div className={styles.historyHeaderPills}>
              <span className={styles.historyLatestPill}>
                <CalendarDays size={13} aria-hidden="true" />
                <span>
                  {scope === "daily"
                    ? `${isTodaySelected ? "วันนี้ · " : ""}${shortDate(selectedDate)}`
                    : latestDate
                      ? `บันทึกล่าสุด · ${shortDate(latestDate)}`
                      : "ยังไม่มีบันทึก"}
                </span>
              </span>
              {scope === "daily" && dailyCompletedSets > 0 && (
                <span className={styles.historyCompletePill}>
                  <Check size={13} strokeWidth={2.8} aria-hidden="true" />
                  <span>ครบเป้า {dailyCompletedSets} เซต</span>
                </span>
              )}
              {scope === "all" && allCompletedCount > 0 && (
                <span className={styles.historyCompletePill}>
                  <Check size={13} strokeWidth={2.8} aria-hidden="true" />
                  <span>ครบตามแผน {allCompletedCount} รายการ</span>
                </span>
              )}
            </div>
            <p className={styles.historySummaryStats}>
              {scope === "daily" ? (
                dailySets.length > 0 ? (
                  <>
                    <span><strong>{dailySets.length}</strong> เซตที่บันทึก</span>
                    <span className={styles.historyStatDot} aria-hidden="true">·</span>
                    <span>รวม <strong>{dailyTotalReps}</strong> ครั้ง</span>
                  </>
                ) : (
                  <span>ยังไม่มีผลบันทึกใน{isTodaySelected ? "วันนี้" : "วันที่เลือก"}</span>
                )
              ) : (
                <>
                  <span><strong>{allRecorded.length}</strong> รายการที่บันทึก</span>
                  <span className={styles.historyStatDot} aria-hidden="true">·</span>
                  <span>รวม <strong>{allTotalReps}</strong> ครั้ง</span>
                </>
              )}
            </p>
          </div>

          <div className={styles.historyHeaderActions}>
            <div className={styles.historyScopeToggle} role="group" aria-label="ขอบเขตประวัติการฝึก">
              <button
                type="button"
                aria-pressed={scope === "daily"}
                onClick={() => { setScope("daily"); setExpandedAll(false); setHidden(false); }}
              >
                รายวัน
              </button>
              <button
                type="button"
                aria-pressed={scope === "all"}
                onClick={() => { setScope("all"); setExpandedAll(false); setHidden(false); }}
              >
                ทั้งหมด ({allRecorded.length})
              </button>
            </div>

            {activeCount > 0 && (
              <button
                type="button"
                className={styles.historyToggleBtn}
                aria-expanded={!hidden}
                aria-controls="progress-history-list"
                onClick={() => setHidden(v => !v)}
              >
                <span>{hidden ? "แสดงประวัติ" : "ซ่อน"}</span>
                {hidden ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>

        {!hidden && (
          <div id="progress-history-list" className={styles.historyBoxBody}>
            {scope === "daily" ? (
              !dailySets.length ? (
                <div className={styles.dailyHistoryEmpty}>
                  <p>ยังไม่มีเซตที่บันทึกใน{isTodaySelected ? "วันนี้" : `วันที่ ${shortDate(selectedDate)}`}</p>
                  {allRecorded.length > 0 && (
                    <button
                      type="button"
                      className={styles.expandListBtn}
                      onClick={() => { setScope("all"); setExpandedAll(false); }}
                    >
                      <span>ดูประวัติย้อนหลังทั้งหมด ({allRecorded.length} รายการ)</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className={styles.history}>
                    {visibleDaily.map(({ day: d, set: s, setNo }, idx) => {
                      const setComplete = s.count >= s.target;
                      const isLatest = isTodaySelected && idx === 0;
                      const setAcc = s.count > 0 ? Math.round((s.correct / s.count) * 100) : null;
                      const savedTime = shortTime(s.savedAt);
                      const guideHref =
                        d.date === todayDate
                          ? `/patient/exercises/${d.code}/guide?daily=${d.id}`
                          : `/patient/exercises/${d.code}/guide`;
                      return (
                        <article
                          className={styles.historyItem}
                          data-status={setComplete ? "completed" : "in_progress"}
                          key={`${d.id}-${s.id}`}
                        >
                          <div className={styles.historyLead}>
                            <span className={styles.historyBadge} data-complete={setComplete} aria-hidden="true">
                              {setComplete ? <CheckCircle2 size={20} strokeWidth={2.3} /> : <BookmarkCheck size={20} strokeWidth={2.1} />}
                            </span>
                            <ExerciseMedia mediaKey={d.mediaKey} name={d.name} variant="compact" />
                            <div className={styles.historyInfo}>
                              <div className={styles.titleRow}>
                                <h3>{d.name} · เซตที่ {setNo}</h3>
                                <Link
                                  className={styles.infoIconBtn}
                                  href={guideHref}
                                  aria-label={`ดูรายละเอียดท่าฝึก ${d.name}`}
                                  title="ดูรายละเอียดท่าฝึก"
                                >
                                  <Info size={14} strokeWidth={2.2} aria-hidden="true" />
                                </Link>
                                {isLatest && <span className={styles.latestNewPill}>ล่าสุด</span>}
                                {s.side && s.side !== "none" && (
                                  <span className={styles.sideTag}>{sideLabel(s.side)}</span>
                                )}
                              </div>
                              <p className={styles.historyMeta}>
                                {savedTime && s.savedAt && (
                                  <>
                                    <span className={styles.setTimestamp}>
                                      <Clock size={12} aria-hidden="true" />
                                      <time dateTime={s.savedAt}>{savedTime}</time>
                                    </span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                                <span>ทำ <strong>{s.count} / {s.target}</strong> ครั้ง</span>
                                <span aria-hidden="true">·</span>
                                <span>ถูก {s.correct} ครั้ง{setAcc !== null ? ` (${setAcc}%)` : ""}</span>
                                {s.elapsed !== null && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className={styles.setClock}>
                                      <Timer size={12} aria-hidden="true" />
                                      {formatDuration(s.elapsed)}
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>
                          <div className={styles.historyRight}>
                            <span className={styles.setStatePill} data-complete={setComplete}>
                              {setComplete && <Check size={12} strokeWidth={2.8} aria-hidden="true" />}
                              <span>{setComplete ? "ครบเป้าเซต" : "บันทึกบางส่วน"}</span>
                            </span>
                            <Link
                              className={styles.resultLink}
                              onClick={() => remember(overviewUrl(backDate))}
                              href={`/patient/progress/exercises/${d.id}?date=${backDate}#progress-results`}
                            >
                              <span>ดูผลการฝึก</span>
                              <ArrowRight size={16} aria-hidden="true" />
                            </Link>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {dailySets.length > DEFAULT_VISIBLE_HISTORY && (
                    <div className={styles.historyMoreRow}>
                      <button
                        type="button"
                        className={styles.expandListBtn}
                        onClick={() => setExpandedAll(v => !v)}
                      >
                        {expandedAll ? (
                          <>
                            <span>ย่อเหลือ {DEFAULT_VISIBLE_HISTORY} เซตล่าสุด</span>
                            <ChevronUp size={16} aria-hidden="true" />
                          </>
                        ) : (
                          <>
                            <span>ดูเพิ่มอีก {hiddenDailyCount} เซต</span>
                            <ChevronDown size={16} aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </>
              )
            ) : !allRecorded.length ? (
              <div className={styles.dailyHistoryEmpty}>
                <p>ยังไม่มีประวัติการฝึกที่บันทึก</p>
              </div>
            ) : (
              <>
                <div className={styles.history}>
                  {visibleAll.map(d => {
                    const tone = statusTone(d);
                    const isDone = tone === "completed";
                    const guideHref =
                      d.date === todayDate
                        ? `/patient/exercises/${d.code}/guide?daily=${d.id}`
                        : `/patient/exercises/${d.code}/guide`;
                    return (
                      <article
                        className={styles.historyItem}
                        data-status={tone}
                        key={d.id}
                      >
                        <div className={styles.historyLead}>
                          <span className={styles.historyBadge} data-complete={isDone} aria-hidden="true">
                            {isDone ? <CheckCircle2 size={20} strokeWidth={2.3} /> : <BookmarkCheck size={20} strokeWidth={2.1} />}
                          </span>
                          <ExerciseMedia mediaKey={d.mediaKey} name={d.name} variant="compact" />
                          <div className={styles.historyInfo}>
                            <div className={styles.titleRow}>
                              <h3>{d.name}</h3>
                              <Link
                                className={styles.infoIconBtn}
                                href={guideHref}
                                aria-label={`ดูรายละเอียดท่าฝึก ${d.name}`}
                                title="ดูรายละเอียดท่าฝึก"
                              >
                                <Info size={14} strokeWidth={2.2} aria-hidden="true" />
                              </Link>
                              {d.side && d.side !== "none" && (
                                <span className={styles.sideTag}>{sideLabel(d.side)}</span>
                              )}
                            </div>
                            <p className={styles.historyMeta}>
                              <span>{shortDate(d.date)}</span>
                              <span aria-hidden="true">·</span>
                              <span>ทำ {d.count} ครั้ง (ถูก {d.correct})</span>
                              <span aria-hidden="true">·</span>
                              <span>{d.completedSets}/{d.requiredSets} เซต</span>
                            </p>
                          </div>
                        </div>
                        <div className={styles.historyRight}>
                          <StatusPill day={d} todayDate={todayDate} />
                          <Link
                            className={styles.resultLink}
                            onClick={() => remember(overviewUrl(backDate))}
                            href={`/patient/progress/exercises/${d.id}?date=${backDate}#progress-results`}
                          >
                            <span>ดูผลการฝึก</span>
                            <ArrowRight size={16} aria-hidden="true" />
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {allRecorded.length > DEFAULT_VISIBLE_HISTORY && (
                  <div className={styles.historyMoreRow}>
                    <button
                      type="button"
                      className={styles.expandListBtn}
                      onClick={() => setExpandedAll(v => !v)}
                    >
                      {expandedAll ? (
                        <>
                          <span>ย่อเหลือ {DEFAULT_VISIBLE_HISTORY} รายการล่าสุด</span>
                          <ChevronUp size={16} aria-hidden="true" />
                        </>
                      ) : (
                        <>
                          <span>ดูประวัติทั้งหมดอีก {hiddenAllCount} รายการ</span>
                          <ChevronDown size={16} aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function PatientProgressOverview({
  data,
  initialDate,
}: {
  data: PatientProgress;
  initialDate: string;
  name: string;
}) {
  const router = useRouter();
  const url = overviewUrl(initialDate);
  const [showExercises, setShowExercises] = useState(true);
  const dateInputRef = useRef<HTMLInputElement>(null);

  function openDatePicker() {
    const input = dateInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      try {
        input.showPicker();
        return;
      } catch {
        /* Fallback to focus/click below. */
      }
    }
    input.focus();
  }

  useEffect(() => {
    let position: number | null = null;
    try {
      const stored = sessionStorage.getItem(`more-progress-scroll:${url}`);
      if (stored !== null) position = Number(stored);
    } catch {
      /* No persistence required for rendering. */
    }
    if (position === null || !Number.isFinite(position)) return;
    const frame = requestAnimationFrame(() => window.scrollTo(0, position!));
    return () => cancelAnimationFrame(frame);
  }, [url]);

  const isToday = initialDate === data.today;
  const days = data.days.filter(d => d.date === initialDate);
  const required = days.reduce((n, d) => n + d.requiredSets, 0);
  const complete = days.reduce((n, d) => n + d.completedSets, 0);
  const completedExercises = days.filter(d => d.completed).length;
  const remainingSets = Math.max(
    0,
    required - days.reduce((n, d) => n + Math.min(d.completedSets, d.requiredSets), 0),
  );
  const totalReps = days.reduce((n, d) => n + d.count, 0);
  const totalCorrect = days.reduce((n, d) => n + d.correct, 0);
  const totalTargetReps = days.reduce((n, d) => n + d.requiredSets * d.targetReps, 0);
  const totalSeconds = days.reduce(
    (n, d) => n + d.sets.reduce((s, set) => s + (set.elapsed ?? 0), 0),
    0,
  );
  const accuracyPct = totalReps > 0 ? Math.round((totalCorrect / totalReps) * 100) : null;
  const planName = days[0]?.planName ?? null;
  const percent = required
    ? Math.min(100, Math.round((days.reduce((n, d) => n + d.progressSets, 0) / required) * 100))
    : 0;
  const dayComplete = days.length > 0 && complete >= required && required > 0;

  // Longitudinal totals across all saved history (distinct from Home's 7-day window).
  const recordedDaysSet = new Set(data.days.filter(d => d.sets.length > 0).map(d => d.date));
  const totalRecordedDays = recordedDaysSet.size;
  const totalAllSets = data.days.reduce((n, d) => n + d.sets.length, 0);
  const totalAllReps = data.days.reduce((n, d) => n + d.count, 0);
  const totalAllCorrect = data.days.reduce((n, d) => n + d.correct, 0);
  const overallAccuracy = totalAllReps > 0 ? Math.round((totalAllCorrect / totalAllReps) * 100) : null;

  const heroTakeaway = !days.length
    ? "ไม่มีแผนการฝึกในวันที่เลือก · เลือกวันอื่นจากปฏิทินด้านบนเพื่อดูผลย้อนหลัง"
    : dayComplete
      ? `ทำครบทั้ง ${days.length} ท่าตามแผนแล้ว${accuracyPct !== null ? ` · ความถูกต้อง ${accuracyPct}%` : ""}`
      : totalReps > 0
        ? `บันทึกแล้ว ${totalReps} ครั้ง · ทำถูกท่า ${accuracyPct}%${totalSeconds > 0 ? ` · ใช้เวลา ${formatDuration(totalSeconds)}` : ""}`
        : `ยังไม่มีผลบันทึกใน${isToday ? "วันนี้" : "วันที่เลือก"} · กดเริ่มฝึกท่าด้านล่างเพื่อบันทึกผลและดูความแม่นยำ`;

  function navigateDate(nextDate: string) {
    if (!nextDate) return;
    router.replace(overviewUrl(nextDate), { scroll: false });
  }

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div className={styles.pageHeadingCopy}>
          <h1>ความก้าวหน้า</h1>
        </div>

        <div className={styles.dateBar} role="group" aria-label="เลือกวันที่ดูความก้าวหน้า">
          <button
            type="button"
            className={styles.dateStepBtn}
            aria-label="วันก่อนหน้า"
            title="วันก่อนหน้า"
            onClick={() => navigateDate(shiftIsoDate(initialDate, -1))}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <label
            className={styles.datePickerWrap}
            title="กดเพื่อเลือกวันที่จากปฏิทิน"
            onClick={openDatePicker}
          >
            <CalendarDays size={16} aria-hidden="true" />
            <span className={styles.datePickerText}>
              {isToday ? `วันนี้ · ${shortDate(initialDate)}` : shortDate(initialDate)}
            </span>
            <ChevronDown size={15} className={styles.datePickerChevron} aria-hidden="true" />
            <input
              ref={dateInputRef}
              type="date"
              className={styles.datePickerNative}
              aria-label="เลือกวันที่ฝึก"
              value={initialDate}
              max={data.today}
              onChange={e => navigateDate(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={styles.dateStepBtn}
            aria-label="วันถัดไป"
            title="วันถัดไป"
            disabled={initialDate >= data.today}
            onClick={() => navigateDate(shiftIsoDate(initialDate, 1))}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          {!isToday && (
            <button
              type="button"
              className={styles.todayChipBtn}
              onClick={() => navigateDate(data.today)}
            >
              วันนี้
            </button>
          )}
        </div>
      </header>

      <section
        className={styles.heroCard}
        data-complete={dayComplete || undefined}
        data-empty={!days.length || undefined}
        aria-label="สรุปความคืบหน้าประจำวัน"
      >
        <div className={styles.heroHead}>
          <div className={styles.heroTitleRow}>
            <h2>สรุปคุณภาพการฝึก{isToday ? "วันนี้" : ` ${shortDate(initialDate)}`}</h2>
            {dayComplete && (
              <span className={styles.heroDoneBadge}>
                <Check size={13} strokeWidth={2.8} aria-hidden="true" />
                <span>ครบตามแผน</span>
              </span>
            )}
          </div>
          <p className={styles.heroTakeaway}>{heroTakeaway}</p>
        </div>

        <dl className={styles.heroMetrics}>
          <div className={styles.heroMetricTile}>
            <dt>จำนวนครั้งที่ทำ{isToday ? "วันนี้" : ""}</dt>
            <dd>
              <strong>{totalReps}</strong>
              <span>ครั้ง</span>
            </dd>
            <span className={styles.heroMetricSub}>
              {totalTargetReps > 0 ? `จากเป้า ${totalTargetReps} ครั้ง` : "ไม่มีเป้าหมาย"}
            </span>
          </div>

          <div
            className={styles.heroMetricTile}
            data-accent={accuracyPct !== null && accuracyPct >= 80 ? "emerald" : undefined}
          >
            <dt>ความถูกต้องของท่า</dt>
            <dd>
              <strong>{accuracyPct !== null ? `${accuracyPct}%` : "—"}</strong>
            </dd>
            <span className={styles.heroMetricSub}>
              {totalReps > 0 ? `ถูก ${totalCorrect} จาก ${totalReps} ครั้ง` : "ยังไม่มีผลบันทึก"}
            </span>
          </div>

          <div
            className={styles.heroMetricTile}
            data-accent={totalRecordedDays > 0 ? "blue" : undefined}
          >
            <dt>ผลสะสมทั้งหมด</dt>
            <dd>
              <strong>{totalRecordedDays}</strong>
              <span>วัน</span>
            </dd>
            <span className={styles.heroMetricSub}>
              {totalAllSets > 0
                ? `รวม ${totalAllSets} เซต${overallAccuracy !== null ? ` · ถูก ${overallAccuracy}%` : ""}`
                : "เริ่มบันทึกครั้งแรกวันนี้"}
            </span>
          </div>
        </dl>
      </section>

      <section className={styles.sectionBlock} aria-labelledby="daily-exercises-heading">
        <div className={styles.sectionHeader}>
          <div className={styles.sectionTitleGroup}>
            <h2 id="daily-exercises-heading" className={styles.sectionTitle}>
              รายการฝึก{isToday ? "วันนี้" : "วันที่เลือก"}
            </h2>
            {days.length > 0 && (
              <span className={styles.countPill}>{completedExercises}/{days.length} ท่าครบ</span>
            )}
          </div>
        </div>

        {!days.length ? (
          <div className={styles.emptyCard}>
            <EmptyState title="ไม่มีรายการฝึกในวันที่เลือก">
              <p>ลองเลือกวันอื่นจากปฏิทินด้านบนเพื่อดูผลที่บันทึกไว้</p>
            </EmptyState>
          </div>
        ) : (
          <div className={styles.planBox} data-expanded={showExercises}>
            <div className={styles.planBoxHeader} role="region" aria-label={isToday ? "สรุปแผนการฝึกวันนี้" : "สรุปแผนการฝึกวันที่เลือก"}>
              <div className="ex-summary-left">
                {planName && (
                  <Link
                    href="/patient/exercises"
                    className="ex-plan-link"
                    title={`แผนการฝึก: ${planName} · คลิกเพื่อจัดการแผน`}
                  >
                    <ClipboardList size={14} aria-hidden="true" />
                    <span>แผน: {planName}</span>
                  </Link>
                )}
                <p className="ex-summary-stats">
                  <span><strong>{complete} / {required}</strong> เซตที่ครบ</span>
                  <span className="ex-summary-dot" aria-hidden="true">·</span>
                  <span><strong>{completedExercises} / {days.length}</strong> ท่าฝึก</span>
                  <span className="ex-summary-dot" aria-hidden="true">·</span>
                  <span>{remainingSets > 0 ? <>เหลือ <strong>{remainingSets}</strong> เซต</> : <strong>ครบตามแผนแล้ว</strong>}</span>
                </p>
              </div>

              <div className={styles.planBoxControls}>
                <div className="ex-summary-right">
                  <div className="ex-summary-progress-head">
                    <span className="ex-summary-progress-label">ความคืบหน้ารวม</span>
                    <strong className="ex-summary-pct">{percent}%</strong>
                  </div>
                  <div
                    className="ex-linear-track"
                    role="progressbar"
                    aria-label={isToday ? "ความก้าวหน้ารวมวันนี้" : "ความก้าวหน้ารวมวันที่เลือก"}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                  >
                    <span className="ex-linear-fill" style={{ width: `${Math.min(100, percent)}%` }} />
                  </div>
                </div>

                <button
                  type="button"
                  className={styles.planToggleBtn}
                  aria-expanded={showExercises}
                  aria-controls="daily-exercises-grid"
                  onClick={() => setShowExercises(v => !v)}
                >
                  <span>{showExercises ? "ซ่อนรายการท่าฝึก" : `แสดงรายการท่าฝึก (${days.length} ท่า)`}</span>
                  {showExercises ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                </button>
              </div>
            </div>

            {showExercises && (
              <div id="daily-exercises-grid" className={styles.planBoxBody}>
                <div className="ex-grid" data-single={days.length === 1}>
            {days.map(d => {
              const tone = statusTone(d);
              const isCompleted = tone === "completed";
              const exPct = d.requiredSets
                ? Math.min(100, Math.round((d.progressSets / d.requiredSets) * 100))
                : 0;
              const showSegments = d.requiredSets > 1 && d.requiredSets <= 12;
              const sidePillLabel =
                d.side === "both" ? "ทั้งสองข้าง" : d.side === "left" ? "ขาซ้าย" : d.side === "right" ? "ขาขวา" : null;
              const guideHref =
                d.date === data.today
                  ? `/patient/exercises/${d.code}/guide?daily=${d.id}`
                  : `/patient/exercises/${d.code}/guide`;

              return (
                <article
                  className="ex-card"
                  data-complete={isCompleted}
                  data-status={tone}
                  id={`progress-${d.id}`}
                  key={d.id}
                >
                  <div className="ex-card-body">
                    <ExerciseMedia mediaKey={d.mediaKey} name={d.name} variant="card" />

                    <div className="ex-card-top">
                      <div className="ex-meta-pills">
                        <span className="ex-module-pill">หมวด {d.module}</span>
                        {sidePillLabel && <span className="ex-side-pill">{sidePillLabel}</span>}
                      </div>
                      <span className="ex-status-pill" data-status={tone}>
                        {isCompleted ? <CheckCircle2 size={14} aria-hidden="true" /> : <span className="ex-status-dot" aria-hidden="true" />}
                        {statusLabel(d, data.today)}
                      </span>
                    </div>

                    <div className={isCompleted ? "ex-title-wrap" : undefined}>
                      <div className="ex-card-heading">
                        <div className="ex-name-row">
                          <h3>{d.name}</h3>
                          <Link
                            className="ex-info-icon-btn"
                            href={guideHref}
                            aria-label={`ดูรายละเอียดท่าฝึก ${d.name}`}
                            title="ดูรายละเอียดท่าฝึก"
                          >
                            <Info size={16} strokeWidth={2.2} aria-hidden="true" />
                          </Link>
                        </div>
                        {d.moduleName && <p className="ex-card-module-name">{d.moduleName}</p>}
                        <p className="ex-card-spec">
                          เป้าหมาย {d.requiredSets} เซต · {d.targetReps} ครั้งต่อเซต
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
                        <span>
                          {isCompleted
                            ? isToday
                              ? "ทำครบเป้าหมายวันนี้แล้ว"
                              : "ทำครบเป้าหมายตามแผนแล้ว"
                            : isToday
                              ? "ความคืบหน้าวันนี้"
                              : "ความคืบหน้าวันที่เลือก"}
                        </span>
                        <span className="ex-progress-numbers">
                          <strong>{d.completedSets} / {d.requiredSets} เซต</strong>
                          <span className="ex-progress-pct">{exPct}%</span>
                        </span>
                      </div>

                      {showSegments ? (
                        <div
                          className="ex-segments"
                          role="progressbar"
                          aria-label={`ความก้าวหน้า ${d.name}`}
                          aria-valuemin={0}
                          aria-valuemax={d.requiredSets}
                          aria-valuenow={Math.min(d.completedSets, d.requiredSets)}
                        >
                          {Array.from({ length: d.requiredSets }, (_, index) => {
                            const filled = index < Math.floor(d.progressSets);
                            const partial = !filled && index < d.progressSets;
                            return (
                              <span
                                key={index}
                                className={`ex-segment ${filled ? "is-filled" : partial ? "is-partial" : ""}`}
                                aria-hidden="true"
                              />
                            );
                          })}
                        </div>
                      ) : (
                        <div
                          className="ex-linear-track"
                          role="progressbar"
                          aria-label={`ความก้าวหน้า ${d.name}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={exPct}
                        >
                          <span className="ex-linear-fill" style={{ width: `${exPct}%` }} />
                        </div>
                      )}

                      {d.sideProgress && (
                        <div className="ex-sides-grid">
                          {(["left", "right"] as const).map(sideKey => {
                            const sideStats = d.sideProgress![sideKey];
                            const sideDone = sideStats.completed >= sideStats.target;
                            const sidePct =
                              sideStats.target > 0
                                ? Math.min(100, Math.round((sideStats.completed / sideStats.target) * 100))
                                : 0;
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

                      {d.count > 0 && (
                        <p className="ex-saved-note">
                          ทำ {d.count} ครั้ง · ถูก {d.correct} ครั้ง
                          {d.savedSets > d.completedSets ? ` · บันทึกแล้วทั้งหมด ${d.savedSets} เซต` : ""}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="ex-card-actions">
                    {d.canStart && (
                      <Link
                        className="ex-cta-primary"
                        href={`/patient/exercises/${encodeURIComponent(d.code)}/camera?daily=${d.id}`}
                      >
                        <span>{tone === "in_progress" ? "ฝึกต่อ" : "เริ่มฝึกท่านี้"}</span>
                        <span className="ex-cta-arrow" aria-hidden="true">
                          <ArrowRight size={18} strokeWidth={2.25} />
                        </span>
                      </Link>
                    )}
                    <Link
                      className={isCompleted ? "ex-result-link" : "ex-cta-secondary"}
                      onClick={() => remember(url)}
                      href={`/patient/progress/exercises/${d.id}?date=${initialDate}`}
                    >
                      <span>ดูผลการฝึก</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <TrainingHistory days={data.days} selectedDate={initialDate} backDate={initialDate} todayDate={data.today} />
    </div>
  );
}

function ExerciseDateHistory({
  days,
  currentDayId,
  backDate,
  todayDate,
}: {
  days: ProgressDay[];
  currentDayId: number;
  backDate: string;
  todayDate: string;
}) {
  const recorded = days
    .filter(d => d.sets.length > 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  const [expandedAll, setExpandedAll] = useState(false);

  if (!recorded.length) return null;

  const visible = expandedAll ? recorded : recorded.slice(0, DEFAULT_VISIBLE_HISTORY);
  const hiddenCount = Math.max(0, recorded.length - visible.length);

  return (
    <section id="progress-history" className={styles.sectionBlock} aria-labelledby="exercise-history-heading">
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitleGroup}>
          <h2 id="exercise-history-heading" className={styles.sectionTitle}>
            <History size={19} strokeWidth={2.1} aria-hidden="true" />
            <span>ประวัติการฝึกท่านี้</span>
          </h2>
          <span className={styles.countPill}>{recorded.length} วัน</span>
        </div>
      </div>

      <div className={styles.dateHistoryCard}>
        <div className={styles.history}>
          {visible.map(d => {
            const tone = statusTone(d);
            const isDone = tone === "completed";
            const isCurrent = d.id === currentDayId;
            const acc = d.count > 0 ? Math.round((d.correct / d.count) * 100) : null;
            return (
              <article
                className={styles.historyItem}
                data-status={tone}
                data-current={isCurrent || undefined}
                key={d.id}
              >
                <div className={styles.historyLead}>
                  <span className={styles.historyBadge} data-complete={isDone} aria-hidden="true">
                    {isDone ? <CheckCircle2 size={20} strokeWidth={2.3} /> : <BookmarkCheck size={20} strokeWidth={2.1} />}
                  </span>
                  <div className={styles.historyInfo}>
                    <div className={styles.titleRow}>
                      <h3>{d.date === todayDate ? `วันนี้ · ${shortDate(d.date)}` : shortDate(d.date)}</h3>
                      {d.side && d.side !== "none" && (
                        <span className={styles.sideTag}>{sideLabel(d.side)}</span>
                      )}
                    </div>
                    <p className={styles.historyMeta}>
                      <span>{d.completedSets}/{d.requiredSets} เซต</span>
                      <span aria-hidden="true">·</span>
                      <span>ทำ {d.count} ครั้ง (ถูก {d.correct}{acc !== null ? ` · ${acc}%` : ""})</span>
                    </p>
                  </div>
                </div>
                <div className={styles.historyRight}>
                  <StatusPill day={d} todayDate={todayDate} />
                  {isCurrent ? (
                    <span className={styles.currentDayPill}>กำลังดูวันนี้</span>
                  ) : (
                    <Link
                      className={styles.resultLink}
                      href={`/patient/progress/exercises/${d.id}?date=${backDate}#progress-results`}
                    >
                      <span>ดูผลวันนี้</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {recorded.length > DEFAULT_VISIBLE_HISTORY && (
          <div className={styles.historyMoreRow}>
            <button
              type="button"
              className={styles.expandListBtn}
              onClick={() => setExpandedAll(v => !v)}
            >
              {expandedAll ? (
                <>
                  <span>ย่อเหลือ {DEFAULT_VISIBLE_HISTORY} วันล่าสุด</span>
                  <ChevronUp size={16} aria-hidden="true" />
                </>
              ) : (
                <>
                  <span>ดูเพิ่มอีก {hiddenCount} วัน</span>
                  <ChevronDown size={16} aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function PatientProgressDetail({ data, back }: { data: PatientProgress; back: string }) {
  const day = data.selected!;
  const [range, setRange] = useState(30);
  const [grouping, setGrouping] = useState<"day" | "set">("day");
  const [selectedDate, setSelectedDate] = useState(day.date);

  const isToday = day.date === data.today;
  const tone = statusTone(day);
  const isCompleted = tone === "completed";
  const dayTargetReps = day.requiredSets * day.targetReps;
  const dayAccuracy = day.count > 0 ? Math.round((day.correct / day.count) * 100) : null;

  const end = new Date(`${day.date}T00:00:00Z`).getTime();
  const start = end - (range - 1) * 86400000;
  const exerciseDays = data.days.filter(d => d.code === day.code);
  const recordedInRange = exerciseDays.filter(
    d => d.sets.length > 0 && new Date(`${d.date}T00:00:00Z`).getTime() >= start && d.date <= day.date,
  );
  const dailySeries = [...new Set(recordedInRange.map(d => d.date))]
    .sort()
    .map(date => ({
      date,
      id: date,
      label: shortDate(date),
      shortLabel: new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short" }).format(new Date(`${date}T00:00:00Z`)),
      count: recordedInRange.filter(d => d.date === date).reduce((n, d) => n + d.count, 0),
      correct: recordedInRange.filter(d => d.date === date).reduce((n, d) => n + d.correct, 0),
    }));

  const setDays = exerciseDays.filter(d => d.sets.length > 0);
  const dates = [...new Set(setDays.map(d => d.date))].sort();
  const activeDate = dates.includes(selectedDate) ? selectedDate : dates.at(-1) ?? day.date;
  const setSeries = setDays
    .filter(d => d.date === activeDate)
    .flatMap(d =>
      d.sets.map((set, index) => {
        const prior = d.sets.slice(0, index).filter(s => s.side === set.side && s.count >= s.target).length;
        return {
          date: d.date,
          id: String(set.id),
          label: `เซต ${prior + 1}${set.side && set.side !== "none" ? ` · ${sideLabel(set.side)}` : ""}`,
          shortLabel: `เซต ${index + 1}`,
          count: set.count,
          correct: set.correct,
        };
      }),
    );

  const series = grouping === "day" ? dailySeries : setSeries;
  const rawMax = Math.max(0, ...series.flatMap(p => [p.count, p.correct]));
  const tickStep = rawMax > 80 ? 20 : rawMax > 30 ? 10 : 5;
  const max = Math.max(tickStep * 2, Math.ceil(rawMax / tickStep) * tickStep);
  const ticks = Array.from({ length: max / tickStep + 1 }, (_, i) => i * tickStep);

  const chartLeft = 48;
  const chartRightPad = 24;
  const chartTop = 52;
  const chartBottom = 222;
  const chartHeight = chartBottom - chartTop;
  const minSlotWidth = series.length <= 4 ? 116 : 90;
  const chartWidth = Math.max(460, chartLeft + chartRightPad + Math.max(series.length, 1) * minSlotWidth);
  const plotWidth = chartWidth - chartLeft - chartRightPad;
  const slotWidth = plotWidth / Math.max(series.length, 1);
  const barWidth = Math.min(28, Math.max(14, Math.floor((slotWidth - 28) / 2)));
  const barGap = 6;
  const hasActiveDayInChart = grouping === "day" && series.some(p => p.date === day.date);

  const distinctSides = new Set(
    day.sets.map(s => s.side).filter((s): s is string => s === "left" || s === "right"),
  );
  const isBilateral = day.side === "both" || distinctSides.size > 1;

  const guideHref = isToday
    ? `/patient/exercises/${day.code}/guide?daily=${day.id}`
    : `/patient/exercises/${day.code}/guide`;
  const backDate = new URL(back, "http://localhost").searchParams.get("date") ?? day.date;

  return (
    <div className={`${styles.page} ${styles.detailPage}`}>
      <div className={styles.detailTopBar}>
        <Link className={styles.back} href={back}>
          <ArrowLeft size={17} aria-hidden="true" />
          <span>กลับหน้าความก้าวหน้า</span>
        </Link>
      </div>

      {/* Home-Mold Focal Hero Header (Emerald-Teal active / Champagne-Gold completed) */}
      <header
        className={styles.detailHero}
        data-complete={isCompleted || undefined}
      >
        <div className={styles.detailHeroTop}>
          <div className={styles.detailHeroLead}>
            <div className={styles.detailHeroMedia}>
              <ExerciseMedia mediaKey={day.mediaKey} name={day.name} variant="hero" zoomable />
            </div>
            <div className={styles.detailHeroCopy}>
              <div className={styles.detailHeroBadges}>
                <span className={styles.detailDateChip}>
                  <CalendarDays size={13} aria-hidden="true" />
                  <span>{isToday ? `วันนี้ · ${shortDate(day.date)}` : shortDate(day.date)}</span>
                </span>
                <span className={styles.detailStatusBadge} data-status={tone}>
                  {isCompleted && <Check size={13} strokeWidth={2.8} aria-hidden="true" />}
                  {tone === "in_progress" && <BookmarkCheck size={13} strokeWidth={2.2} aria-hidden="true" />}
                  <span>{statusLabel(day, data.today)}</span>
                </span>
              </div>

              <div className={styles.detailTitleRow}>
                <h1>{day.name}</h1>
                <Link
                  className={styles.detailInfoBtn}
                  href={guideHref}
                  aria-label={`ดูรายละเอียดท่าฝึก ${day.name}`}
                  title="ดูวิธีฝึกและรายละเอียด"
                >
                  <Info size={16} strokeWidth={2.2} aria-hidden="true" />
                </Link>
              </div>

              <p className={styles.detailHeroSub}>
                เป้าหมาย {day.requiredSets} เซต · {day.targetReps} ครั้ง/เซต · {sideLabel(day.side)}
              </p>
            </div>
          </div>

          {day.canStart && (
            <Link
              className={styles.detailStartBtn}
              href={`/patient/exercises/${encodeURIComponent(day.code)}/camera?daily=${day.id}`}
            >
              <span>{tone === "in_progress" ? "ฝึกต่อ" : "เริ่มฝึกท่านี้"}</span>
              <span className={styles.detailStartArrow} aria-hidden="true">
                <ArrowRight size={17} strokeWidth={2.25} />
              </span>
            </Link>
          )}
        </div>

        <dl className={styles.detailHeroMetrics}>
          <div
            className={styles.heroMetricTile}
            data-accent={isCompleted ? "gold" : day.completedSets > 0 ? "blue" : undefined}
          >
            <dt>เซตที่ครบตามแผน</dt>
            <dd>
              <strong>{day.completedSets}</strong>
              <span>/ {day.requiredSets} เซต</span>
            </dd>
            <span className={styles.heroMetricSub}>
              {isCompleted
                ? "ครบเป้าหมายแล้ว"
                : day.sets.length > 0
                  ? `บันทึกแล้ว ${day.sets.length} เซต`
                  : "ยังไม่มีเซตที่บันทึก"}
            </span>
          </div>

          <div className={styles.heroMetricTile}>
            <dt>จำนวนครั้งที่ทำ</dt>
            <dd>
              <strong>{day.count}</strong>
              <span>ครั้ง</span>
            </dd>
            <span className={styles.heroMetricSub}>
              จากเป้า {dayTargetReps} ครั้ง
            </span>
          </div>

          <div
            className={styles.heroMetricTile}
            data-accent={dayAccuracy !== null && dayAccuracy >= 80 ? "emerald" : undefined}
          >
            <dt>ความถูกต้องของท่า</dt>
            <dd>
              <strong>{dayAccuracy !== null ? `${dayAccuracy}%` : "—"}</strong>
            </dd>
            <span className={styles.heroMetricSub}>
              {day.count > 0 ? `ถูก ${day.correct} จาก ${day.count} ครั้ง` : "รอการบันทึกผล"}
            </span>
          </div>
        </dl>
      </header>

      {/* Section 1: Actual Set Results for Selected Date */}
      <section id="progress-results" className={styles.sectionBlock} aria-labelledby="results-heading">
        <div className={styles.sectionHeader}>
          <div className={styles.sectionTitleGroup}>
            <h2 id="results-heading" className={styles.sectionTitle}>
              ผลการฝึกรายเซต · {isToday ? "วันนี้" : shortDate(day.date)}
            </h2>
            {day.sets.length > 0 && (
              <span className={styles.countPill}>{day.sets.length} เซตที่บันทึก</span>
            )}
          </div>
        </div>

        <div className={styles.result} data-status={tone}>
          {day.angles.length > 0 && (
            <div className={styles.angleBox}>
              {day.angles.map(a => (
                <p key={a.key}>
                  <span>{a.label}:</span>
                  <span>
                    เฉลี่ย <strong>{a.average?.toFixed(1) ?? "—"}{a.average !== null && "°"}</strong>
                    {" · "}สูงสุด <strong>{a.max?.toFixed(1) ?? "—"}{a.max !== null && "°"}</strong>
                  </span>
                </p>
              ))}
            </div>
          )}

          {!day.sets.length ? (
            <div className={styles.detailEmptyState}>
              <p className={styles.detailEmptyTitle}>
                {isToday ? "ยังไม่มีเซตที่บันทึกในวันนี้" : `ไม่มีผลการฝึกที่บันทึกไว้ในวันที่ ${shortDate(day.date)}`}
              </p>
              <p className={styles.detailEmptySub}>
                {day.canStart
                  ? "เริ่มฝึกท่านี้แล้วกดบันทึก เพื่อดูรายละเอียดจำนวนครั้ง ความถูกต้อง และเวลาในแต่ละเซต"
                  : "เลือกวันที่เคยบันทึกผลจากประวัติการฝึกท่านี้ด้านล่างเพื่อดูรายละเอียด"}
              </p>
              {day.canStart && (
                <Link
                  className="ex-cta-primary"
                  href={`/patient/exercises/${encodeURIComponent(day.code)}/camera?daily=${day.id}`}
                >
                  <span>เริ่มฝึกท่านี้</span>
                  <span className="ex-cta-arrow" aria-hidden="true">
                    <ArrowRight size={18} strokeWidth={2.25} />
                  </span>
                </Link>
              )}
            </div>
          ) : (() => {
            const orderedSets = day.sets
              .map((s, index) => ({
                s,
                prior: day.sets.slice(0, index).filter(p => p.side === s.side && p.count >= p.target).length,
              }))
              .sort((a, b) => savedTimeMs(b.s.savedAt) - savedTimeMs(a.s.savedAt) || b.s.id - a.s.id);
            const latestSetId = orderedSets[0]?.s.id ?? -1;

            const renderSetCard = (
              { s, prior }: { s: (typeof orderedSets)[number]["s"]; prior: number },
              hideSidePill = false,
            ) => {
              const setComplete = s.count >= s.target;
              const isLatestSet = isToday && s.id === latestSetId;
              const setPct = s.target > 0 ? Math.min(100, Math.round((s.count / s.target) * 100)) : 0;
              const setAcc = s.count > 0 ? Math.round((s.correct / s.count) * 100) : null;
              const savedTime = shortTime(s.savedAt);
              return (
                <article
                  className={styles.setCard}
                  data-complete={setComplete}
                  data-latest={isLatestSet || undefined}
                  key={s.id}
                >
                  <div className={styles.setCardRow}>
                    <span className={styles.historyBadge} data-complete={setComplete} aria-hidden="true">
                      {setComplete ? <CheckCircle2 size={20} strokeWidth={2.3} /> : <BookmarkCheck size={20} strokeWidth={2.1} />}
                    </span>
                    <div className={styles.setCardMain}>
                      <div className={styles.setHeader}>
                        <div className={styles.setTitleGroup}>
                          <h3>เซตที่ {prior + 1}</h3>
                          {isLatestSet && <span className={styles.latestNewPill}>บันทึกล่าสุด</span>}
                          {!hideSidePill && s.side && s.side !== "none" && (
                            <span className={styles.sideTag}>{sideLabel(s.side)}</span>
                          )}
                          <span className={styles.setStatePill} data-complete={setComplete}>
                            {setComplete && <Check size={12} strokeWidth={2.8} aria-hidden="true" />}
                            <span>{setComplete ? "ครบเป้าเซต" : "บันทึกบางส่วน"}</span>
                          </span>
                        </div>
                        <strong className={styles.setCount}>{s.count} / {s.target} ครั้ง</strong>
                      </div>

                      <div
                        className={styles.miniTrack}
                        role="progressbar"
                        aria-valuenow={Math.min(s.count, s.target)}
                        aria-valuemax={s.target}
                        aria-label={`เซต ${prior + 1} ทำ ${s.count} จาก ${s.target} ครั้ง`}
                      >
                        <div className={styles.miniFill} style={{ width: `${setPct}%` }} />
                      </div>

                      <div className={styles.setMetaRow}>
                        {savedTime && s.savedAt && (
                          <>
                            <span className={styles.setTimestamp}>
                              <Clock size={13} aria-hidden="true" />
                              <time dateTime={s.savedAt}>บันทึก {savedTime}</time>
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>
                          ทำถูก <strong>{s.correct}</strong> ครั้ง
                          {setAcc !== null && ` (${setAcc}%)`}
                        </span>
                        {s.elapsed !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={styles.setClock}>
                              <Timer size={13} aria-hidden="true" />
                              {formatDuration(s.elapsed)}
                            </span>
                          </>
                        )}
                      </div>
                      {!s.count && <p className={styles.setEmptyNote}>บันทึกแล้วโดยยังไม่มีรอบที่ทำครบ</p>}
                    </div>
                  </div>
                </article>
              );
            };

            if (!isBilateral) {
              return <div className={styles.setList}>{orderedSets.map(entry => renderSetCard(entry, false))}</div>;
            }

            const sideGroups: Array<{
              key: string;
              label: string;
              target: number | null;
              completed: number;
              entries: typeof orderedSets;
            }> = (["left", "right"] as const).map(sideKey => {
              const entries = orderedSets.filter(entry => entry.s.side === sideKey);
              const stats = day.sideProgress?.[sideKey];
              const completed = stats?.completed ?? entries.filter(e => e.s.count >= e.s.target).length;
              const target = stats?.target ?? (day.side === "both" ? day.targetSetsPerSide : null);
              return {
                key: sideKey,
                label: sideKey === "left" ? "ข้างซ้าย" : "ข้างขวา",
                target,
                completed,
                entries,
              };
            });

            const unassignedEntries = orderedSets.filter(
              entry => entry.s.side !== "left" && entry.s.side !== "right",
            );
            if (unassignedEntries.length > 0) {
              sideGroups.push({
                key: "other",
                label: "ไม่ระบุข้าง",
                target: null,
                completed: unassignedEntries.filter(e => e.s.count >= e.s.target).length,
                entries: unassignedEntries,
              });
            }

            return (
              <div className={styles.sideGroupsGrid}>
                {sideGroups.map(group => {
                  const sideComplete = group.target !== null && group.target > 0 && group.completed >= group.target;
                  const sideReps = group.entries.reduce((sum, e) => sum + e.s.count, 0);
                  const sideCorrect = group.entries.reduce((sum, e) => sum + e.s.correct, 0);
                  const sideAcc = sideReps > 0 ? Math.round((sideCorrect / sideReps) * 100) : null;
                  return (
                    <section
                      key={group.key}
                      className={styles.sideGroupCard}
                      data-complete={sideComplete || undefined}
                      aria-label={`ผลการฝึก${group.label}`}
                    >
                      <header className={styles.sideGroupHeader}>
                        <div className={styles.sideGroupHeading}>
                          <h3>{group.label}</h3>
                          <p className={styles.sideGroupSub}>
                            {group.entries.length > 0
                              ? `บันทึก ${group.entries.length} เซต · ทำ ${sideReps} ครั้ง${sideAcc !== null ? ` (ถูก ${sideAcc}%)` : ""}`
                              : "ยังไม่มีเซตที่บันทึก"}
                          </p>
                        </div>
                        {group.target !== null ? (
                          <span className={styles.sideGroupPill} data-complete={sideComplete}>
                            {sideComplete && <Check size={12} strokeWidth={2.8} aria-hidden="true" />}
                            <span>{group.completed} / {group.target} เซต</span>
                          </span>
                        ) : (
                          <span className={styles.sideGroupPill} data-complete={false}>
                            <span>{group.entries.length} เซต</span>
                          </span>
                        )}
                      </header>

                      {group.entries.length > 0 ? (
                        <div className={styles.setList}>
                          {group.entries.map(entry => renderSetCard(entry, true))}
                        </div>
                      ) : (
                        <div className={styles.sideGroupEmpty}>
                          <p>ยังไม่มีผลบันทึกสำหรับ{group.label}ใน{isToday ? "วันนี้" : "วันที่เลือก"}</p>
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            );
          })()}
        </div>
      </section>

      {/* Section 2: Clean Dual-Bar Trend Chart */}
      <section className={styles.chart} id="progress-chart" aria-labelledby="chart-heading">
        <div className={styles.chartHeader}>
          <div>
            <h2 id="chart-heading">แนวโน้มจำนวนครั้ง</h2>
            <p className={styles.chartSub}>
              เปรียบเทียบจำนวนครั้งที่ทำทั้งหมดกับจำนวนครั้งที่ทำถูกท่า
            </p>
          </div>

          <div className={styles.chartToolbarRight}>
            <div className={styles.ranges} role="group" aria-label="มุมมองกราฟ">
              <button
                type="button"
                aria-pressed={grouping === "day"}
                onClick={() => setGrouping("day")}
              >
                รายวัน
              </button>
              <button
                type="button"
                aria-pressed={grouping === "set"}
                onClick={() => setGrouping("set")}
              >
                รายเซต
              </button>
            </div>
          </div>
        </div>

        <div className={styles.chartSubBar}>
          {grouping === "day" ? (
            <div className={styles.ranges} role="group" aria-label="ช่วงเวลา">
              {[[7, "7 วัน"], [30, "1 เดือน"], [90, "3 เดือน"], [365, "1 ปี"]].map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={range === value}
                  onClick={() => setRange(Number(value))}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div className={styles.inlineDateSelect}>
              <label htmlFor="progress-chart-date">วันที่ฝึก</label>
              <select
                id="progress-chart-date"
                value={activeDate}
                onChange={e => setSelectedDate(e.target.value)}
                disabled={!dates.length}
              >
                {!dates.length && <option value={day.date}>ยังไม่มีวันที่บันทึก</option>}
                {dates.map(date => (
                  <option key={date} value={date}>{shortDate(date)}</option>
                ))}
              </select>
            </div>
          )}

          <div className={styles.legend}>
            <span><i className={styles.legendSwatchCount} aria-hidden="true" />ทำทั้งหมด</span>
            <span><i className={styles.legendSwatchCorrect} aria-hidden="true" />ทำถูกต้อง</span>
            {hasActiveDayInChart && (
              <span>
                <i className={styles.legendSwatchActiveDay} aria-hidden="true" />
                วันที่กำลังดู ({shortDate(day.date)})
              </span>
            )}
          </div>
        </div>

        {!series.length ? (
          <div className={styles.chartEmpty}>
            <p>ยังไม่มีผลฝึกที่บันทึกในช่วงเวลานี้</p>
          </div>
        ) : (
          <>
            <div
              className={styles.plotScroll}
              tabIndex={series.length > 5 ? 0 : undefined}
              aria-label="กราฟจำนวนครั้ง"
            >
              <svg
                viewBox={`0 0 ${chartWidth} 276`}
                style={{ minWidth: series.length > 5 ? `${chartWidth}px` : undefined }}
                role="img"
                aria-label={`กราฟจำนวนครั้ง ${series.map(p => `${p.label}: ทำทั้งหมด ${p.count} ครั้ง ทำถูกต้อง ${p.correct} ครั้ง`).join(", ")}`}
              >
                {ticks.map(value => {
                  const y = chartBottom - (value / max) * chartHeight;
                  return (
                    <g key={value} data-y-tick={value}>
                      <line
                        x1={chartLeft}
                        x2={chartWidth - chartRightPad}
                        y1={y}
                        y2={y}
                        className={value === 0 ? styles.axisLine : styles.gridLine}
                      />
                      <text x={chartLeft - 10} y={y + 4} textAnchor="end" className={styles.axisTickText}>
                        {value}
                      </text>
                    </g>
                  );
                })}

                {series.map((p, index) => {
                  const cx = chartLeft + slotWidth * index + slotWidth / 2;
                  const countH = Math.max(p.count > 0 ? 4 : 0, (p.count / max) * chartHeight);
                  const correctH = Math.max(p.correct > 0 ? 4 : 0, (p.correct / max) * chartHeight);
                  const countX = cx - barGap / 2 - barWidth;
                  const correctX = cx + barGap / 2;
                  const countY = chartBottom - countH;
                  const correctY = chartBottom - correctH;
                  const isActiveDay = grouping === "day" && p.date === day.date;
                  const isMuted = hasActiveDayInChart && !isActiveDay;
                  const bandW = Math.min(slotWidth - 8, barWidth * 2 + barGap + 28);
                  const pillW = Math.min(slotWidth - 8, 72);
                  return (
                    <g
                      key={p.id}
                      data-active-day={isActiveDay || undefined}
                      className={isMuted ? styles.chartSlotMuted : undefined}
                    >
                      {isActiveDay && (
                        <>
                          <rect
                            x={cx - bandW / 2}
                            y={8}
                            width={bandW}
                            height={chartBottom - 8 + 42}
                            rx={14}
                            className={styles.activeDayBand}
                          />
                          <text
                            x={cx}
                            y={24}
                            textAnchor="middle"
                            className={styles.activeDayTag}
                          >
                            กำลังดู
                          </text>
                        </>
                      )}

                      <rect
                        x={countX}
                        y={countY}
                        width={barWidth}
                        height={countH}
                        rx={6}
                        className={styles.barCount}
                      />
                      <text
                        x={countX + barWidth / 2}
                        y={Math.max(40, countY - 7)}
                        textAnchor="middle"
                        className={styles.barValueCount}
                      >
                        {p.count}
                      </text>

                      <rect
                        x={correctX}
                        y={correctY}
                        width={barWidth}
                        height={correctH}
                        rx={6}
                        className={styles.barCorrect}
                      />
                      <text
                        x={correctX + barWidth / 2}
                        y={Math.max(40, correctY - 7)}
                        textAnchor="middle"
                        className={styles.barValueCorrect}
                      >
                        {p.correct}
                      </text>

                      {isActiveDay ? (
                        <>
                          <rect
                            x={cx - pillW / 2}
                            y={chartBottom + 12}
                            width={pillW}
                            height={24}
                            rx={12}
                            className={styles.activeDayAxisPill}
                          />
                          <text
                            x={cx}
                            y={chartBottom + 28}
                            textAnchor="middle"
                            className={styles.activeDayAxisText}
                          >
                            {p.shortLabel}
                          </text>
                        </>
                      ) : (
                        <text
                          x={cx}
                          y={chartBottom + 28}
                          textAnchor="middle"
                          className={styles.axisLabelText}
                        >
                          {p.shortLabel}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            <details className={styles.tableDetails}>
              <summary>ดูตัวเลขตาม{grouping === "day" ? "วันที่" : "เซต"} ({series.length})</summary>
              <div className={styles.tableDetailsList}>
                {series.map(p => {
                  const isActiveDay = grouping === "day" && p.date === day.date;
                  return (
                    <p key={p.id} data-current={isActiveDay || undefined}>
                      <strong>
                        {p.label}
                        {isActiveDay && <span className={styles.tableCurrentBadge}>กำลังดู</span>}
                      </strong>
                      <span>ทำทั้งหมด {p.count} ครั้ง · ทำถูกต้อง {p.correct} ครั้ง</span>
                    </p>
                  );
                })}
              </div>
            </details>
          </>
        )}
      </section>

      {/* Section 3: Exercise-scoped Date History (clean, non-redundant) */}
      <ExerciseDateHistory
        days={exerciseDays}
        currentDayId={day.id}
        backDate={backDate}
        todayDate={data.today}
      />
    </div>
  );
}
