"use client";

import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Phone,
  Stethoscope,
  User,
} from "lucide-react";
import { calculateAge } from "@/lib/birth-date";
import { sexLabel as sexLabels, strokeLabel as strokeLabels } from "@/lib/demo-data";
import type { staffPatientData } from "@/lib/doctor-service";
import styles from "./doctor-clinical.module.css";

type PatientData = Awaited<ReturnType<typeof staffPatientData>>;

export function DoctorPatientHeader({
  profile,
  plan,
  treatmentStatus,
  activeTab,
  backHref = "/doctor",
  backLabel = "รายชื่อผู้ป่วย",
  subCrumb,
}: {
  profile: PatientData["profile"];
  plan: PatientData["plan"];
  treatmentStatus?: PatientData["treatmentStatus"];
  activeTab: "profile" | "assessments" | "plan";
  backHref?: string;
  backLabel?: string;
  subCrumb?: string;
}) {
  const age = profile.date_of_birth ? calculateAge(profile.date_of_birth) : null;
  const normalizedSex = profile.sex?.trim().toLowerCase() ?? "";
  const sexText = profile.sex ? sexLabels[normalizedSex] || profile.sex : null;
  const normalizedStroke = profile.stroke_type?.trim().toLowerCase() ?? "";
  const strokeText = profile.stroke_type ? strokeLabels[normalizedStroke] || profile.stroke_type : null;
  const cleanPlanName = plan?.name ? plan.name.replace(/^DEMO\s+/, "") : null;

  const base = `/doctor/patients/${profile.patient_id}`;
  const tabLabel =
    activeTab === "profile"
      ? "ข้อมูลผู้ป่วย"
      : activeTab === "assessments"
        ? "ผลการฟื้นฟูและความก้าวหน้า"
        : "แผนและเกณฑ์การฝึก";

  return (
    <div className={styles.headerBlock}>
      <div className={styles.topUtilityRow}>
        <Link href={backHref} className={styles.backPill}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>

        <nav className={styles.breadcrumb} aria-label="ตำแหน่งหน้าปัจจุบัน">
          <Link href="/doctor">รายชื่อผู้ป่วย</Link>
          <span aria-hidden="true">/</span>
          <Link href={base}>{profile.full_name}</Link>
          <span aria-hidden="true">/</span>
          {subCrumb ? (
            <>
              <Link href={`${base}/assessments`}>ผลการฟื้นฟู</Link>
              <span aria-hidden="true">/</span>
              <strong>{subCrumb}</strong>
            </>
          ) : (
            <strong>{tabLabel}</strong>
          )}
        </nav>
      </div>

      <header className={styles.patientHero} aria-label="ข้อมูลผู้ป่วยโดยย่อ">
        <div className={styles.patientHeroMain}>
          <div className={styles.patientHeroAvatar} aria-hidden="true">
            <User size={28} strokeWidth={1.8} />
          </div>
          <div className={styles.patientHeroIdentity}>
            <div className={styles.patientHeroTitleRow}>
              <span className={styles.hnBadge}>HN {profile.hn || "-"}</span>
              <h1>{profile.full_name}</h1>
            </div>
            <div className={styles.patientHeroMeta}>
              {age !== null && <span>อายุ {age} ปี</span>}
              {sexText && <span>{sexText}</span>}
              {strokeText && (
                <span className={styles.heroMetaChip}>
                  <Stethoscope size={13} aria-hidden="true" />
                  <span>{strokeText}</span>
                </span>
              )}
              {profile.phone && (
                <span className={styles.heroMetaChip}>
                  <Phone size={13} aria-hidden="true" />
                  <span>{profile.phone}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className={styles.patientHeroRight}>
          {cleanPlanName ? (
            <Link
              href={`${base}/plan`}
              className={styles.heroPlanChip}
              title={`แผนการฝึกปัจจุบัน: ${cleanPlanName}`}
            >
              <ClipboardList size={15} aria-hidden="true" />
              <span>{cleanPlanName}</span>
            </Link>
          ) : treatmentStatus === "ended" ? (
            <span className={styles.heroEndedChip} title="ผู้ป่วยสิ้นสุดการรักษาแล้ว">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>สิ้นสุดการรักษา</span>
            </span>
          ) : (
            <Link href={`${base}/plan`} className={styles.heroNoPlanChip}>
              <AlertCircle size={15} aria-hidden="true" />
              <span>ยังไม่ได้มอบหมายแผน</span>
            </Link>
          )}
        </div>
      </header>

      <nav className={styles.clinicalTabs} aria-label="แท็บข้อมูลผู้ป่วย">
        <Link
          href={base}
          className={styles.clinicalTab}
          aria-current={activeTab === "profile" ? "page" : undefined}
        >
          <User size={16} aria-hidden="true" />
          <span>ข้อมูลผู้ป่วย</span>
        </Link>
        <Link
          href={`${base}/assessments`}
          className={styles.clinicalTab}
          aria-current={activeTab === "assessments" ? "page" : undefined}
        >
          <Activity size={16} aria-hidden="true" />
          <span>ผลการฟื้นฟูและความก้าวหน้า</span>
        </Link>
        <Link
          href={`${base}/plan`}
          className={styles.clinicalTab}
          aria-current={activeTab === "plan" ? "page" : undefined}
        >
          <ClipboardList size={16} aria-hidden="true" />
          <span>แผนและเกณฑ์การฝึก</span>
        </Link>
      </nav>
    </div>
  );
}
