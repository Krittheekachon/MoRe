"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, Info, RotateCcw, Save } from "lucide-react";
import type { PlanCriteriaSideView, TrainingItem } from "@/lib/training-types";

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
  const [openId, setOpenId] = useState<number | null>(null);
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
    <section className="doctor-criteria" aria-labelledby="doctor-criteria-title">
      <div className="doctor-criteria-head">
        <div>
          <h3 id="doctor-criteria-title">เกณฑ์การวัดมุมเฉพาะผู้ป่วยรายนี้</h3>
          <p>ปรับได้เฉพาะช่วงมุม · ค่าเริ่มต้นมาจากเกณฑ์ของท่า · มีผลตามรอบของแผน</p>
        </div>
        <button type="button" className="doctor-criteria-info" aria-expanded={infoOpen} onClick={() => setInfoOpen(value => !value)}>
          <Info size={16} aria-hidden="true" />
          กางสุด = 0°
        </button>
      </div>
      {infoOpen && (
        <p className="doctor-criteria-note" role="note">
          มุมงอเข่า (Knee Flexion): เหยียดเข่าตรง = <strong>0°</strong> งอเป็นมุมฉาก = <strong>90°</strong> ค่ายิ่งเพิ่มยิ่งงอมากขึ้น ระบบคำนวณ ประเมิน และบันทึกมุมเข่าด้วยนิยามนี้ ไม่รองรับค่าติดลบสำหรับเข่าแอ่นเกิน
        </p>
      )}
      <ul className="doctor-criteria-list">
        {editable.map(item => {
          const isOpen = openId === item.id;
          const side = sideFor(item);
          const form = formFor(item, side);
          const view = viewFor(item, side);
          const sides = neededSides(item.side);
          return (
            <li key={item.id}>
              <button type="button" className="doctor-criteria-toggle" aria-expanded={isOpen} onClick={() => toggleOpen(item)}>
                <span>
                  <strong>{item.exercise.name}</strong>
                  <small>{view.overridden.length ? `ใช้ค่าเฉพาะผู้ป่วย (${view.overridden.length} ช่วง)` : "ใช้ค่าเริ่มต้นของท่า"}</small>
                </span>
                {isOpen ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
              </button>
              {isOpen && (
                <div className="doctor-criteria-panel">
                  {sides.length > 1 && (
                    <div className="doctor-criteria-sides" role="group" aria-label="เลือกข้าง">
                      {sides.map(value => (
                        <button key={value} type="button" aria-pressed={side === value} onClick={() => setActiveSide(current => ({ ...current, [item.id]: value }))}>
                          ข้าง{sidedName(value)}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="doctor-criteria-fields">
                    <label><span>ท่าเริ่มต้น (°)</span><span className="doctor-criteria-pair"><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.startMin} onChange={event => update(item, side, "startMin", event.target.value)} aria-label="ท่าเริ่มต้น ต่ำสุด" /><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.startMax} onChange={event => update(item, side, "startMax", event.target.value)} aria-label="ท่าเริ่มต้น สูงสุด" /></span></label>
                    <label><span>จุดเริ่มนับ (°)</span><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.departure} onChange={event => update(item, side, "departure", event.target.value)} /></label>
                    <label><span>เหยียดสุด (นับถูก) (°)</span><span className="doctor-criteria-pair"><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.peakMin} onChange={event => update(item, side, "peakMin", event.target.value)} aria-label="เหยียดสุด ต่ำสุด" /><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.peakMax} onChange={event => update(item, side, "peakMax", event.target.value)} aria-label="เหยียดสุด สูงสุด" /></span></label>
                    <label><span>กลับท่าเริ่มต้น (°)</span><span className="doctor-criteria-pair"><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.returnMin} onChange={event => update(item, side, "returnMin", event.target.value)} aria-label="กลับท่าเริ่มต้น ต่ำสุด" /><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.returnMax} onChange={event => update(item, side, "returnMax", event.target.value)} aria-label="กลับท่าเริ่มต้น สูงสุด" /></span></label>
                    <label><span>ลำตัว–ต้นขา (ค่าที่วัดได้)</span><span className="doctor-criteria-pair"><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.torsoMin} onChange={event => update(item, side, "torsoMin", event.target.value)} aria-label="ลำตัว–ต้นขา ต่ำสุด" /><input type="number" inputMode="decimal" min={0} max={180} step={1} value={form.torsoMax} onChange={event => update(item, side, "torsoMax", event.target.value)} aria-label="ลำตัว–ต้นขา สูงสุด" /></span></label>
                  </div>
                  <p className="doctor-criteria-help">ทุกช่วงใช้หน่วย degrees; ช่องคู่คือค่าเริ่ม–สิ้นสุดของช่วง ระบบจะตรวจว่าช่วงไม่ทับกันก่อนบันทึก</p>
                  <div className="doctor-criteria-actions">
                    <button type="button" className="command" disabled={busy} onClick={() => resetSide(item, side)}><RotateCcw size={16} aria-hidden="true" />คืนค่าเริ่มต้น</button>
                    <button type="button" className="command primary" disabled={busy} onClick={() => void save(item)}><Save size={16} aria-hidden="true" />{busy ? "กำลังบันทึก…" : "บันทึกเกณฑ์"}</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {status && <p className="doctor-criteria-status" role="status">{status}</p>}
    </section>
  );
}
