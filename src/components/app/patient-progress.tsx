"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays } from "lucide-react";
import { useRouter } from "next/navigation";
import { PageHeading, EmptyState } from "./shell";
import type { PatientProgress, ProgressDay } from "@/lib/patient-progress";
import styles from "./patient-progress.module.css";
const shortDate = (date: string) => new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00Z`));
const status = (d: ProgressDay) => d.completed ? "ครบตามแผน" : d.sets.length ? "กำลังทำ" : "ยังไม่เริ่ม";
const sideLabel = (side: string | null) => side === "left" ? "ซ้าย" : side === "right" ? "ขวา" : side === "both" ? "สองข้าง" : "ไม่แยกข้าง";
const overviewUrl = (date: string) => `/patient/progress?date=${date}`;
function remember(url: string) { try { sessionStorage.setItem(`more-progress-scroll:${url}`, String(window.scrollY)); } catch { /* Browser storage is optional. */ } }
function Metrics({ day }: { day: ProgressDay }) {
  return <div className={styles.metrics}><div><span>จำนวนครั้งที่ทำ</span><strong>{day.count}</strong></div><div><span>ครั้งที่ทำถูก</span><strong>{day.correct}</strong></div><div><span>เซตครบตามแผน</span><strong>{day.completedSets} / {day.requiredSets}</strong></div><div><span>แบ่งเข้ามาฝึกและบันทึก</span><strong>{day.visits} ช่วง</strong></div></div>;
}
function TrainingHistory({ days, backDate }: { days: ProgressDay[]; backDate: string }) {
  const recorded = days.filter(d => d.sets.length).sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id);
  return <section id="progress-history"><h2>ประวัติการฝึก</h2><p>ผลที่บันทึกทุกวัน ไม่จำกัดตามช่วงกราฟ</p>{!recorded.length ? <EmptyState title="ยังไม่มีประวัติการฝึกที่บันทึก" /> : <div className={styles.history}>{recorded.map(d => <article className={`panel ${styles.historyItem}`} key={d.id}><div><h3>{shortDate(d.date)}</h3><p>{d.name} · {sideLabel(d.side)}</p><p>ทำ {d.count} ครั้ง · ถูก {d.correct} ครั้ง</p><span className={styles.badge}>{status(d)}</span></div><Link onClick={() => remember(overviewUrl(backDate))} href={`/patient/progress/exercises/${d.id}?date=${backDate}#progress-results`}>ดูรายละเอียด <ArrowRight size={18} aria-hidden="true" /></Link></article>)}</div>}</section>;
}
export function PatientProgressOverview({ data, initialDate, name }: { data: PatientProgress; initialDate: string; name: string }) {
  const router = useRouter(); const url = overviewUrl(initialDate);
  useEffect(() => { let position: number | null = null; try { const stored = sessionStorage.getItem(`more-progress-scroll:${url}`); if (stored !== null) position = Number(stored); } catch { /* No persistence required for rendering. */ } if (position === null || !Number.isFinite(position)) return; const frame = requestAnimationFrame(() => window.scrollTo(0, position!)); return () => cancelAnimationFrame(frame); }, [url]);
  const days = data.days.filter(d => d.date === initialDate);
  const required = days.reduce((n, d) => n + d.requiredSets, 0), complete = days.reduce((n, d) => n + d.completedSets, 0);
  const percent = required ? Math.round(days.reduce((n, d) => n + d.progressSets, 0) / required * 100) : 0;
  const modules = [...new Set(days.map(d => d.module))];
  let streak = 0; let cursor = new Date(`${initialDate}T00:00:00Z`);
  while (true) { const date = cursor.toISOString().slice(0, 10); const planned = data.days.filter(d => d.date === date); if (!planned.length || !planned.every(d => d.completed)) break; streak++; cursor = new Date(cursor.getTime() - 86400000); }
  return <div className={styles.page}><PageHeading title="ความก้าวหน้า" />
    <section className={`panel ${styles.hero}`} aria-label="ภาพรวมความก้าวหน้า"><div><h2>{name}</h2><p>{shortDate(initialDate)}</p></div><div className={styles.ring} style={{ background: `conic-gradient(var(--brand) ${percent}%, var(--ui-line) 0)` }}><div><strong>{percent}%</strong><span>ความคืบหน้า{initialDate === data.today ? "วันนี้" : "วันที่เลือก"}</span></div></div></section>
    <section className={`panel ${styles.streak}`}><CalendarDays aria-hidden="true" /><div><strong>ทำครบแผนต่อเนื่อง {streak} วัน</strong><p>นับวันที่ทำครบทุกท่าและทุกข้าง ถึงวันที่เลือก</p></div></section>
    <div className={styles.filters}><label>วันที่ฝึก<input type="date" value={initialDate} onChange={e => { if (e.target.value) router.replace(overviewUrl(e.target.value), { scroll: false }); }} /></label></div>
    <section><h2>ความคืบหน้า{initialDate === data.today ? "วันนี้" : "วันที่เลือก"}</h2><div className={styles.summary}><span>{complete} / {required} เซตครบตามแผน</span><span>{days.filter(d => d.completed).length} / {days.length} ท่าฝึก</span></div>
      {!days.length ? <EmptyState title="ไม่มีรายการฝึกในวันที่เลือก"><p>เลือกวันอื่นเพื่อดูผลการฝึก</p></EmptyState> : <div className={styles.modules}>{modules.map(module => <article className={`panel ${styles.module}`} key={module}><header><small>Module {module}</small><h3>{days.find(d => d.module === module)?.moduleName}</h3></header>{days.filter(d => d.module === module).map(d => <div className={styles.exercise} id={`progress-${d.id}`} key={d.id}><h3>{d.name}</h3><p>{d.completedSets} / {d.requiredSets} เซตครบตามแผน · {d.targetReps} ครั้งต่อเซต · {sideLabel(d.side)}</p><p>ทำ {d.count} ครั้ง · ถูก {d.correct} ครั้ง · บันทึก {d.visits} ช่วง</p><div className={styles.row}><span className={styles.badge}>{status(d)}</span><Link onClick={() => remember(url)} href={`/patient/progress/exercises/${d.id}?date=${initialDate}`}>ดูรายละเอียด <ArrowRight size={18} aria-hidden="true" /></Link></div></div>)}</article>)}</div>}
    </section>
    <TrainingHistory days={data.days} backDate={initialDate} />
  </div>;
}
export function PatientProgressDetail({ data, back }: { data: PatientProgress; back: string }) {
  const day = data.selected!; const [range, setRange] = useState(7);
  const [metric, setMetric] = useState<"count" | "correct" | "all">("all");
  const [grouping, setGrouping] = useState<"day" | "set">("day");
  const [selectedDate, setSelectedDate] = useState(day.date);
  const [activeSection, setActiveSection] = useState<"chart" | "results">("chart");
  const chartLabels = { count: "ทำทั้งหมด", correct: "ทำถูกต้อง", all: "เปรียบเทียบ" };
  const filterLabels = { count: "ทั้งหมด", correct: "ถูกต้อง", all: "เปรียบเทียบ" };
  const visibleMetrics: ("count" | "correct")[] = metric === "all" ? ["count", "correct"] : [metric];
  const end = new Date(`${day.date}T00:00:00Z`).getTime(), start = end - (range - 1) * 86400000;
  const history = data.days.filter(d => d.code === day.code && new Date(`${d.date}T00:00:00Z`).getTime() >= start && d.date <= day.date);
  const recorded = history.filter(d => d.sets.length);
  const dailySeries = [...new Set(recorded.map(d => d.date))].sort().map(date => ({ date, count: recorded.filter(d => d.date === date).reduce((n, d) => n + d.count, 0), correct: recorded.filter(d => d.date === date).reduce((n, d) => n + d.correct, 0) }));
  const setDays = data.days.filter(d => d.code === day.code && d.sets.length);
  const dates = [...new Set(setDays.map(d => d.date))].sort();
  const activeDate = dates.includes(selectedDate) ? selectedDate : dates.at(-1) ?? day.date;
  const setSeries = setDays.filter(d => d.date === activeDate).flatMap(d => d.sets.map((set, index) => {
    const prior = d.sets.slice(0, index).filter(s => s.side === set.side && s.count >= s.target).length;
    return { date: d.date, id: String(set.id), label: `เซต ${prior + 1} · ${sideLabel(set.side)} (#${set.id})`, count: set.count, correct: set.correct };
  }));
  const series = grouping === "day" ? dailySeries.map(p => ({ ...p, id: p.date, label: shortDate(p.date) })) : setSeries;
  const max = Math.max(5, Math.ceil(Math.max(0, ...series.flatMap(p => visibleMetrics.map(key => p[key]))) / 5) * 5);
  const ticks = Array.from({ length: max / 5 + 1 }, (_, i) => i * 5);
  const firstDate = dailySeries.length ? new Date(`${dailySeries[0].date}T00:00:00Z`).getTime() : start;
  const lastDate = dailySeries.length ? new Date(`${dailySeries[dailySeries.length - 1].date}T00:00:00Z`).getTime() : end;
  const chartWidth = grouping === "set" ? Math.max(460, series.length * 70 + 90) : 460;
  const right = chartWidth - 25;
  const pointX = (p: (typeof series)[number], index: number) => series.length === 1 ? (60 + right) / 2 : 60 + (grouping === "set" ? index / Math.max(1, series.length - 1) : (new Date(`${p.date}T00:00:00Z`).getTime() - firstDate) / Math.max(1, lastDate - firstDate)) * (right - 60);
  const points = (key: "count" | "correct") => series.map((p, index) => ({ ...p, value: p[key], x: pointX(p, index), y: 210 - p[key] / max * 160 }));
  return <div className={`${styles.page} ${styles.detailPage}`}><Link className={styles.back} href={back}><ArrowLeft size={20} />กลับหน้าภาพรวม</Link><PageHeading title="ความก้าวหน้า" subtitle={day.name} />
    <nav className={styles.sectionNav} aria-label="ส่วนรายละเอียด"><a href="#progress-chart" aria-current={activeSection === "chart" ? "location" : undefined} onClick={() => setActiveSection("chart")}>กราฟ</a><a href="#progress-results" aria-current={activeSection === "results" ? "location" : undefined} onClick={() => setActiveSection("results")}>รายละเอียด</a></nav>
    <section className={`panel ${styles.chart}`} id="progress-chart">
      <h2>{grouping === "day" ? "จำนวนครั้งรายวัน" : "จำนวนครั้งรายเซต"}</h2>
      <div className={styles.chartFilters}>
        <div className={styles.filters}><div><label htmlFor="progress-grouping">มุมมอง</label><select id="progress-grouping" value={grouping} onChange={e => setGrouping(e.target.value as "day" | "set")}><option value="day">รายวัน</option><option value="set">รายเซต</option></select></div>{grouping === "set" && <div><label htmlFor="progress-chart-date">วันที่ฝึก</label><select id="progress-chart-date" value={activeDate} onChange={e => setSelectedDate(e.target.value)} disabled={!dates.length}>{!dates.length && <option value={day.date}>ยังไม่มีวันที่บันทึก</option>}{dates.map(date => <option key={date} value={date}>{shortDate(date)}</option>)}</select></div>}</div>
        {grouping === "day" && <div className={styles.ranges} role="group" aria-label="ช่วงเวลา">{[[7,"7 วัน"],[30,"1 เดือน"],[90,"3 เดือน"],[365,"1 ปี"]].map(([value,label]) => <button type="button" key={value} aria-pressed={range === value} onClick={() => setRange(Number(value))}>{label}</button>)}</div>}
        <div className={styles.ranges} role="group" aria-label="ข้อมูลในกราฟ">{(["count", "correct", "all"] as const).map(key => <button type="button" key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>{filterLabels[key]}</button>)}</div>
      </div>
      <p className="muted">แสดงเฉพาะผลที่บันทึกแล้ว</p>
      <div className={styles.legend}>{visibleMetrics.map(key => <span key={key}><i className={key === "correct" ? styles.correctMarker : styles.countMarker} aria-hidden="true" />{chartLabels[key]}{key === "correct" && " (เส้นประ)"}</span>)}</div>
      {!series.length ? <EmptyState title="ยังไม่มีข้อมูลการฝึกในช่วงนี้" /> : <>
        {grouping === "day" && series.length === 1 && <p className={styles.singleDay}>มีข้อมูลการฝึก 1 วัน</p>}
        <div className={styles.plotScroll} tabIndex={grouping === "set" && series.length > 5 ? 0 : undefined} aria-label="พื้นที่กราฟ">
          <svg viewBox={`0 0 ${chartWidth} 290`} style={{ minWidth: grouping === "set" && series.length > 5 ? `${chartWidth}px` : undefined }} role="img" aria-label={`กราฟ ${visibleMetrics.map(key => `${chartLabels[key]} ${series.map(p => `${p.date}: ${p[key]}`).join(", ")}`).join("; ")}`}>
            <text x="60" y="22">จำนวนครั้ง (ครั้ง)</text><line x1="60" y1="45" x2="60" y2="210" /><line x1="60" y1="210" x2={right} y2="210" />
            {ticks.map(value => <g key={value} data-y-tick={value}><line x1="55" x2={right} y1={210 - value / max * 160} y2={210 - value / max * 160} className={styles.gridLine} /><text x="48" y={214 - value / max * 160} textAnchor="end">{value}</text></g>)}
            {visibleMetrics.map(key => <g key={key} data-metric={key} className={key === "correct" ? styles.correctSeries : styles.countSeries}>
              {series.length > 1 && <polyline points={points(key).map(p => `${p.x},${p.y}`).join(" ")} />}
              {points(key).map(p => <circle key={p.id} cx={p.x} cy={p.y} r={key === "count" && metric === "all" ? 7 : 4}><title>{chartLabels[key]} · {grouping === "day" ? p.date : p.label}: {p.value} ครั้ง</title></circle>)}
            </g>)}
            {series.map((p, index) => (grouping === "set" || series.length === 1 || index === 0 || index === series.length - 1) && <text key={p.id} x={pointX(p, index)} y="240" textAnchor={series.length === 1 || grouping === "set" ? "middle" : index === 0 ? "start" : "end"}>{grouping === "day" ? shortDate(p.date) : `เซต ${index + 1}`}</text>)}
            <text x={(60 + right) / 2} y="275" textAnchor="middle">{grouping === "day" ? "วันที่ฝึก" : "เซตที่บันทึก"}</text>
          </svg>
        </div>
        {series.length === 1 && <div className={styles.pointValues}>{visibleMetrics.map(key => <span key={key}>{chartLabels[key]} <strong>{series[0][key]} ครั้ง</strong></span>)}</div>}
        <details><summary>ดูค่าตาม{grouping === "day" ? "วันที่" : "เซต"}</summary>{series.map((p, index) => <p key={p.id}>{grouping === "day" ? p.label : `เซต ${index + 1} · ${p.label}`} · {visibleMetrics.map(key => `${chartLabels[key]} ${p[key]} ครั้ง`).join(" · ")}</p>)}</details>
      </>}

    </section>
    <div className={styles.metrics}><div><span>แนวโน้ม</span><strong className={styles.noTrend}>ยังไม่มีข้อมูลแนวโน้ม</strong><small>ยังไม่มีสูตรเปอร์เซ็นต์แนวโน้มที่กำหนด</small></div><div><span>วันที่ฝึกล่าสุดในช่วงนี้</span><strong>{dailySeries.length ? shortDate(dailySeries[dailySeries.length - 1].date) : "—"}</strong></div></div>
    <section id="progress-results"><h2>ผลการฝึกวันที่ {shortDate(day.date)}</h2><div className={`panel ${styles.result}`}><div className={styles.row}><h3>{shortDate(day.date)}</h3><span className={styles.badge}>{status(day)}</span></div><Metrics day={day} />
      {!day.angles.length ? <p>ค่าเฉลี่ยมุมสูงสุดต่อรอบ: — · ยังไม่มีข้อมูลมุมที่บันทึก</p> : day.angles.map(a => <p key={a.key}>ค่าเฉลี่ยมุมสูงสุดต่อรอบ · {a.label}: <strong>{a.average?.toFixed(1) ?? "—"}{a.average !== null && "°"}</strong> · มุมสูงสุด {a.max?.toFixed(1) ?? "—"}{a.max !== null && "°"}</p>)}
      {!day.sets.length ? <EmptyState title="ยังไม่มีเซตที่บันทึก" /> : day.sets.map((s, index) => {
        const prior = day.sets.slice(0,index).filter(p => p.side === s.side && p.count >= p.target).length;
        return <section className={styles.set} key={s.id}><div className={styles.row}><h3>เซตตามแผนที่ {prior + 1} · {sideLabel(s.side)}</h3><span>{s.count} / {s.target} ครั้ง</span></div><progress value={Math.min(s.count,s.target)} max={s.target} aria-label={`เซต ${prior+1} ทำ ${s.count} จาก ${s.target} ครั้ง`} /><p>ทำถูก {s.correct} ครั้ง · {s.count >= s.target ? "ครบเป้าหมายเซต" : "ยังไม่ครบเป้าหมาย"} · เวลาฝึก {s.elapsed === null ? "—" : `${s.elapsed} วินาที`}</p><small>ช่วงการฝึก #{s.sessionId} · เซตที่บันทึก #{s.id}</small>{!s.count && <p>บันทึกแล้วโดยยังไม่มีรอบที่ทำครบ</p>}</section>;
      })}
      <p className="muted">แยกช่วงเข้ามาฝึกออกจากเซตตามแผน หากมีรายการบางส่วนเก่าคนละเซต ระบบไม่รวมข้อมูลเหล่านั้นอัตโนมัติ</p>
    </div></section>
    <TrainingHistory days={data.days.filter(d => d.code === day.code)} backDate={new URL(back, "http://localhost").searchParams.get("date") ?? day.date} />
  </div>;
}
