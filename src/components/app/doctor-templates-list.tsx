"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Info,
  Layers,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  UsersRound,
  X,
} from "lucide-react";
import { DoctorCourseEditorModal } from "./doctor-course-editor-modal";
import styles from "./doctor-clinical.module.css";

export type TemplateItem = {
  id: number;
  template_code: string;
  name_th: string;
  description: string | null;
  version_number: number;
  is_active: boolean;
  created_at: string | Date;
  updated_at: string | Date;
  creator?: {
    display_name: string;
    role: string;
  } | null;
  _count?: {
    plans: number;
  };
  exercises: Array<{
    id: number;
    exercise_id: number;
    sort_order?: number;
    selected_side: string | null;
    target_sets: number;
    target_reps_per_set: number;
    sessions_per_day: number;
    schedule_type: string;
    instructions: string | null;
    weekdays: Array<{ weekday: number }>;
    exercise: {
      code?: string;
      name_th: string;
    };
  }>;
};

export type CatalogItem = {
  id: number;
  code?: string;
  name_th: string;
  supports_side_selection: boolean;
};

const WEEKDAY_NAMES: Record<number, string> = {
  1: "จ.",
  2: "อ.",
  3: "พ.",
  4: "พฤ.",
  5: "ศ.",
  6: "ส.",
  7: "อา.",
};

function formatThaiDateTime(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return "-";
  const d = new Date(dateInput);
  if (!Number.isFinite(d.getTime())) return "-";
  const datePart = new Intl.DateTimeFormat("th-TH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    calendar: "buddhist",
    timeZone: "Asia/Bangkok",
  }).format(d);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const h = parts.find(p => p.type === "hour")?.value;
  const m = parts.find(p => p.type === "minute")?.value;
  return h && m ? `${datePart} · ${h}:${m} น.` : datePart;
}

export function DoctorTemplateListView({
  templates,
  catalog,
}: {
  templates: TemplateItem[];
  catalog: CatalogItem[];
}) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<TemplateItem | null>(null);

  const [deletingTarget, setDeletingTarget] = useState<TemplateItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [notice, setNotice] = useState("");
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (deletingTarget) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [deletingTarget]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(template => {
      const name = template.name_th.toLowerCase();
      const desc = (template.description || "").toLowerCase();
      const exerciseMatch = template.exercises.some(e => e.exercise.name_th.toLowerCase().includes(q));
      return name.includes(q) || desc.includes(q) || exerciseMatch;
    });
  }, [templates, searchQuery]);

  const totalActiveAssigned = useMemo(
    () => templates.reduce((sum, t) => sum + (t._count?.plans ?? 0), 0),
    [templates],
  );

  function handleOpenCreate() {
    setEditingTemplate(null);
    setIsModalOpen(true);
  }

  function handleOpenEdit(template: TemplateItem) {
    setEditingTemplate(template);
    setIsModalOpen(true);
  }

  function handleCloseModal() {
    setIsModalOpen(false);
    setEditingTemplate(null);
  }

  function openDeleteConfirm(template: TemplateItem) {
    setDeleteError("");
    setNotice("");
    setDeletingTarget(template);
  }

  function closeDeleteConfirm() {
    if (deleteBusy) return;
    setDeletingTarget(null);
    setDeleteError("");
  }

  async function confirmDeleteTemplate() {
    if (!deletingTarget || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const response = await fetch("/api/doctor/templates", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: deletingTarget.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "ลบแผนกลางไม่สำเร็จ");
      const removedName = deletingTarget.name_th.replace(/^DEMO\s+/, "");
      setDeletingTarget(null);
      setNotice(`ลบแผนกลาง "${removedName}" เรียบร้อยแล้ว · ผู้ป่วยที่กำลังใช้งานแผนเดิมจะยังคงฝึกต่อได้ตามปกติ`);
      router.refresh();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "เชื่อมต่อไม่ได้ กรุณาลองใหม่");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      {/* MoRe Signature Emerald-Teal Focal Header */}
      <section className={styles.rosterHeroCard} aria-label="แผนการกายภาพบำบัดกลาง">
        <div className={styles.rosterHeroTop}>
          <div className={styles.rosterHeroCopy}>
            <h1>แผนการกายภาพบำบัดกลาง</h1>
            <p>
              แม่แบบคอร์สการฝึกมาตรฐานเพื่อช่วยแพทย์มอบหมายแผนได้รวดเร็ว — การแก้ไขหรือลบแม่แบบจะไม่กระทบแผนที่ผู้ป่วยกำลังใช้งานอยู่
            </p>
          </div>
          <button
            type="button"
            className={styles.heroPlanChip}
            onClick={handleOpenCreate}
          >
            <Plus size={17} aria-hidden="true" />
            <span>สร้างแผนใหม่</span>
          </button>
        </div>

        <div className={styles.templateHeroMeta}>
          <span className={styles.templateHeroStat}>
            <Layers size={14} aria-hidden="true" />
            <span>แม่แบบที่เปิดใช้งาน {templates.length} แผน</span>
          </span>
          <span className={styles.templateHeroStat}>
            <UsersRound size={14} aria-hidden="true" />
            <span>มีผู้ป่วยกำลังใช้จากแม่แบบเหล่านี้ {totalActiveAssigned} ราย</span>
          </span>
        </div>
      </section>

      {notice && (
        <div className={styles.chartNoteBanner} role="status">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className={styles.templateToolbarCard}>
        <div className={styles.rosterSearchWrap}>
          <Search size={17} className={styles.rosterSearchIcon} aria-hidden="true" />
          <input
            type="search"
            className={styles.rosterSearchInput}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="ค้นหาชื่อแผน หรือท่าฝึก..."
            aria-label="ค้นหาชื่อแผน หรือท่าฝึก"
          />
          {searchQuery && (
            <button
              type="button"
              className={styles.rosterSearchClear}
              aria-label="ล้างคำค้นหา"
              onClick={() => setSearchQuery("")}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        <span className={styles.countPill}>
          แสดง {filteredTemplates.length} จาก {templates.length} แผน
        </span>
      </div>

      {/* Template Cards */}
      {filteredTemplates.length === 0 ? (
        <div className={styles.sectionCard}>
          <div className={styles.emptyPanel}>
            <strong>
              {templates.length === 0 ? "ยังไม่มีแผนการกายภาพบำบัดกลาง" : "ไม่พบแผนการฝึกที่ตรงกับการค้นหา"}
            </strong>
            <p>
              {templates.length === 0
                ? "กดปุ่ม \"สร้างแผนใหม่\" ด้านบนเพื่อสร้างแม่แบบแผนฟื้นฟูชุดแรก"
                : "ลองเปลี่ยนคำค้นหาหรือล้างคำค้นเพื่อดูแผนทั้งหมด"}
            </p>
            {searchQuery ? (
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ marginTop: "8px" }}
                onClick={() => setSearchQuery("")}
              >
                ล้างคำค้นหา
              </button>
            ) : (
              <button
                type="button"
                className={styles.primaryBtn}
                style={{ marginTop: "8px" }}
                onClick={handleOpenCreate}
              >
                <Plus size={16} aria-hidden="true" />
                <span>สร้างแผนใหม่</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className={styles.templateList}>
          {filteredTemplates.map(template => {
            const planSeq = templates.findIndex(t => t.id === template.id) + 1;
            const displayName = template.name_th.replace(/^DEMO\s+/, "");
            const cleanDesc = template.description
              ? template.description.replace(/^สังเคราะห์ ไม่ใช่แผนรักษา\n/, "").trim()
              : "";
            const editorName = template.creator?.display_name || "บุคลากรทางการแพทย์";
            const editorRole =
              template.creator?.role === "doctor"
                ? "แพทย์"
                : template.creator?.role === "therapist"
                  ? "นักกายภาพ"
                  : "บุคลากร";
            const activePatients = template._count?.plans ?? 0;
            const orderedExercises = template.exercises
              .slice()
              .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id);

            return (
              <article key={template.id} className={styles.templateCard}>
                <div className={styles.templateCardHead}>
                  <div className={styles.templateTitleBlock}>
                    <div className={styles.templateTitleRow}>
                      <span className={styles.planSeqBadge} aria-label={`แผนที่ ${planSeq}`}>
                        แผนที่ {planSeq}
                      </span>
                      <h2>{displayName}</h2>
                      <span className={styles.modulePill}>v.{template.version_number}</span>
                      <span className={styles.statePill} data-tone="emerald">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        <span>เปิดใช้งาน</span>
                      </span>
                      {activePatients > 0 && (
                        <span className={styles.statePill} data-tone="blue">
                          <UsersRound size={12} aria-hidden="true" />
                          <span>ผู้ป่วยใช้งานอยู่ {activePatients} ราย</span>
                        </span>
                      )}
                    </div>
                    {cleanDesc && <p className={styles.templateDesc}>{cleanDesc}</p>}
                  </div>

                  <div className={styles.templateActions}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => handleOpenEdit(template)}
                    >
                      <Pencil size={15} aria-hidden="true" />
                      <span>แก้ไขเป็นเวอร์ชันใหม่</span>
                    </button>
                    <button
                      type="button"
                      className={styles.dangerOutlineBtn}
                      onClick={() => openDeleteConfirm(template)}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                      <span>ลบแผน</span>
                    </button>
                  </div>
                </div>

                <div className={styles.templateExerciseSection}>
                  <h3 className={styles.templateExerciseHeading}>
                    <ClipboardList size={15} aria-hidden="true" />
                    <span>ท่าในการฝึก ({template.exercises.length} ท่า)</span>
                  </h3>
                  <div className={styles.templateExerciseGrid}>
                    {orderedExercises.map((item, exIdx) => {
                      const isAiReady =
                        item.exercise.code === "seated-leg-raise" ||
                        item.exercise.code === "demo-knee-extension";
                      const sideLabel =
                        item.selected_side === "left"
                          ? "ข้างซ้าย"
                          : item.selected_side === "right"
                            ? "ข้างขวา"
                            : item.selected_side === "both"
                              ? "สองข้าง"
                              : null;
                      const scheduleLabel =
                        item.schedule_type === "weekly" && item.weekdays.length > 0
                          ? item.weekdays
                              .slice()
                              .sort((a, b) => a.weekday - b.weekday)
                              .map(w => WEEKDAY_NAMES[w.weekday] || `${w.weekday}`)
                              .join(" / ")
                          : "ทุกวัน";

                      return (
                        <div key={item.id} className={styles.templateExerciseTile}>
                          <div className={styles.templateExerciseTileHead}>
                            <span className={styles.exerciseSeqTitle}>
                              <span className={styles.exerciseSeqNum}>{exIdx + 1}</span>
                              <strong>{item.exercise.name_th}</strong>
                            </span>
                            {isAiReady && (
                              <span className={styles.aiReadyPill}>
                                <Sparkles size={11} aria-hidden="true" />
                                <span>AI พร้อม</span>
                              </span>
                            )}
                          </div>
                          <p className={styles.templateExerciseSpec}>
                            <span>
                              {item.target_sets} เซต × {item.target_reps_per_set} ครั้ง
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>วันละ {item.sessions_per_day} รอบ</span>
                            <span aria-hidden="true">·</span>
                            <span>{scheduleLabel}</span>
                            {sideLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{sideLabel}</span>
                              </>
                            )}
                          </p>
                          {item.instructions?.trim() && (
                            <p className={styles.templateExerciseNote}>{item.instructions.trim()}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <footer className={styles.templateCardFooter}>
                  <span className={styles.roundMetaItem}>
                    <User size={13} aria-hidden="true" />
                    <span>
                      แก้ไขล่าสุดโดย <strong>{editorName}</strong> ({editorRole})
                    </span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={styles.roundMetaItem}>
                    <Clock size={13} aria-hidden="true" />
                    <span>{formatThaiDateTime(template.updated_at || template.created_at)}</span>
                  </span>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      {/* Safe Delete Confirmation Dialog */}
      <dialog
        ref={deleteDialogRef}
        className={styles.confirmDialog}
        aria-labelledby="delete-template-title"
        onCancel={event => {
          event.preventDefault();
          closeDeleteConfirm();
        }}
        onClick={event => {
          if (event.target === deleteDialogRef.current) closeDeleteConfirm();
        }}
      >
        {deletingTarget && (
          <>
            <header className={styles.confirmDialogHeader} data-tone="danger">
              <div>
                <h2 id="delete-template-title">ยืนยันการลบแผนกลาง</h2>
                <p>ลบแม่แบบออกจากรายการสำหรับมอบหมายแผนใหม่</p>
              </div>
              <button
                type="button"
                className={styles.dialogCloseBtn}
                aria-label="ปิดหน้าต่าง"
                disabled={deleteBusy}
                onClick={closeDeleteConfirm}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div className={styles.confirmDialogBody}>
              <div className={styles.confirmTargetCard}>
                <strong>{deletingTarget.name_th.replace(/^DEMO\s+/, "")}</strong>
                <span>
                  เวอร์ชัน v.{deletingTarget.version_number} · {deletingTarget.exercises.length} ท่าฝึก
                </span>
              </div>

              <div className={styles.confirmInfoBox}>
                <Info size={16} aria-hidden="true" />
                <div>
                  <p>
                    <strong>ไม่กระทบผู้ป่วยที่กำลังใช้งานแผนนี้:</strong> แผนกลางเป็นเพียงแม่แบบสำหรับมอบหมายแผนใหม่เท่านั้น
                    {(deletingTarget._count?.plans ?? 0) > 0
                      ? ` ปัจจุบันมีผู้ป่วยกำลังใช้แผนนี้อยู่ ${deletingTarget._count!.plans} ราย ซึ่งจะยังคงฝึกและบันทึกผลได้ตามปกติ`
                      : " ผู้ป่วยที่เคยเลือกใช้แผนนี้จะยังคงเห็นแผนและประวัติการฝึกเดิมครบถ้วน"}
                  </p>
                </div>
              </div>

              {deleteError && (
                <p className="error-text" role="alert" style={{ margin: 0 }}>
                  {deleteError}
                </p>
              )}

              <div className={styles.confirmDialogFooter}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={deleteBusy}
                  onClick={closeDeleteConfirm}
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  className={styles.dangerSolidBtn}
                  disabled={deleteBusy}
                  onClick={confirmDeleteTemplate}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span>{deleteBusy ? "กำลังลบ…" : "ยืนยันลบแผนกลาง"}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </dialog>

      {/* Course Editor Modal */}
      {isModalOpen && (
        <DoctorCourseEditorModal
          template={editingTemplate}
          catalog={catalog}
          onClose={handleCloseModal}
        />
      )}
    </div>
  );
}
