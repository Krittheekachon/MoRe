"use client";

import { MoreLogo } from "@/components/ui/more-logo";
import { DoctorShell } from "./doctor-shell";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Home, UserRound, UsersRound, ClipboardList, ArrowLeft, Settings, X } from "lucide-react";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useDemo } from "./demo-provider";
import { LogoutButton } from "./logout-button";
import { DisplaySettings, useTrainingAudioSettings } from "./display-settings";
import type { PatientProfile } from "@/lib/demo-data";
import { NavDebug } from "./nav-debug";

function PatientShell({ children, doctor = false, patientProfile, demo = false }: { children: ReactNode; doctor?: boolean; patientProfile?: PatientProfile; demo?: boolean }) {
  const path = usePathname();
  const cameraPage = /\/exercises\/[^/]+\/camera$/.test(path);
  const { profiles } = useDemo();
  const displaySettings = useTrainingAudioSettings();
  const patient = patientProfile || profiles[0];
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const navigationRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const shell = shellRef.current, navigation = navigationRef.current;
    if (doctor || !shell || !navigation) return;
    // Measured height includes safe-area padding once, without a bottom offset.
    const update = () => shell.style.setProperty("--patient-navigation-height", `${navigation.getBoundingClientRect().height}px`);
    const observer = new ResizeObserver(update);
    observer.observe(navigation);
    update();
    return () => { observer.disconnect(); shell.style.removeProperty("--patient-navigation-height"); };
  }, [doctor]);
  const nav = doctor
    ? [{ href: "/doctor", label: "ผู้ป่วย", icon: UsersRound }, { href: "/doctor/templates", label: "แผนกลาง", icon: ClipboardList }]
    : [{ href: "/patient", label: "หน้าหลัก", icon: Home }, { href: "/patient/exercises", label: "ท่าฝึก", icon: ClipboardList }, { href: "/patient/progress", label: "ความก้าวหน้า", icon: CalendarDays }, { href: "/patient/profile", label: "โปรไฟล์", icon: UserRound }];
  return <div ref={shellRef} className={`system-app ${doctor ? "doctor-app" : "patient-app"} ${cameraPage ? "camera-workspace" : ""}`}>
    {process.env.NODE_ENV === "development" && !doctor && !cameraPage && <Suspense fallback={null}><NavDebug key={path} /></Suspense>}
    <a className="skip-link" href="#workspace-content">ข้ามไปเนื้อหา</a>
    <header className="app-topbar">
      {doctor && <button ref={menuRef} className="icon-command mobile-menu" aria-label={menuOpen ? "ปิดเมนู" : "เปิดเมนู"} title={menuOpen ? "ปิดเมนู" : "เปิดเมนู"} aria-expanded={menuOpen} aria-controls="workspace-navigation" onClick={() => setMenuOpen(v => !v)}>{menuOpen ? <X size={22} /> : <Settings size={22} />}</button>}
      <Link className="app-brand" href={doctor ? "/doctor" : "/patient"}><MoreLogo size="navigation" tagline /></Link>
      <span className="app-role">{doctor ? "แพทย์ / นักกายภาพ" : "ผู้ป่วย"}</span>
      {demo && <span className="demo-label" aria-label="DEMO สังเคราะห์">DEMO<span className="demo-label-detail"> สังเคราะห์</span></span>}
      <div className="app-logout">
        {!doctor && <DisplaySettings className="mobile-topbar-settings" />}
        <LogoutButton compact={doctor} destination={doctor ? "/doctor/login" : "/"} />
      </div>
    </header>
    <aside className="app-sidebar">
      {!doctor && <Link className="app-brand sidebar-brand" href="/patient"><MoreLogo size="navigation" tagline /></Link>}
      <nav ref={navigationRef} id="workspace-navigation" className="app-navigation" data-open={menuOpen} aria-label={doctor ? "เมนูแพทย์" : "เมนูผู้ป่วย"} onKeyDown={event => { if (event.key === "Escape") { setMenuOpen(false); menuRef.current?.focus(); } }}>
      {nav.map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={() => setMenuOpen(false)} aria-current={(href === "/doctor" ? path === href || path.startsWith("/doctor/patients/") : href === "/patient" ? path === href : href === "/patient/exercises" ? path.startsWith(href) || path === "/patient/plan" : path.startsWith(href)) ? "page" : undefined}><Icon size={20} /><span>{label}</span></Link>)}
    </nav>
      {!doctor && (
        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-display-btn"
            aria-haspopup="dialog"
            onClick={event => displaySettings.open(event.currentTarget)}
          >
            <Settings size={20} aria-hidden="true" />
            <span>การแสดงผลและเสียง</span>
          </button>
          <Link className="sidebar-patient" href="/patient/profile">
            <span className="patient-avatar"><UserRound size={22} /></span>
            <span><strong>{patient.full_name}</strong><small>ผู้ป่วย{patient.hn && ` · ${patient.hn}`}</small></span>
          </Link>
        </div>
      )}
    </aside>
    <main id="workspace-content" tabIndex={-1} className="app-main">{children}</main>
  </div>;
}
export function PageHeading({ title, subtitle, back, backLabel = "กลับ", children }: { title: string; subtitle?: string; back?: string; backLabel?: string; children?: ReactNode }) {
  return <header className="page-heading">{back && <Link className="back-command" href={back}><ArrowLeft size={18} /> {backLabel}</Link>}<div className="heading-line"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{children}</div></header>;
}
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><ClipboardList size={32} aria-hidden="true" /><h2>{title}</h2>{children}</div>;
}

export function AppShell(props: Parameters<typeof PatientShell>[0]) {
  return props.doctor ? <DoctorShell {...props} /> : <PatientShell {...props} />;
}
