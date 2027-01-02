"use client";

import { useEffect, useRef } from "react";
import { CheckCircle2, ShieldAlert, Sparkles, X } from "lucide-react";
import { poseOverlayConfig } from "@/lib/pose/overlay-config";
import styles from "./skeleton-color-guide.module.css";

const colors = [
  {
    status: "tracking-lost",
    badge: "สีเทา",
    title: "กำลังจัดท่า / ยังไม่พร้อม",
    text: "ปรับท่านั่งหรือมุมกล้องตามคำแนะนำ จนโครงร่างเปลี่ยนเป็นสีฟ้า",
  },
  {
    status: "ready",
    badge: "สีฟ้า",
    title: "ท่าพร้อมฝึกแล้ว",
    text: "ท่าเตรียมถูกต้องและพร้อมเริ่มฝึก ค่อย ๆ เหยียดขาขึ้นสู่เป้าหมาย",
  },
  {
    status: "target-reached",
    badge: "สีเขียว",
    title: "ถึงช่วงเป้าหมายแล้ว",
    text: "เหยียดขาถึงเป้าหมายถูกต้อง ค่อย ๆ ลดขากลับสู่ท่าเริ่มต้นเพื่อครบ 1 ครั้ง",
  },
] as const;

type ColorStatus = (typeof colors)[number]["status"];

/** Modern anatomical side-view seated rehab skeleton preview on a dark camera stage. */
function RehabSkeletonIllustration({ status }: { status: ColorStatus }) {
  const stroke = poseOverlayConfig.statusColors[status];
  // Anatomical seated side-view coordinates:
  // shoulder (32, 34), hip (32, 60), knee (58, 60), ankle varies by posture stage.
  const isTarget = status === "target-reached";
  const isReady = status === "ready";
  const shoulder = isTarget ? [31, 34] : isReady ? [31, 34] : [36, 36];
  const hip = [31, 60];
  const knee = [56, 60];
  const ankle = isTarget ? [84, 57] : isReady ? [58, 86] : [50, 84];
  const head = isTarget ? [33, 18] : isReady ? [33, 18] : [40, 21];

  return (
    <div className={styles.stage} data-status={status} aria-hidden="true">
      <svg className={styles.skeletonSvg} viewBox="0 0 104 102" fill="none">
        {/* Subtle seated chair silhouette */}
        <path
          d="M21 38V68H50M24 68V90M46 68V90"
          stroke="rgb(255 255 255 / 16%)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Ground guide line */}
        <line x1="14" y1="90" x2="90" y2="90" stroke="rgb(255 255 255 / 12%)" strokeWidth="2" strokeLinecap="round" />
        {/* Dark outline pass for crisp contrast */}
        <g stroke="#0b151c" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
          <path d={`M${shoulder[0]} ${shoulder[1]}L${hip[0]} ${hip[1]}L${knee[0]} ${knee[1]}L${ankle[0]} ${ankle[1]}`} />
        </g>
        {/* Active semantic bone chain */}
        <g stroke={stroke} strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round">
          <path d={`M${shoulder[0]} ${shoulder[1]}L${hip[0]} ${hip[1]}L${knee[0]} ${knee[1]}L${ankle[0]} ${ankle[1]}`} />
        </g>
        {/* Head */}
        <circle cx={head[0]} cy={head[1]} r="7.5" fill={stroke} stroke="#0b151c" strokeWidth="2.5" opacity="0.92" />
        {/* Precision joint nodes (shoulder, hip, knee, ankle) */}
        {[shoulder, hip, knee, ankle].map(([x, y], idx) => (
          <g key={idx}>
            <circle cx={x} cy={y} r="6.5" fill={stroke} opacity="0.22" />
            <circle cx={x} cy={y} r="4.2" fill="#ffffff" stroke={stroke} strokeWidth="2.4" />
          </g>
        ))}
      </svg>
    </div>
  );
}

export function SkeletonColorLegend() {
  return (
    <ul className={styles.colors}>
      {colors.map(item => (
        <li key={item.status} data-status={item.status}>
          <RehabSkeletonIllustration status={item.status} />
          <div className={styles.itemCopy}>
            <span className={styles.colorTag} data-status={item.status}>
              <span className={styles.colorDot} aria-hidden="true" />
              {item.badge}
            </span>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SkeletonColorGuide() {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="skeleton-guide-title"
      aria-describedby="skeleton-guide-description"
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
    >
      <header className={styles.header}>
        <div className={styles.headerMain}>
          <span className={styles.headerIcon} aria-hidden="true">
            <Sparkles size={20} strokeWidth={2.2} />
          </span>
          <div>
            <h2 ref={heading} tabIndex={-1} id="skeleton-guide-title">รู้จักสีโครงร่างบนหน้าจอ</h2>
            <p id="skeleton-guide-description" className={styles.description}>
              ดูสีเส้นโครงร่างบนภาพกล้อง เพื่อรู้จังหวะพร้อมฝึกและช่วงที่ทำได้ถูกต้อง
            </p>
          </div>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          aria-label="ปิดคำแนะนำสีโครงร่าง"
          onClick={() => dialog.current?.close()}
        >
          <X size={18} strokeWidth={2.3} aria-hidden="true" />
        </button>
      </header>

      <div className={styles.body}>
        <SkeletonColorLegend />
        <div className={styles.safetyNote}>
          <ShieldAlert size={18} strokeWidth={2.1} aria-hidden="true" />
          <p>หากโครงร่างหาย ให้ถอยห่างหรือปรับมุมกล้องให้เห็นข้อต่อครบ ทำช้า ๆ ตามกำลัง หากเจ็บหรือเวียนศีรษะให้หยุดพักทันที</p>
        </div>
      </div>

      <form method="dialog" className={styles.actions}>
        <button type="submit" className={styles.primaryBtn}>
          <CheckCircle2 size={18} strokeWidth={2.3} aria-hidden="true" />
          <span>เข้าใจแล้ว เริ่มเตรียมกล้อง</span>
        </button>
        <p className={styles.hint}>เปิดดูอีกครั้งได้ทุกเมื่อที่ปุ่ม “รายละเอียดท่า” มุมขวาบน</p>
      </form>
    </dialog>
  );
}
