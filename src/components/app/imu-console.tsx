"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MoreLogo } from "@/components/ui/more-logo";
import {
  IMU_DEFAULT_SENSOR_IDS,
  defaultSensorMap,
  type ImuSensorSlot,
} from "@/lib/imu/protocol";
import { useImuStream } from "@/lib/imu/use-imu-stream";
import styles from "./imu-console.module.css";

type ApiDevice = {
  id: number;
  deviceCode: string;
  label: string;
  isActive: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  connected: boolean;
  connectedAtMs: number | null;
  lastFrameAtMs: number | null;
  sampleRateHz: number | null;
  measuredHz: number;
  sensors: ImuSensorSlot[];
  activeRecordingId: number | null;
  activeRecordingFrames: number;
  droppedFrames: number;
};

type ApiRecording = {
  id: number;
  deviceId: number;
  deviceCode: string;
  deviceLabel: string;
  status: string;
  sampleRateHz: number | null;
  sensorMap: ImuSensorSlot[];
  notes: string | null;
  startedAt: string;
  endedAt: string | null;
  frameCount: number;
  droppedFrames: number;
  chunkCount: number;
};

function formatAxis(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toFixed(2);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("th-TH", {
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ImuConsole(props: { operatorRole: string }) {
  const [devices, setDevices] = useState<ApiDevice[]>([]);
  const [recordings, setRecordings] = useState<ApiRecording[]>([]);
  const [acceptorReachable, setAcceptorReachable] = useState(true);
  const [ingestUrl, setIngestUrl] = useState("");
  const [selectedDeviceCode, setSelectedDeviceCode] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Device registration form
  const [newCode, setNewCode] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [creatingDevice, setCreatingDevice] = useState(false);
  const [issuedToken, setIssuedToken] = useState<{
    deviceCode: string;
    token: string;
    ingestUrl: string;
  } | null>(null);

  // Recording controls
  const [sensorPlacements, setSensorPlacements] = useState<Record<string, string>>(() =>
    Object.fromEntries(defaultSensorMap().map((s) => [s.id, s.placement])),
  );
  const [recordingNotes, setRecordingNotes] = useState("");
  const [busyRecording, setBusyRecording] = useState(false);

  const fetchSnapshot = useCallback(async () => {
    const [devRes, recRes] = await Promise.all([
      fetch("/api/imu/devices", { cache: "no-store" }),
      fetch("/api/imu/recordings", { cache: "no-store" }),
    ]);
    const devData = (await devRes.json().catch(() => ({}))) as {
      devices?: ApiDevice[];
      acceptorReachable?: boolean;
      ingestUrl?: string;
      error?: string;
    };
    const recData = (await recRes.json().catch(() => ({}))) as {
      recordings?: ApiRecording[];
      error?: string;
    };
    return { devOk: devRes.ok, devData, recOk: recRes.ok, recData };
  }, []);

  const applySnapshot = useCallback(
    (snapshot: Awaited<ReturnType<typeof fetchSnapshot>>) => {
      if (!snapshot.devOk) {
        setError(snapshot.devData.error || "ไม่สามารถโหลดรายการอุปกรณ์ IMU ได้");
      } else {
        const list = snapshot.devData.devices ?? [];
        setDevices(list);
        setAcceptorReachable(Boolean(snapshot.devData.acceptorReachable));
        setIngestUrl(snapshot.devData.ingestUrl || "");
        setSelectedDeviceCode((prev) => {
          if (prev && list.some((d) => d.deviceCode === prev)) return prev;
          return list[0]?.deviceCode ?? "";
        });
      }
      if (snapshot.recOk) {
        setRecordings(snapshot.recData.recordings ?? []);
      }
    },
    [],
  );

  const loadData = useCallback(async () => {
    try {
      const snapshot = await fetchSnapshot();
      applySnapshot(snapshot);
    } catch {
      setError("ไม่สามารถเชื่อมต่อ API ของระบบ IMU ได้");
    } finally {
      setLoading(false);
    }
  }, [applySnapshot, fetchSnapshot]);

  useEffect(() => {
    let active = true;
    fetchSnapshot()
      .then((snapshot) => {
        if (!active) return;
        applySnapshot(snapshot);
      })
      .catch(() => {
        if (!active) return;
        setError("ไม่สามารถเชื่อมต่อ API ของระบบ IMU ได้");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applySnapshot, fetchSnapshot]);

  const { connectionState, errorMessage: wsError, liveByDevice } = useImuStream({
    enabled: !loading,
    onRecordingChange: () => {
      void loadData();
    },
  });

  const mergedDevices = useMemo(() => {
    return devices.map((d) => {
      const live = liveByDevice[d.deviceCode];
      if (!live) return { ...d, latestFrame: null };
      return {
        ...d,
        connected: live.connected,
        measuredHz: live.measuredHz,
        sampleRateHz: live.sampleRateHz ?? d.sampleRateHz,
        sensors: live.sensors.length > 0 ? live.sensors : d.sensors,
        activeRecordingId: live.activeRecordingId,
        activeRecordingFrames: live.activeRecordingFrames,
        droppedFrames: live.droppedFrames,
        latestFrame: live.latestFrame,
      };
    });
  }, [devices, liveByDevice]);

  const activeDevice = useMemo(
    () => mergedDevices.find((d) => d.deviceCode === selectedDeviceCode) ?? mergedDevices[0] ?? null,
    [mergedDevices, selectedDeviceCode],
  );

  const displayedSensorIds = useMemo(() => {
    const ids = new Set<string>(IMU_DEFAULT_SENSOR_IDS);
    if (activeDevice?.sensors) {
      for (const slot of activeDevice.sensors) ids.add(slot.id);
    }
    if (activeDevice?.latestFrame?.sensors) {
      for (const id of Object.keys(activeDevice.latestFrame.sensors)) ids.add(id);
    }
    return Array.from(ids).slice(0, 6);
  }, [activeDevice]);

  const activeDbRecording = useMemo(() => {
    if (!activeDevice) return null;
    if (activeDevice.activeRecordingId) {
      return (
        recordings.find((r) => r.id === activeDevice.activeRecordingId) ?? {
          id: activeDevice.activeRecordingId,
          status: "recording",
        }
      );
    }
    return recordings.find(
      (r) => r.deviceCode === activeDevice.deviceCode && r.status === "recording",
    ) ?? null;
  }, [activeDevice, recordings]);

  async function handleRegisterDevice(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setCreatingDevice(true);
    try {
      const res = await fetch("/api/imu/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceCode: newCode.trim(), label: newLabel.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        device?: { deviceCode: string };
        token?: string;
        ingestUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.device || !data.token) {
        setError(data.error || "ลงทะเบียนอุปกรณ์ไม่สำเร็จ");
        return;
      }
      setIssuedToken({
        deviceCode: data.device.deviceCode,
        token: data.token,
        ingestUrl: data.ingestUrl || ingestUrl,
      });
      setSelectedDeviceCode(data.device.deviceCode);
      setNewCode("");
      setNewLabel("");
      setNotice(`ลงทะเบียน ${data.device.deviceCode} สำเร็จ กรุณาคัดลอก Token เก็บไว้ใส่ใน Raspberry Pi`);
      await loadData();
    } catch {
      setError("เกิดข้อผิดพลาดระหว่างลงทะเบียนอุปกรณ์");
    } finally {
      setCreatingDevice(false);
    }
  }

  async function handleRotateToken(device: ApiDevice) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/imu/devices/${device.id}/rotate-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        deviceCode?: string;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setError(data.error || "ออก Token ใหม่ไม่สำเร็จ");
        return;
      }
      setIssuedToken({
        deviceCode: data.deviceCode || device.deviceCode,
        token: data.token,
        ingestUrl,
      });
      setNotice(`ออก Token ใหม่สำหรับ ${device.deviceCode} แล้ว Token เดิมจะถูกยกเลิก`);
    } catch {
      setError("เกิดข้อผิดพลาดระหว่างออก Token ใหม่");
    }
  }

  async function handleStartRecording() {
    if (!activeDevice) return;
    setError(null);
    setNotice(null);
    setBusyRecording(true);
    try {
      const sensorMap: ImuSensorSlot[] = displayedSensorIds.map((id) => ({
        id,
        placement: (sensorPlacements[id] || "unassigned").trim() || "unassigned",
      }));
      const res = await fetch("/api/imu/recordings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceCode: activeDevice.deviceCode,
          sensorMap,
          sampleRateHz: activeDevice.sampleRateHz,
          notes: recordingNotes.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        recording?: { id: number };
        error?: string;
      };
      if (!res.ok || !data.recording) {
        setError(data.error || "เริ่มบันทึกข้อมูลดิบไม่สำเร็จ");
        return;
      }
      setNotice(`เริ่มบันทึกข้อมูลดิบรอบ #${data.recording.id} สำหรับ ${activeDevice.deviceCode} แล้ว`);
      await loadData();
    } catch {
      setError("เกิดข้อผิดพลาดขณะสั่งเริ่มบันทึกข้อมูล");
    } finally {
      setBusyRecording(false);
    }
  }

  async function handleStopRecording() {
    if (!activeDbRecording) return;
    setError(null);
    setNotice(null);
    setBusyRecording(true);
    try {
      const res = await fetch(`/api/imu/recordings/${activeDbRecording.id}/stop`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        recording?: { id: number; frameCount: number };
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "หยุดบันทึกไม่สำเร็จ");
        return;
      }
      setNotice(
        `บันทึกข้อมูลดิบรอบ #${activeDbRecording.id} เสร็จสมบูรณ์ (${data.recording?.frameCount ?? 0} เฟรม)`,
      );
      await loadData();
    } catch {
      setError("เกิดข้อผิดพลาดขณะหยุดบันทึกข้อมูล");
    } finally {
      setBusyRecording(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`คัดลอก ${label} แล้ว`);
    } catch {
      setError(`ไม่สามารถคัดลอก ${label} อัตโนมัติได้ กรุณาเลือกข้อความแล้วคัดลอกเอง`);
    }
  }

  const backHref = props.operatorRole === "developer" ? "/developer" : "/doctor";

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <header className={styles.topbar}>
          <div className={styles.brandGroup}>
            <Link href={backHref} className={styles.backLink}>
              ← กลับหน้าหลัก
            </Link>
            <MoreLogo size="compact" />
            <div className={styles.titleBlock}>
              <h1>IMU WebSocket Acceptor (6 เซนเซอร์ · 6 แกน a/g)</h1>
              <p>รับสตรีมข้อมูลดิบจาก Raspberry Pi แบบเรียลไทม์และบันทึกเป็นชุดลง PostgreSQL</p>
            </div>
          </div>

          <div className={styles.statusRow}>
            <span
              className={`${styles.pill} ${
                connectionState === "connected" ? styles.pillOnline : styles.pillWarn
              }`}
            >
              <span className={styles.dot} />
              WS หน้าเว็บ:{" "}
              {connectionState === "connected"
                ? "เชื่อมต่อแล้ว"
                : connectionState === "connecting"
                  ? "กำลังเชื่อมต่อ..."
                  : "ขาดการเชื่อมต่อ"}
            </span>
            <span className={`${styles.pill} ${acceptorReachable ? styles.pillOnline : styles.pillWarn}`}>
              <span className={styles.dot} />
              ตัวรับ Acceptor: {acceptorReachable ? "พร้อมทำงาน" : "ไม่ตอบสนอง"}
            </span>
          </div>
        </header>

        {!acceptorReachable && (
          <div className={`${styles.banner} ${styles.bannerError}`} role="alert">
            ยังไม่พบการตอบสนองจากบริการ <strong>imu-acceptor</strong> กรุณารัน{" "}
            <code className={styles.code}>npm run imu:dev</code> (เครื่องพัฒนา) หรือเปิด container{" "}
            <code className={styles.code}>imu</code> ใน <code className={styles.code}>compose.prod.yml</code>
          </div>
        )}

        {wsError && connectionState !== "connected" && (
          <div className={styles.banner} role="status">
            {wsError}
          </div>
        )}

        {error && (
          <div className={`${styles.banner} ${styles.bannerError}`} role="alert">
            {error}
          </div>
        )}

        {notice && (
          <div className={`${styles.banner} ${styles.bannerSuccess}`} role="status">
            {notice}
          </div>
        )}

        {/* Section 1: Devices & Registration */}
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <h2>1. อุปกรณ์ Raspberry Pi (WebSocket Client)</h2>
              <p className={styles.muted}>
                ลงทะเบียนบอร์ด Raspberry Pi เพื่อออก Bearer Token สำหรับเชื่อมต่อผ่านอินเทอร์เน็ตสาธารณะ (wss://)
              </p>
            </div>
            <button
              type="button"
              className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
              onClick={() => void loadData()}
            >
              รีเฟรชสถานะ
            </button>
          </div>

          {ingestUrl && (
            <div className={styles.endpointBox}>
              <div>
                <div className={styles.kpiLabel}>Endpoint สำหรับ Raspberry Pi ส่งข้อมูลเข้า (WS Client → MoRe Server)</div>
                <code className={styles.code}>{ingestUrl}</code>
              </div>
              <button
                type="button"
                className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
                onClick={() => void copyText(ingestUrl, "Ingest URL")}
              >
                คัดลอก URL
              </button>
            </div>
          )}

          <form className={styles.formRow} onSubmit={handleRegisterDevice}>
            <div className={styles.field}>
              <label htmlFor="imu-device-code">รหัสอุปกรณ์ (Device ID)</label>
              <input
                id="imu-device-code"
                className={styles.input}
                placeholder="เช่น pi-imu-01"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                required
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="imu-device-label">ชื่อเรียกอุปกรณ์</label>
              <input
                id="imu-device-label"
                className={styles.input}
                placeholder="เช่น Raspberry Pi ชุดทดสอบ 1"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                required
              />
            </div>
            <button type="submit" className={styles.button} disabled={creatingDevice}>
              {creatingDevice ? "กำลังสร้าง..." : "+ เพิ่มอุปกรณ์ & ออก Token"}
            </button>
          </form>

          {issuedToken && (
            <div className={styles.tokenBox} role="region" aria-label="Device Token">
              <strong>
                Token สำหรับ {issuedToken.deviceCode} (แสดงเพียงครั้งเดียว กรุณาบันทึกไว้ใน Raspberry Pi)
              </strong>
              <code className={styles.code}>Authorization: Bearer {issuedToken.token}</code>
              <div className={styles.deviceActions}>
                <button
                  type="button"
                  className={`${styles.button} ${styles.buttonSmall}`}
                  onClick={() => void copyText(issuedToken.token, "Device Token")}
                >
                  คัดลอก Token
                </button>
                <button
                  type="button"
                  className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
                  onClick={() => setIssuedToken(null)}
                >
                  ปิดกล่องนี้
                </button>
              </div>
            </div>
          )}

          <div className={styles.deviceList}>
            {loading ? (
              <p className={styles.muted}>กำลังโหลดรายการอุปกรณ์...</p>
            ) : mergedDevices.length === 0 ? (
              <p className={styles.muted}>ยังไม่มีอุปกรณ์ลงทะเบียน กรุณาเพิ่มอุปกรณ์ด้านบนก่อนเริ่มรับข้อมูล</p>
            ) : (
              mergedDevices.map((device) => {
                const selected = activeDevice?.deviceCode === device.deviceCode;
                return (
                  <div
                    key={device.id}
                    className={`${styles.deviceItem} ${selected ? styles.deviceItemSelected : ""}`}
                  >
                    <div className={styles.deviceInfo}>
                      <div className={styles.deviceTitle}>
                        <span>{device.label}</span>
                        <code className={styles.code}>({device.deviceCode})</code>
                        <span
                          className={`${styles.pill} ${
                            device.connected ? styles.pillOnline : ""
                          }`}
                        >
                          <span className={styles.dot} />
                          {device.connected ? `ออนไลน์ · ${device.measuredHz} Hz` : "ออฟไลน์"}
                        </span>
                        {device.activeRecordingId && (
                          <span className={`${styles.pill} ${styles.pillRecording}`}>
                            ● กำลังบันทึก #{device.activeRecordingId}
                          </span>
                        )}
                      </div>
                      <p className={styles.muted}>
                        เชื่อมต่อล่าสุด: {formatDateTime(device.lastSeenAt)}
                      </p>
                    </div>

                    <div className={styles.deviceActions}>
                      <button
                        type="button"
                        className={`${styles.button} ${
                          selected ? "" : styles.buttonSecondary
                        } ${styles.buttonSmall}`}
                        onClick={() => setSelectedDeviceCode(device.deviceCode)}
                      >
                        {selected ? "กำลังดูตัวนี้" : "เลือกดูค่าสด"}
                      </button>
                      <button
                        type="button"
                        className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
                        onClick={() => void handleRotateToken(device)}
                      >
                        ออก Token ใหม่
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Section 2: Live 6-Sensor Monitor & Recording Controls */}
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <h2>
                2. ค่าดิบสด 6 เซนเซอร์ (a: ความเร่ง · g: ไจโรสโคป)
                {activeDevice ? ` — ${activeDevice.deviceCode}` : ""}
              </h2>
              <p className={styles.muted}>
                แสดงผลค่าสดแบบ Throttle (~12 Hz) เพื่อให้หน้าจอลื่น ส่วนการบันทึกจะเก็บทุกเฟรมเต็มความถี่ลง PostgreSQL
              </p>
            </div>
          </div>

          <div className={styles.kpiGrid}>
            <div className={styles.kpiCard}>
              <span className={styles.kpiLabel}>สถานะ Raspberry Pi</span>
              <span className={styles.kpiValue}>
                {activeDevice?.connected ? "ออนไลน์" : "รอเชื่อมต่อ"}
              </span>
            </div>
            <div className={styles.kpiCard}>
              <span className={styles.kpiLabel}>อัตราการรับจริง</span>
              <span className={styles.kpiValue}>
                {activeDevice ? `${activeDevice.measuredHz} Hz` : "0 Hz"}
              </span>
            </div>
            <div className={styles.kpiCard}>
              <span className={styles.kpiLabel}>เฟรมที่บันทึกในรอบนี้</span>
              <span className={styles.kpiValue}>
                {activeDevice?.activeRecordingFrames ?? 0}
              </span>
            </div>
            <div className={styles.kpiCard}>
              <span className={styles.kpiLabel}>แพ็กเก็ตหล่น (Seq Gap)</span>
              <span className={styles.kpiValue}>{activeDevice?.droppedFrames ?? 0}</span>
            </div>
          </div>

          <div className={styles.controlsRow}>
            <div className={styles.field}>
              <label htmlFor="imu-recording-notes">บันทึกช่วยจำสำหรับรอบอัดข้อมูลดิบ (ไม่บังคับ)</label>
              <input
                id="imu-recording-notes"
                className={styles.input}
                placeholder="เช่น ทดสอบเหยียดเข่าข้างขวา 5 ครั้ง (ยังไม่ได้ล็อกตำแหน่ง)"
                value={recordingNotes}
                onChange={(e) => setRecordingNotes(e.target.value)}
                disabled={Boolean(activeDbRecording)}
              />
            </div>

            {activeDbRecording ? (
              <button
                type="button"
                className={`${styles.button} ${styles.buttonDanger}`}
                disabled={busyRecording}
                onClick={() => void handleStopRecording()}
              >
                {busyRecording ? "กำลังหยุด..." : `■ หยุดบันทึกรอบ #${activeDbRecording.id}`}
              </button>
            ) : (
              <button
                type="button"
                className={styles.button}
                disabled={!activeDevice || busyRecording || !acceptorReachable}
                onClick={() => void handleStartRecording()}
              >
                {busyRecording ? "กำลังเริ่ม..." : "● เริ่มบันทึกข้อมูลดิบ"}
              </button>
            )}
          </div>

          <div className={styles.sensorGrid}>
            {displayedSensorIds.map((sensorId) => {
              const reading = activeDevice?.latestFrame?.sensors?.[sensorId];
              return (
                <div key={sensorId} className={styles.sensorCard}>
                  <div className={styles.sensorHead}>
                    <span className={styles.sensorId}>{sensorId}</span>
                    <span className={styles.muted}>
                      {reading ? `ts: ${activeDevice?.latestFrame?.tsMs ?? "—"} ms` : "รอข้อมูล"}
                    </span>
                  </div>
                  <input
                    aria-label={`ตำแหน่งเซนเซอร์ ${sensorId}`}
                    className={styles.placementInput}
                    placeholder="ตำแหน่งติดตั้ง (เช่น unassigned / ต้นขาขวา)"
                    value={sensorPlacements[sensorId] ?? "unassigned"}
                    onChange={(e) =>
                      setSensorPlacements((prev) => ({ ...prev, [sensorId]: e.target.value }))
                    }
                    disabled={Boolean(activeDbRecording)}
                  />
                  <div className={styles.axesGrid}>
                    <div className={styles.axisCell}>
                      <span className={styles.axisName}>ax</span>
                      <span className={styles.axisNum}>{formatAxis(reading?.ax)}</span>
                    </div>
                    <div className={styles.axisCell}>
                      <span className={styles.axisName}>ay</span>
                      <span className={styles.axisNum}>{formatAxis(reading?.ay)}</span>
                    </div>
                    <div className={styles.axisCell}>
                      <span className={styles.axisName}>az</span>
                      <span className={styles.axisNum}>{formatAxis(reading?.az)}</span>
                    </div>
                    <div className={styles.axisCell}>
                      <span className={styles.axisName}>gx</span>
                      <span className={styles.axisNum}>{formatAxis(reading?.gx)}</span>
                    </div>
                    <div className={styles.axisCell}>
                      <span className={styles.axisName}>gy</span>
                      <span className={styles.axisNum}>{formatAxis(reading?.gy)}</span>
                    </div>
                    <div className={styles.axisCell}>
                      <span className={styles.axisName}>gz</span>
                      <span className={styles.axisNum}>{formatAxis(reading?.gz)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 3: Saved Raw Recordings & Export */}
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <h2>3. ประวัติการบันทึกข้อมูลดิบ (PostgreSQL Raw Chunks)</h2>
              <p className={styles.muted}>
                ดาวน์โหลดข้อมูลดิบทุกเฟรม (6 เซนเซอร์ × 6 แกน) เป็นไฟล์ CSV หรือ JSON เพื่อนำไปวิเคราะห์ต่อ
              </p>
            </div>
          </div>

          {recordings.length === 0 ? (
            <p className={styles.muted}>ยังไม่มีรอบบันทึกข้อมูลดิบ กดปุ่ม &ldquo;เริ่มบันทึกข้อมูลดิบ&rdquo; ด้านบนเพื่อเริ่มเก็บข้อมูล</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>รอบ</th>
                    <th>อุปกรณ์</th>
                    <th>สถานะ</th>
                    <th>เริ่มบันทึก</th>
                    <th>เฟรม</th>
                    <th>ก้อนข้อมูล</th>
                    <th>หล่น</th>
                    <th>หมายเหตุ</th>
                    <th>ส่งออกข้อมูลดิบ</th>
                  </tr>
                </thead>
                <tbody>
                  {recordings.map((rec) => (
                    <tr key={rec.id}>
                      <td className={styles.numCell}>#{rec.id}</td>
                      <td>
                        <div>{rec.deviceCode}</div>
                      </td>
                      <td>
                        <span
                          className={`${styles.pill} ${
                            rec.status === "recording"
                              ? styles.pillRecording
                              : rec.status === "completed"
                                ? styles.pillOnline
                                : styles.pillWarn
                          }`}
                        >
                          {rec.status === "recording"
                            ? "กำลังบันทึก"
                            : rec.status === "completed"
                              ? "เสร็จสิ้น"
                              : "หยุดไม่สมบูรณ์"}
                        </span>
                      </td>
                      <td className={styles.numCell}>{formatDateTime(rec.startedAt)}</td>
                      <td className={styles.numCell}>{rec.frameCount}</td>
                      <td className={styles.numCell}>{rec.chunkCount}</td>
                      <td className={styles.numCell}>{rec.droppedFrames}</td>
                      <td>{rec.notes || "—"}</td>
                      <td>
                        <div className={styles.exportGroup}>
                          <a
                            href={`/api/imu/recordings/${rec.id}/export?format=csv`}
                            className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
                          >
                            CSV
                          </a>
                          <a
                            href={`/api/imu/recordings/${rec.id}/export?format=json`}
                            className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
                          >
                            JSON
                          </a>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
