"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, CheckCheck, UserRound } from "lucide-react";
import type { NotificationInbox } from "@/lib/notification-types";

export function DoctorNotifications() {
  const path = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [inbox, setInbox] = useState<NotificationInbox>({ items: [], unread: 0, throughId: 0 });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const refreshVersion = useRef(0);
  const { items, unread } = inbox;
  const open = openPath === path;

  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    try {
      const response = await fetch("/api/doctor/notifications", { cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      const next: NotificationInbox = await response.json();
      if (version !== refreshVersion.current) return;
      setInbox(next);
      setLoaded(true);
      setError("");
    } catch { if (version === refreshVersion.current) setError("โหลดการแจ้งเตือนไม่สำเร็จ กรุณาลองใหม่"); }
  }, []);

  useEffect(() => {
    const update = () => { if (document.visibilityState === "visible") void refresh(); };
    update();
    const interval = window.setInterval(update, 30000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", update); document.removeEventListener("visibilitychange", update); };
  }, [refresh]);

  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpenPath(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenPath(null);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle() {
    setOpenPath(open ? null : path);
    if (!open) void refresh();
  }

  async function markRead(selection: { id: number } | { throughId: number }, href?: string) {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/doctor/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(selection), signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      await refresh();
      if (href) { setOpenPath(null); router.push(href); }
    } catch { setError("บันทึกสถานะอ่านไม่สำเร็จ กรุณาลองใหม่"); }
    finally { setBusy(false); }
  }

  return (
    <div
      className="doctor-notify"
      ref={wrapRef}
    >
      <button
        ref={triggerRef}
        type="button"
        className="icon-command doctor-notify-trigger"
        aria-label={unread ? `การแจ้งเตือน ${unread} รายการใหม่` : "การแจ้งเตือน"}
        title="การแจ้งเตือน"
        aria-expanded={open}
        aria-controls="doctor-notifications"
        aria-haspopup="dialog"
        onClick={toggle}
      >
        <Bell size={22} aria-hidden="true" />
        {unread > 0 && <span className="doctor-notify-badge" aria-hidden="true">{unread}</span>}
      </button>

      {open && (
        <div
          ref={panelRef}
          id="doctor-notifications"
          className="doctor-notify-panel"
          role="dialog"
          aria-labelledby="doctor-notifications-title"
          tabIndex={-1}
        >
          <header className="doctor-notify-head">
            <div>
              <h2 id="doctor-notifications-title">การแจ้งเตือน</h2>
              <p>{unread ? `${unread} รายการใหม่` : loaded ? "ไม่มีรายการใหม่" : "กำลังโหลด…"}</p>
            </div>
            <button type="button" className="doctor-notify-readall" onClick={() => void markRead({ throughId: inbox.throughId })} disabled={busy || unread === 0}>
              <CheckCheck size={16} aria-hidden="true" />
              อ่านทั้งหมด
            </button>
          </header>

          {error && <div className="doctor-notify-status" role="alert">{error} <button type="button" onClick={() => void refresh()}>ลองใหม่</button></div>}
          {!error && loaded && !items.length && <p className="doctor-notify-status">ยังไม่มีการแจ้งเตือนคนไข้ใหม่</p>}
          <ul className="doctor-notify-list" aria-busy={busy}>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`doctor-notify-item${item.unread ? " is-unread" : ""}`}
                  disabled={busy}
                  onClick={() => void markRead({ id: item.id }, item.href)}
                >
                  <span className="doctor-notify-icon" aria-hidden="true">
                    <UserRound size={18} />
                  </span>
                  <span className="doctor-notify-copy">
                    <strong>{item.title}</strong>
                    <span>{item.body}</span>
                    <small><time dateTime={item.createdAt}>{new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(item.createdAt))}</time></small>
                  </span>
                  {item.unread && <span className="doctor-notify-dot" aria-hidden="true" />}
                  {item.unread && <span className="sr-only">ยังไม่อ่าน</span>}
                </button>
              </li>
            ))}
          </ul>

          <footer className="doctor-notify-foot">
            <Link href="/doctor" onClick={() => setOpenPath(null)}>ไปที่รายชื่อผู้ป่วย</Link>
          </footer>
        </div>
      )}
    </div>
  );
}
