"use client";

import { useEffect, useRef } from "react";
import { poseOverlayConfig } from "@/lib/pose/overlay-config";
import styles from "./skeleton-color-guide.module.css";

const colors = [
  { status: "tracking-lost", title: "สีเทา · ปกติ", text: "อยู่ระหว่างเตรียมท่าหรือเคลื่อนไหว ยังไม่ถึงช่วงเป้าหมาย ให้ทำตามคำแนะนำบนหน้าจอ" },
  { status: "target-reached", title: "สีเขียว · ทำได้ถูกต้อง", text: "เคลื่อนไหวถึงช่วงเป้าหมายแล้ว ค่อย ๆ กลับสู่ท่าเริ่มต้นเพื่อให้ครบ 1 ครั้ง" },
] as const;

export function SkeletonColorLegend() {
  return <ul className={styles.colors}>
    {colors.map(item => <li key={item.status}>
      <svg className={styles.skeleton} style={{ color: poseOverlayConfig.statusColors[item.status] }} width="52" height="68" viewBox="0 0 52 68" fill="none" aria-hidden="true">
        <g stroke="var(--foreground)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M26 21V39M12 28L26 21L40 28M26 39L15 59M26 39L38 59" />
        </g>
        <g stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M26 21V39M12 28L26 21L40 28M26 39L15 59M26 39L38 59" />
          <circle cx="26" cy="10" r="5" />
        </g>
      </svg>
      <div><h3>{item.title}</h3><p>{item.text}</p></div>
    </li>)}
  </ul>;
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

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="skeleton-guide-title" aria-describedby="skeleton-guide-description">
    <div className={styles.content}>
      <p className={styles.eyebrow}>ก่อนเริ่มฝึก</p>
      <h2 ref={heading} tabIndex={-1} id="skeleton-guide-title">รู้จักสีโครงร่างบนหน้าจอ</h2>
      <p id="skeleton-guide-description" className={styles.description}>เส้นและจุดบนภาพกล้องช่วยบอกสถานะระหว่างฝึก อ่านสีควบคู่กับคำแนะนำบนหน้าจอ</p>
      <SkeletonColorLegend />
      <p className={styles.note}>หากโครงร่างหาย ให้ปรับตัวหรือกล้องให้เห็นข้อต่อครบ ทำท่าช้า ๆ ตามกำลัง หากเจ็บ เวียนศีรษะ หรือมีอาการผิดปกติ ให้หยุดฝึก</p>
    </div>
    <form method="dialog" className={styles.actions}>
      <button type="submit" className="command primary">เข้าใจแล้ว</button>
      <p>ดูคำอธิบายสีอีกครั้งได้ใน “รายละเอียดท่า”</p>
    </form>
  </dialog>;
}
