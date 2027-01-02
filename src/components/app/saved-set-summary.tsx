import styles from "./saved-set-summary.module.css";
export const savedSetDialogClass = styles.dialog;
import Link from "next/link";
import { ArrowRight, Award, BookmarkCheck, Check, TrendingUp } from "lucide-react";
import type { SavedSet } from "@/lib/pose/types";

export function SavedSetSummary({ summary, targetReps, targetSets, resultHref = "/patient/progress", onContinue, onProgress }: {
  summary: SavedSet | null; targetReps: number; targetSets: number; resultHref?: string; onContinue: () => void; onProgress?: () => Promise<void>;
}) {
  const complete = summary?.setCompleted === true;
  const dayComplete = summary?.dayCompleted === true;
  const plannedSets = summary?.targetSets ?? targetSets;
  const plannedReps = summary?.targetReps ?? targetReps;
  const accuracy = summary && summary.reps > 0 ? Math.round((summary.correctReps / summary.reps) * 100) : null;

  return (
    <div className={styles.summary} data-complete={complete}>
      <div className={styles.hero} data-complete={complete}>
        <div className={styles.medallion} data-complete={complete} aria-hidden="true">
          {dayComplete ? <Award size={28} strokeWidth={2.4} /> : complete ? <Check size={28} strokeWidth={3} /> : <BookmarkCheck size={26} strokeWidth={2.2} />}
        </div>
        <span className={styles.badge} data-complete={complete}>
          {dayComplete ? "ครบแผนวันนี้แล้ว" : complete ? "ครบเป้าหมายเซตนี้" : "บันทึกบางส่วนแล้ว"}
        </span>
        <h2 id="saved-set-title">
          {dayComplete ? "ทำครบแผนวันนี้แล้ว" : complete ? "เยี่ยมมาก! ทำครบเซตแล้ว" : "บันทึกผลการฝึกแล้ว"}
        </h2>
        <p className={styles.setNumber}>เซตที่ {summary?.setNumber ?? "—"} จาก {plannedSets}</p>
        {!complete && summary && (
          <p className={styles.note}>ทำได้ {summary.reps} จาก {plannedReps} ครั้ง สามารถฝึกต่อให้ครบเซตได้ทันที</p>
        )}
      </div>

      <div className={styles.body}>
        <div className={styles.stats}>
          <div className={styles.statTile} data-complete={complete}>
            <span>จำนวนครั้งที่ทำ</span>
            <strong>{summary?.reps ?? "—"} / {plannedReps}</strong>
          </div>
          <div className={styles.statTile}>
            <span>ทำถูกท่า</span>
            <strong>
              {summary?.correctReps ?? "—"}
              {accuracy !== null && <small>{accuracy}%</small>}
            </strong>
          </div>
        </div>

        <div className={styles.actions}>
          {dayComplete ? (
            <Link autoFocus className={styles.primaryBtn} href="/patient">
              <span>กลับหน้าหลัก</span>
              <ArrowRight size={18} strokeWidth={2.3} aria-hidden="true" />
            </Link>
          ) : complete && summary?.exerciseCompleted ? (
            <Link autoFocus className={styles.primaryBtn} href="/patient">
              <span>กลับหน้าหลัก</span>
              <ArrowRight size={18} strokeWidth={2.3} aria-hidden="true" />
            </Link>
          ) : (
            <button type="button" autoFocus className={styles.primaryBtn} onClick={onContinue}>
              <span>{complete ? "เริ่มเซตถัดไป" : "ทำต่อเซตนี้"}</span>
              <ArrowRight size={18} strokeWidth={2.3} aria-hidden="true" />
            </button>
          )}
          <Link
            className={styles.secondaryBtn}
            prefetch={false}
            href={resultHref}
            onClick={event => {
              // Reload server data after an API save; don't reuse a previously visited RSC result.
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              if (onProgress) { void onProgress(); return; }
              window.location.href = new URL(resultHref, window.location.origin).href;
            }}
          >
            <TrendingUp size={17} strokeWidth={2.2} aria-hidden="true" />
            <span>ดูผลการฝึกวันนี้</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
