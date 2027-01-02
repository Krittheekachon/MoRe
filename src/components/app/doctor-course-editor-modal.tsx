"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileText,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { MASTER_EXERCISE_MODULES, type MasterExercise } from "@/lib/exercise-master-catalog";
import { requestId as newRequestId } from "@/lib/request-id";
import type { CatalogItem, TemplateItem } from "./doctor-templates-list";
import styles from "./doctor-course-editor.module.css";

const WEEKDAY_OPTIONS = [
  { day: 1, short: "จ.", full: "จันทร์" },
  { day: 2, short: "อ.", full: "อังคาร" },
  { day: 3, short: "พ.", full: "พุธ" },
  { day: 4, short: "พฤ.", full: "พฤหัสบดี" },
  { day: 5, short: "ศ.", full: "ศุกร์" },
  { day: 6, short: "ส.", full: "เสาร์" },
  { day: 7, short: "อา.", full: "อาทิตย์" },
] as const;

const SIDE_CHOICES = [
  { value: "left", label: "ข้างซ้าย" },
  { value: "right", label: "ข้างขวา" },
  { value: "both", label: "ทั้งสองข้าง" },
  { value: "none", label: "ผู้ป่วยเลือกเอง" },
] as const;

type ExerciseConfig = {
  exerciseId: number;
  code: string;
  side: string | null;
  sets: number;
  reps: number;
  frequency: number;
  schedule: "daily" | "weekly";
  weekdays: number[];
  instructions: string;
};

async function submitTemplate(url: string, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "บันทึกข้อมูลไม่สำเร็จ");
  }
  return data;
}

export function DoctorCourseEditorModal({
  template,
  catalog,
  onClose,
}: {
  template: TemplateItem | null;
  catalog: CatalogItem[];
  onClose: () => void;
}) {
  const router = useRouter();
  const isEditing = !!template;
  const baseId = template?.id ?? null;

  const [name, setName] = useState(template ? template.name_th.replace(/^DEMO\s+/, "") : "");
  const [description, setDescription] = useState(
    template?.description ? template.description.replace(/^สังเคราะห์ ไม่ใช่แผนรักษา\n/, "") : "",
  );
  const [catalogView, setCatalogView] = useState<"ready" | "all">("ready");

  const findDbExercise = (code: string) =>
    catalog.find(c => c.code === code) ||
    (code === "seated-leg-raise" ? catalog.find(c => c.code === "demo-knee-extension") : undefined);

  const readyDbExercise = findDbExercise("seated-leg-raise") || catalog[0];

  const [configs, setConfigs] = useState<Record<string, ExerciseConfig>>(() => {
    const initial: Record<string, ExerciseConfig> = {};
    if (template) {
      for (const item of template.exercises) {
        const dbCode = item.exercise.code || catalog.find(c => c.id === item.exercise_id)?.code;
        const code = dbCode === "demo-knee-extension" ? "seated-leg-raise" : dbCode || "seated-leg-raise";
        initial[code] = {
          exerciseId: item.exercise_id,
          code,
          side: item.selected_side,
          sets: item.target_sets,
          reps: item.target_reps_per_set,
          frequency: item.sessions_per_day,
          schedule: item.schedule_type === "weekly" ? "weekly" : "daily",
          weekdays: item.weekdays.map(w => w.weekday),
          instructions: item.instructions || "",
        };
      }
    } else if (readyDbExercise) {
      initial["seated-leg-raise"] = {
        exerciseId: readyDbExercise.id,
        code: "seated-leg-raise",
        side: "both",
        sets: 3,
        reps: 10,
        frequency: 2,
        schedule: "daily",
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        instructions: "นั่งตัวตรงบนเก้าอี้ที่มั่นคง ยกและเหยียดเข่าตรงค้างไว้ 2 วินาทีแล้วค่อยๆ ผ่อนลง",
      };
    }
    return initial;
  });

  // Expand only modules that have selectable or already-selected exercises by default
  const [openModules, setOpenModules] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {};
    for (const mod of MASTER_EXERCISE_MODULES) {
      initial[mod.moduleNumber] = mod.exercises.some(ex => ex.isSelectable || !!configs[ex.code]);
    }
    return initial;
  });

  const [busy, setBusy] = useState(false);
  const [errorStatus, setErrorStatus] = useState("");

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, busy]);

  const toggleModule = (moduleNum: number) => {
    setOpenModules(prev => ({ ...prev, [moduleNum]: !prev[moduleNum] }));
  };

  const handleToggleExercise = (exercise: MasterExercise, checked: boolean) => {
    const matchedDb = findDbExercise(exercise.code);
    if (!exercise.isSelectable || !matchedDb) return;

    setConfigs(prev => {
      const next = { ...prev };
      if (checked) {
        next[exercise.code] = {
          exerciseId: matchedDb.id,
          code: exercise.code,
          side: exercise.supportsSide ? "both" : null,
          sets: exercise.defaultSets,
          reps: exercise.defaultReps,
          frequency: 2,
          schedule: "daily",
          weekdays: [1, 2, 3, 4, 5, 6, 7],
          instructions: "ฝึกช้าๆ ควบคุมลมหายใจให้เป็นปกติ",
        };
      } else {
        delete next[exercise.code];
      }
      return next;
    });
  };

  const updateConfig = (code: string, updates: Partial<ExerciseConfig>) => {
    setConfigs(prev => {
      if (!prev[code]) return prev;
      return { ...prev, [code]: { ...prev[code], ...updates } };
    });
  };

  const toggleWeekday = (code: string, day: number) => {
    const current = configs[code]?.weekdays || [];
    const nextDays = current.includes(day) ? current.filter(d => d !== day) : [...current, day].sort();
    updateConfig(code, { weekdays: nextDays });
  };

  const visibleModules = useMemo(() => {
    if (catalogView === "all") return MASTER_EXERCISE_MODULES;
    return MASTER_EXERCISE_MODULES.filter(mod =>
      mod.exercises.some(ex => ex.isSelectable || !!configs[ex.code]),
    );
  }, [catalogView, configs]);

  const readyCount = useMemo(
    () => MASTER_EXERCISE_MODULES.reduce((sum, m) => sum + m.exercises.filter(e => e.isSelectable).length, 0),
    [],
  );

  const totalCatalogCount = useMemo(
    () => MASTER_EXERCISE_MODULES.reduce((sum, m) => sum + m.exercises.length, 0),
    [],
  );

  const liveSummary = useMemo(() => {
    const list = Object.values(configs);
    let dailySets = 0;
    let dailyReps = 0;
    for (const item of list) {
      const sideFactor = item.side === "both" ? 2 : 1;
      const sets = item.sets * item.frequency * sideFactor;
      dailySets += sets;
      dailyReps += sets * item.reps;
    }
    return { exercises: list.length, dailySets, dailyReps };
  }, [configs]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;

    if (!name.trim()) {
      setErrorStatus("กรุณาระบุชื่อแผนการฝึก");
      return;
    }

    const selectedList = Object.values(configs);
    if (selectedList.length === 0) {
      setErrorStatus("กรุณาเลือกท่าการฝึกอย่างน้อย 1 ท่า");
      return;
    }

    const emptyWeekly = selectedList.find(
      item => item.schedule === "weekly" && (!item.weekdays || item.weekdays.length === 0),
    );
    if (emptyWeekly) {
      setErrorStatus("กรุณาเลือกวันฝึกอย่างน้อย 1 วัน สำหรับท่าที่ตั้งค่าตารางแบบเลือกวัน");
      return;
    }

    setBusy(true);
    setErrorStatus("");

    const payload = {
      requestId: newRequestId(),
      baseId,
      name: name.trim(),
      description: description.trim(),
      items: selectedList.map(item => ({
        exerciseId: item.exerciseId,
        side: item.side,
        sets: item.sets,
        reps: item.reps,
        frequency: item.frequency,
        schedule: item.schedule,
        weekdays: item.schedule === "weekly" ? item.weekdays : [],
        instructions: item.instructions,
      })),
    };

    try {
      await submitTemplate("/api/doctor/templates", payload);
      router.refresh();
      onClose();
    } catch (err) {
      setErrorStatus(err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการบันทึก");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={styles.backdrop}
      onClick={() => { if (!busy) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-editor-title"
    >
      <div className={styles.modal} onClick={e => e.stopPropagation()}>
        {/* MoRe Signature Emerald-Teal Focal Header */}
        <header className={styles.header}>
          <div className={styles.headerCopy}>
            <div className={styles.headerTitleRow}>
              <h2 id="course-editor-title">
                {isEditing ? "แก้ไขแผนการฝึกกลาง" : "สร้างแผนการฝึกกลางใหม่"}
              </h2>
              {isEditing && template && (
                <span className={styles.versionChip}>
                  v.{template.version_number} → v.{template.version_number + 1}
                </span>
              )}
            </div>
            <p className={styles.headerSubtitle}>
              {isEditing
                ? `สร้างเวอร์ชันใหม่จาก "${template?.name_th.replace(/^DEMO\s+/, "")}" โดยไม่กระทบแผนที่ผู้ป่วยใช้งานอยู่`
                : "กำหนดชื่อแผน คำแนะนำ และเป้าหมายการฝึกเพื่อใช้เป็นแม่แบบมอบหมายให้ผู้ป่วย"}
            </p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={busy}
            aria-label="ปิดหน้าต่าง"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={handleSave} className={styles.form}>
          <div className={styles.body}>
            {errorStatus && (
              <div className={styles.errorAlert} role="alert">
                <AlertCircle size={18} aria-hidden="true" />
                <span>{errorStatus}</span>
              </div>
            )}

            {/* Section 1: Plan Metadata */}
            <section className={styles.sectionCard} aria-labelledby="editor-basic-heading">
              <div className={styles.sectionHead}>
                <div className={styles.sectionTitleBlock}>
                  <h3 id="editor-basic-heading" className={styles.sectionTitle}>
                    <FileText size={17} aria-hidden="true" />
                    <span>ข้อมูลทั่วไปของแผนการฝึก</span>
                  </h3>
                  <p className={styles.sectionHint}>
                    ชื่อและคำแนะนำจะแสดงให้ผู้ป่วยและทีมรักษาเห็นในหน้าเลือกแผน
                  </p>
                </div>
              </div>

              <div className={styles.fieldGrid}>
                <div className={styles.field}>
                  <label htmlFor="course-name">
                    ชื่อแผน / คอร์สการฝึก <span className={styles.required}>*</span>
                  </label>
                  <input
                    id="course-name"
                    type="text"
                    className={styles.textInput}
                    required
                    maxLength={145}
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="เช่น แผนฟื้นฟูกำลังขาและข้อเท้า (ระยะเริ่มต้น)"
                  />
                </div>

                <div className={styles.field}>
                  <label htmlFor="course-desc">คำอธิบายและข้อแนะนำทางการแพทย์</label>
                  <textarea
                    id="course-desc"
                    rows={3}
                    className={styles.textarea}
                    maxLength={5000}
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    placeholder="เช่น เหมาะสำหรับผู้ป่วยที่เริ่มฝึกเหยียดขาขณะนั่ง ควรมีผู้ดูแลอยู่ใกล้ชิดขณะฝึก..."
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Exercise Selection & Target Configuration */}
            <section className={styles.sectionCard} aria-labelledby="editor-exercises-heading">
              <div className={styles.sectionHead}>
                <div className={styles.sectionTitleBlock}>
                  <h3 id="editor-exercises-heading" className={styles.sectionTitle}>
                    <ClipboardList size={17} aria-hidden="true" />
                    <span>เลือกท่าฝึกและกำหนดเป้าหมาย</span>
                  </h3>
                  <p className={styles.sectionHint}>
                    เลือกท่าที่พร้อมใช้งานกับกล้อง AI และตั้งค่าเซต จำนวนครั้ง ข้างที่ฝึก และวันฝึก
                  </p>
                </div>

                <div className={styles.segmented} role="group" aria-label="กรองรายการท่าฝึก">
                  <button
                    type="button"
                    aria-pressed={catalogView === "ready"}
                    onClick={() => setCatalogView("ready")}
                  >
                    AI พร้อมใช้ ({readyCount})
                  </button>
                  <button
                    type="button"
                    aria-pressed={catalogView === "all"}
                    onClick={() => setCatalogView("all")}
                  >
                    ทั้งหมด 5 หมวด ({totalCatalogCount})
                  </button>
                </div>
              </div>

              <div className={styles.moduleList}>
                {visibleModules.map(mod => {
                  const hasReady = mod.exercises.some(ex => ex.isSelectable || !!configs[ex.code]);
                  const isOpen = !!openModules[mod.moduleNumber];
                  const selectedInMod = mod.exercises.filter(ex => !!configs[ex.code]).length;
                  const exercisesToShow =
                    catalogView === "ready"
                      ? mod.exercises.filter(ex => ex.isSelectable || !!configs[ex.code])
                      : mod.exercises;

                  return (
                    <div key={mod.moduleNumber} className={styles.moduleCard} data-has-ready={hasReady}>
                      <button
                        type="button"
                        className={styles.moduleTrigger}
                        onClick={() => toggleModule(mod.moduleNumber)}
                        aria-expanded={isOpen}
                      >
                        <div className={styles.moduleTriggerLeft}>
                          <span className={styles.moduleBadge}>หมวด {mod.moduleNumber}</span>
                          <span className={styles.moduleName}>{mod.nameTh}</span>
                          {selectedInMod > 0 ? (
                            <span className={styles.moduleSelectedPill}>
                              <Check size={12} strokeWidth={2.8} aria-hidden="true" />
                              <span>เลือก {selectedInMod} ท่า</span>
                            </span>
                          ) : !hasReady ? (
                            <span className={styles.modulePendingPill}>เร็วๆ นี้</span>
                          ) : null}
                        </div>
                        {isOpen ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
                      </button>

                      {isOpen && (
                        <div className={styles.moduleBody}>
                          <p className={styles.moduleDesc}>{mod.descriptionTh}</p>

                          {exercisesToShow.map(exercise => {
                            const config = configs[exercise.code];
                            const isSelected = !!config;
                            const isReady = exercise.isSelectable;
                            const sideFactor = config?.side === "both" ? 2 : 1;
                            const perSideSets = config ? config.sets * config.frequency : 0;
                            const totalDailySets = perSideSets * sideFactor;
                            const totalDailyReps = config ? totalDailySets * config.reps : 0;

                            return (
                              <div
                                key={exercise.code}
                                className={styles.exerciseItem}
                                data-selected={isSelected || undefined}
                                data-disabled={!isReady && !isSelected ? true : undefined}
                              >
                                <div className={styles.exerciseHead}>
                                  <label className={styles.exerciseCheckLabel}>
                                    <input
                                      type="checkbox"
                                      disabled={!isReady}
                                      checked={isSelected}
                                      onChange={e => handleToggleExercise(exercise, e.target.checked)}
                                    />
                                    <div className={styles.exerciseNames}>
                                      <span className={styles.exerciseNameTh}>{exercise.nameTh}</span>
                                      <span className={styles.exerciseNameEn}>{exercise.nameEn}</span>
                                    </div>
                                  </label>

                                  {isReady ? (
                                    <span className={styles.readyPill}>
                                      <Sparkles size={12} aria-hidden="true" />
                                      <span>AI พร้อมใช้งาน</span>
                                    </span>
                                  ) : (
                                    <span className={styles.pendingPill}>เร็วๆ นี้</span>
                                  )}
                                </div>

                                <p className={styles.exerciseDesc}>{exercise.descriptionTh}</p>

                                {isSelected && config && (
                                  <div className={styles.configBox}>
                                    {/* Target Sets / Reps / Frequency */}
                                    <div className={styles.metricsRow}>
                                      <div className={styles.metricField}>
                                        <label htmlFor={`sets-${exercise.code}`}>จำนวนเซต / รอบ</label>
                                        <div className={styles.numberWrap}>
                                          <input
                                            id={`sets-${exercise.code}`}
                                            type="number"
                                            min={1}
                                            max={50}
                                            required
                                            value={config.sets}
                                            onChange={e =>
                                              updateConfig(exercise.code, {
                                                sets: Math.max(1, Math.min(50, Number(e.target.value) || 1)),
                                              })
                                            }
                                          />
                                          <span className={styles.unitTag}>เซต</span>
                                        </div>
                                      </div>

                                      <div className={styles.metricField}>
                                        <label htmlFor={`reps-${exercise.code}`}>จำนวนครั้ง / เซต</label>
                                        <div className={styles.numberWrap}>
                                          <input
                                            id={`reps-${exercise.code}`}
                                            type="number"
                                            min={1}
                                            max={100}
                                            required
                                            value={config.reps}
                                            onChange={e =>
                                              updateConfig(exercise.code, {
                                                reps: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                                              })
                                            }
                                          />
                                          <span className={styles.unitTag}>ครั้ง</span>
                                        </div>
                                      </div>

                                      <div className={styles.metricField}>
                                        <label htmlFor={`freq-${exercise.code}`}>ความถี่ต่อวัน</label>
                                        <div className={styles.numberWrap}>
                                          <input
                                            id={`freq-${exercise.code}`}
                                            type="number"
                                            min={1}
                                            max={10}
                                            required
                                            value={config.frequency}
                                            onChange={e =>
                                              updateConfig(exercise.code, {
                                                frequency: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                                              })
                                            }
                                          />
                                          <span className={styles.unitTag}>รอบ/วัน</span>
                                        </div>
                                        <div className={styles.quickChips}>
                                          {[1, 2, 3].map(val => (
                                            <button
                                              key={val}
                                              type="button"
                                              className={styles.quickChip}
                                              aria-pressed={config.frequency === val}
                                              onClick={() => updateConfig(exercise.code, { frequency: val })}
                                            >
                                              {val === 2 ? "2 รอบ (แนะนำ)" : `${val} รอบ`}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    </div>

                                    {/* Side Selection Pills */}
                                    {exercise.supportsSide && (
                                      <div className={styles.metricField}>
                                        <label>ข้างที่ฝึก</label>
                                        <div className={styles.sideChoices} role="group" aria-label="เลือกข้างที่ฝึก">
                                          {SIDE_CHOICES.map(choice => {
                                            const active = (config.side || "none") === choice.value;
                                            return (
                                              <button
                                                key={choice.value}
                                                type="button"
                                                className={styles.sideChoiceBtn}
                                                aria-pressed={active}
                                                onClick={() =>
                                                  updateConfig(exercise.code, {
                                                    side: choice.value === "none" ? null : choice.value,
                                                  })
                                                }
                                              >
                                                {choice.label}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}

                                    {/* Accurate Daily Workload Banner */}
                                    <div className={styles.workloadBanner}>
                                      <Activity size={16} aria-hidden="true" />
                                      <span>
                                        เป้าหมายรวม:{" "}
                                        <strong>{totalDailySets} เซต/วัน</strong>
                                        {config.side === "both" ? ` (ข้างละ ${perSideSets} เซต)` : ""} ·{" "}
                                        <strong>{totalDailyReps} ครั้ง/วัน</strong>
                                      </span>
                                    </div>

                                    {/* Weekly Schedule */}
                                    <div className={styles.scheduleBlock}>
                                      <div className={styles.scheduleHead}>
                                        <label>ตารางการฝึกในรอบสัปดาห์</label>
                                        <div className={styles.segmented} role="group" aria-label="ความถี่รายสัปดาห์">
                                          <button
                                            type="button"
                                            aria-pressed={config.schedule === "daily"}
                                            onClick={() => updateConfig(exercise.code, { schedule: "daily" })}
                                          >
                                            ทุกวัน (7 วัน)
                                          </button>
                                          <button
                                            type="button"
                                            aria-pressed={config.schedule === "weekly"}
                                            onClick={() => updateConfig(exercise.code, { schedule: "weekly" })}
                                          >
                                            เลือกวันเฉพาะ
                                          </button>
                                        </div>
                                      </div>

                                      {config.schedule === "weekly" && (
                                        <div className={styles.weekdaysBox}>
                                          <div className={styles.weekdaysPresets}>
                                            <span>เลือกด่วน:</span>
                                            <button
                                              type="button"
                                              className={styles.quickChip}
                                              onClick={() =>
                                                updateConfig(exercise.code, { weekdays: [1, 2, 3, 4, 5, 6, 7] })
                                              }
                                            >
                                              ทุกวัน
                                            </button>
                                            <button
                                              type="button"
                                              className={styles.quickChip}
                                              onClick={() =>
                                                updateConfig(exercise.code, { weekdays: [1, 2, 3, 4, 5] })
                                              }
                                            >
                                              จ.–ศ.
                                            </button>
                                            <button
                                              type="button"
                                              className={styles.quickChip}
                                              onClick={() => updateConfig(exercise.code, { weekdays: [1, 3, 5] })}
                                            >
                                              จ. / พ. / ศ.
                                            </button>
                                            <button
                                              type="button"
                                              className={styles.quickChip}
                                              onClick={() => updateConfig(exercise.code, { weekdays: [] })}
                                            >
                                              ล้าง
                                            </button>
                                          </div>

                                          <div className={styles.weekdaysGrid}>
                                            {WEEKDAY_OPTIONS.map(({ day, short, full }) => {
                                              const active = config.weekdays.includes(day);
                                              return (
                                                <button
                                                  key={day}
                                                  type="button"
                                                  className={styles.weekdayBtn}
                                                  aria-pressed={active}
                                                  title={`วัน${full}`}
                                                  onClick={() => toggleWeekday(exercise.code, day)}
                                                >
                                                  <span>{short}</span>
                                                </button>
                                              );
                                            })}
                                          </div>

                                          <div className={styles.weekdaySummary}>
                                            {config.weekdays.length === 0 ? (
                                              <span className={styles.weekdayWarn}>
                                                <AlertCircle size={14} aria-hidden="true" />
                                                กรุณาเลือกวันฝึกอย่างน้อย 1 วัน
                                              </span>
                                            ) : (
                                              <>
                                                <strong>ฝึก {config.weekdays.length} วัน/สัปดาห์:</strong>{" "}
                                                {WEEKDAY_OPTIONS.filter(w => config.weekdays.includes(w.day))
                                                  .map(w => w.full)
                                                  .join(", ")}
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      )}
                                    </div>

                                    {/* Per-Exercise Clinical Instructions */}
                                    <div className={styles.field}>
                                      <label htmlFor={`inst-${exercise.code}`}>คำแนะนำเฉพาะท่านี้</label>
                                      <input
                                        id={`inst-${exercise.code}`}
                                        type="text"
                                        className={styles.textInput}
                                        maxLength={500}
                                        value={config.instructions}
                                        onChange={e =>
                                          updateConfig(exercise.code, { instructions: e.target.value })
                                        }
                                        placeholder="เช่น เหยียดขาค้างไว้ 2 วินาที อย่ากลั้นหายใจ"
                                      />
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Always-Visible Sticky Bottom Action Bar */}
          <footer className={styles.footer}>
            <div className={styles.footerSummary}>
              <span>
                เลือกแล้ว <strong>{liveSummary.exercises} ท่า</strong>
              </span>
              {liveSummary.exercises > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    รวม <strong>{liveSummary.dailySets} เซต/วัน</strong> ({liveSummary.dailyReps} ครั้ง)
                  </span>
                </>
              )}
            </div>

            <div className={styles.footerActions}>
              <button
                type="button"
                className={styles.cancelBtn}
                onClick={onClose}
                disabled={busy}
              >
                ยกเลิก
              </button>
              <button type="submit" className={styles.saveBtn} disabled={busy}>
                <Save size={16} aria-hidden="true" />
                <span>
                  {busy
                    ? "กำลังบันทึก…"
                    : isEditing
                      ? "บันทึกเป็นเวอร์ชันใหม่"
                      : "สร้างแผนการฝึก"}
                </span>
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
