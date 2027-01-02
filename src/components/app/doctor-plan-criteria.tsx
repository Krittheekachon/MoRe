"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, Info, RotateCcw, Save, SlidersHorizontal } from "lucide-react";
import type { PlanCriteriaSideView, TrainingItem } from "@/lib/training-types";
import styles from "./doctor-clinical.module.css";

type Side = "left" | "right";
type FormValues = {
  startMin: string; startMax: string; departure: string;
  peakMin: string; peakMax: string; returnMin: string; returnMax: string;
  torsoMin: string; torsoMax: string;
};
type Range = { side: Side; phase: "start" | "departure" | "peak" | "return" | "torso"; min: number | null; max: number | null };

const round = (value: number) => String(Math.round(value * 10) / 10);
function formFromView(view: PlanCriteriaSideView): FormValues {
  return {
    startMin: round(view.start.min), startMax: round(view.start.max),
    departure: round(view.departureMin),
    peakMin: round(view.peak.min), peakMax: round(view.peak.max),
    returnMin: round(view.returned.min), returnMax: round(view.returned.max),
    torsoMin: round(view.torso.min), torsoMax: round(view.torso.max),
  };
}
function neededSides(side: string | null): Side[] {
  return side === "left" || side === "right" ? [side] : ["left", "right"];
}
function sidedName(side: Side) { return side === "left" ? "ซ้าย" : "ขวา"; }

export function DoctorPlanCriteriaEditor({ patientId, items }: { patientId: number; items: TrainingItem[] }) {
  const router = useRouter();
  const editable = items.filter(item => item.criteria?.length);
  const [openId, setOpenId] = useState<number | null>(editable.length === 1 ? editable[0].id : null);
  const [activeSide, setActiveSide] = useState<Record<number, Side>>({});
  const [forms, setForms] = useState<Record<string, FormValues>>({});
  const [infoOpen, setInfoOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  if (!editable.length) return null;

  function viewFor(item: TrainingItem, side: Side) {
    return item.criteria!.find(view => view.side === side)!;
  }
  function sideFor(item: TrainingItem): Side {
    return activeSide[item.id] ?? neededSides(item.side)[0];
  }
  function formFor(item: TrainingItem, side: Side): FormValues {
    return forms[`${item.id}:${side}`] ?? formFromView(viewFor(item, side));
  }
  function update(item: TrainingItem, side: Side, field: keyof FormValues, value: string) {
    setForms(current => ({ ...current, [`${item.id}:${side}`]: { ...formFor(item, side), [field]: value } }));
  }
  function resetSide(item: TrainingItem, side: Side) {
    setForms(current => ({ ...current, [`${item.id}:${side}`]: formFromView({ ...viewFor(item, side), ...viewFor(item, side).base }) }));
  }
  function toggleOpen(item: TrainingItem) {
    setStatus("");
    setOpenId(current => current === item.id ? null : item.id);
  }
  function buildRanges(item: TrainingItem): Range[] {
    const ranges: Range[] = [];
    for (const side of neededSides(item.side)) {
      const form = formFor(item, side);
      const values = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, Number(value)])) as Record<keyof FormValues, number>;
      if (Object.values(values).some(value => !Number.isFinite(value) || value < 0 || value > 180)) throw new Error("ทุกช่องต้องเป็นตัวเลข 0–180 องศา");
      ranges.push(
        { side, phase: "start", min: values.startMin, max: values.startMax },
        { side, phase: "departure", min: values.departure, max: null },
        { side, phase: "peak", min: values.peakMin, max: values.peakMax },
        { side, phase: "return", min: values.returnMin, max: values.returnMax },
        { side, phase: "torso", min: values.torsoMin, max: values.torsoMax },
      );
    }
    return ranges;
  }
  async function save(item: TrainingItem) {
    if (busy) return;
    setBusy(true); setStatus("");
    try {
      const response = await fetch(`/api/doctor/patients/${patientId}/criteria`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ planExerciseId: item.id, ranges: buildRanges(item) }] }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "บันทึกเกณฑ์ไม่สำเร็จ");
      if (data.reused) setStatus("ไม่มีการเปลี่ยนแปลง");
      else if (data.effectiveFrom) setStatus(`บันทึกแล้ว · แผนใหม่เริ่มใช้ ${new Date(data.effectiveFrom).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })}`);
      else setStatus("บันทึกแล้ว");
      router.refresh();
    } catch (error) { setStatus(error instanceof Error ? error.message : "เชื่อมต่อไม่ได้"); }
    finally { setBusy(false); }
  }

  return (
    <section className={styles.sectionCard} aria-labelledby="doctor-criteria-title">
      <div className={styles.sectionHead}>
        <div className={styles.sectionTitleGroup}>
          <div className={styles.sectionTitleRow}>
            <h2 id="doctor-criteria-title">
              <SlidersHorizontal size={19} aria-hidden="true" />
              <span>เกณฑ์การวัดมุมเฉพาะผู้ป่วยรายนี้</span>
            </h2>
          </div>
          <p className={styles.sectionSub}>
            ปรับช่วงองศาการประเมินท่าให้เหมาะกับระดับการฟื้นฟูของผู้ป่วย (ค่าเริ่มต้นมาจากเกณฑ์มาตรฐานของท่า)
          </p>
        </div>

        <button
          type="button"
          className={styles.secondaryBtn}
          aria-expanded={infoOpen}
          onClick={() => setInfoOpen(value => !value)}
        >
          <Info size={15} aria-hidden="true" />
          <span>นิยามมุม (เหยียดตรง = 0°)</span>
        </button>
      </div>

      {infoOpen && (
        <div className={styles.chartNoteBanner} role="note">
          <Info size={15} aria-hidden="true" />
          <span>
            มุมงอเข่า (Knee Flexion): เหยียดเข่าตรง = <strong>0°</strong> · งอเป็นมุมฉาก = <strong>90°</strong> · ค่ายิ่งมากยิ่งงอมาก ไม่รองรับค่าติดลบสำหรับเข่าแอ่นเกิน
          </span>
        </div>
      )}

      <ul className={styles.criteriaList}>
        {editable.map(item => {
          const isOpen = openId === item.id;
          const side = sideFor(item);
          const form = formFor(item, side);
          const view = viewFor(item, side);
          const sides = neededSides(item.side);
          return (
            <li key={item.id} className={styles.criteriaItem}>
              <button
                type="button"
                className={styles.criteriaToggle}
                aria-expanded={isOpen}
                onClick={() => toggleOpen(item)}
              >
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <strong style={{ fontSize: "0.96rem" }}>{item.exercise.name}</strong>
                  <span
                    className={styles.statePill}
                    data-tone={view.overridden.length ? "blue" : "emerald"}
                  >
                    {view.overridden.length ? `ปรับเฉพาะผู้ป่วย (${view.overridden.length} ช่วง)` : "ใช้ค่าเริ่มต้นมาตรฐาน"}
                  </span>
                </div>
                {isOpen ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
              </button>

              {isOpen && (
                <div className={styles.criteriaPanel}>
                  {sides.length > 1 && (
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                      <span className={styles.filterLabel}>เลือกข้างที่ปรับเกณฑ์</span>
                      <div className={styles.segmented} role="group" aria-label="เลือกข้าง">
                        {sides.map(value => (
                          <button
                            key={value}
                            type="button"
                            aria-pressed={side === value}
                            onClick={() => setActiveSide(current => ({ ...current, [item.id]: value }))}
                          >
                            ข้าง{sidedName(value)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className={styles.criteriaFieldsGrid}>
                    <label className={styles.criteriaField}>
                      <span>ท่าเริ่มต้น (ต่ำสุด – สูงสุด °)</span>
                      <span className={styles.criteriaPair}>
                        <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.startMin} onChange={event => update(item, side, "startMin", event.target.value)} aria-label="ท่าเริ่มต้น ต่ำสุด" />
                        <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.startMax} onChange={event => update(item, side, "startMax", event.target.value)} aria-label="ท่าเริ่มต้น สูงสุด" />
                      </span>
                    </label>

                    <label className={styles.criteriaField}>
                      <span>จุดเริ่มนับรอบ (°)</span>
                      <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.departure} onChange={event => update(item, side, "departure", event.target.value)} />
                    </label>

                    <label className={styles.criteriaField}>
                      <span>จุดเหยียดสุดที่นับว่าถูก (ต่ำสุด – สูงสุด °)</span>
                      <span className={styles.criteriaPair}>
                        <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.peakMin} onChange={event => update(item, side, "peakMin", event.target.value)} aria-label="เหยียดสุด ต่ำสุด" />
                        <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.peakMax} onChange={event => update(item, side, "peakMax", event.target.value)} aria-label="เหยียดสุด สูงสุด" />
                      </span>
                    </label>

                    <label className={styles.criteriaField}>
                      <span>กลับท่าเริ่มต้น (ต่ำสุด – สูงสุด °)</span>
                      <span className={styles.criteriaPair}>
                        <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.returnMin} onChange={event => update(item, side, "returnMin", event.target.value)} aria-label="กลับท่าเริ่มต้น ต่ำสุด" />
                        <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.returnMax} onChange={event => update(item, side, "returnMax", event.target.value)} aria-label="กลับท่าเริ่มต้น สูงสุด" />
                      </span>
                    </label>

                    <label className={styles.criteriaField} style={{ gridColumn: "1 / -1" }}>
                      <span>มุมลำตัว–ต้นขา (ต่ำสุด – สูงสุด °)</span>
                      <span className={styles.criteriaPair}>
                        <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.torsoMin} onChange={event => update(item, side, "torsoMin", event.target.value)} aria-label="ลำตัว–ต้นขา ต่ำสุด" />
                        <input className={styles.criteriaInput} type="number" inputMode="decimal" min={0} max={180} step={1} value={form.torsoMax} onChange={event => update(item, side, "torsoMax", event.target.value)} aria-label="ลำตัว–ต้นขา สูงสุด" />
                      </span>
                    </label>
                  </div>

                  <p className={styles.sectionSub}>
                    ทุกช่องใช้หน่วยองศา (°) · ช่องคู่คือค่าต่ำสุด–สูงสุดของช่วง ระบบจะตรวจสอบความถูกต้องของช่วงมุมก่อนบันทึก
                  </p>

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", gap: "10px" }}>
                    <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => resetSide(item, side)}>
                      <RotateCcw size={15} aria-hidden="true" />
                      <span>คืนค่าเริ่มต้น</span>
                    </button>
                    <button type="button" className={styles.primaryBtn} disabled={busy} onClick={() => void save(item)}>
                      <Save size={15} aria-hidden="true" />
                      <span>{busy ? "กำลังบันทึก…" : "บันทึกเกณฑ์มุม"}</span>
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {status && (
        <div className={styles.chartNoteBanner} role="status">
          <Info size={15} aria-hidden="true" />
          <span>{status}</span>
        </div>
      )}
    </section>
  );
}
