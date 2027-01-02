"use client";

import { MoreLogo } from "@/components/ui/more-logo";
import Link from "next/link";
import { ArrowRight, Settings, Stethoscope, UserRound } from "lucide-react";
import { useTrainingAudioSettings } from "@/components/app/display-settings";

export function RoleChooser() {
  const settings = useTrainingAudioSettings();

  return (
    <main className="role-page">
      <section className="role-stage" aria-labelledby="role-heading">
        <header className="role-header">
          <MoreLogo size="hero" className="role-logo" />
          <h1 id="role-heading" className="role-title">
            ระบบฟื้นฟูผู้ป่วยโรคหลอดเลือดสมอง
          </h1>
        </header>

        <nav className="role-options" aria-label="เลือกประเภทผู้ใช้งาน">
          <Link href="/login" className="role-option role-option--patient">
            <span className="role-option-head">
              <span className="role-icon">
                <UserRound size={26} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <span className="role-arrow-badge" aria-hidden="true">
                <ArrowRight className="role-arrow" size={18} strokeWidth={2.25} />
              </span>
            </span>
            <span className="role-text">
              <strong>ผู้ป่วย</strong>
              <small>สำหรับผู้ที่ฝึกฟื้นฟูกับ MoRe</small>
            </span>
          </Link>

          <Link href="/doctor/login" className="role-option role-option--staff">
            <span className="role-option-head">
              <span className="role-icon">
                <Stethoscope size={26} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <span className="role-arrow-badge" aria-hidden="true">
                <ArrowRight className="role-arrow" size={18} strokeWidth={2.25} />
              </span>
            </span>
            <span className="role-text">
              <strong>บุคลากรทางการแพทย์</strong>
              <small>สำหรับแพทย์และนักกายภาพ</small>
            </span>
          </Link>
        </nav>

        <button
          type="button"
          className="role-settings-pill"
          aria-haspopup="dialog"
          onClick={event => settings.open(event.currentTarget)}
        >
          <Settings size={18} aria-hidden="true" />
          <span>ปรับการแสดงผลและเสียง</span>
        </button>
      </section>
    </main>
  );
}
