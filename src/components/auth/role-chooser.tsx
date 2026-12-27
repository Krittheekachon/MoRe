"use client";

import { MoreLogo } from "@/components/ui/more-logo";
import Link from "next/link";
import { ArrowRight, Stethoscope, UserRound } from "lucide-react";
import { DisplaySettings } from "@/components/app/display-settings";

export function RoleChooser() {
  return (
    <main className="role-page">
      <section className="role-panel" aria-labelledby="role-heading">
        <MoreLogo size="hero" className="role-logo" />

        <header className="role-heading">
          <p className="role-eyebrow">ระบบฟื้นฟูผู้ป่วยโรคหลอดเลือดสมอง</p>
          <h1 id="role-heading">ยินดีต้อนรับ</h1>
          <p className="role-question">กรุณาเลือกว่าคุณเป็นใคร</p>
        </header>

        <div className="role-options">
          <Link href="/login" className="role-option role-option--patient">
            <span className="role-icon"><UserRound size={30} aria-hidden="true" /></span>
            <span className="role-text">
              <strong>ผู้ป่วย</strong>
              <small>สำหรับผู้ที่ฝึกฟื้นฟูกับ MoRe</small>
            </span>
            <ArrowRight className="role-arrow" size={26} aria-hidden="true" />
          </Link>

          <Link href="/doctor/login" className="role-option role-option--staff">
            <span className="role-icon"><Stethoscope size={30} aria-hidden="true" /></span>
            <span className="role-text">
              <strong>บุคลากรทางการแพทย์</strong>
              <small>สำหรับแพทย์และนักกายภาพ</small>
            </span>
            <ArrowRight className="role-arrow" size={26} aria-hidden="true" />
          </Link>
        </div>

        <p className="role-help">ไม่แน่ใจ? สอบถามเจ้าหน้าที่ที่ดูแลคุณได้เลย</p>
      </section>

      <p className="role-footer">MoRe · ระบบฟื้นฟูผู้ป่วยโรคหลอดเลือดสมอง</p>

      <div className="role-settings"><DisplaySettings /></div>
    </main>
  );
}
