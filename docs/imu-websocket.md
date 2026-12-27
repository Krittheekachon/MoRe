# คู่มือระบบรับข้อมูล IMU ผ่าน WebSocket (MoRe IMU Acceptor)

เอกสารนี้อธิบายสถาปัตยกรรม, การตั้งค่า Cloudflare Tunnel, การทดสอบด้วยตัวจำลอง Raspberry Pi และสเปกโปรโตคอล JSON + ตัวอย่างโค้ด Python สำหรับส่งต่อให้ **ทีม Raspberry Pi / IMU**

---

## 1. Topology การเชื่อมต่อ (อินเทอร์เน็ตสาธารณะ + Cloudflare Tunnel)

```text
[IMU 6 ตัว (แกน a, g)] ──► [Raspberry Pi (WS Client)]
                                 │  wss://<your-domain>/ws/imu/ingest
                                 │  Header: Authorization: Bearer <DEVICE_TOKEN>
                                 ▼
                      [Cloudflare Tunnel Edge (TLS)]
                        ├─ Path: /ws/imu/*  ──► http://127.0.0.1:3002 (imu container)
                        └─ Path: (อื่นๆ)     ──► http://127.0.0.1:3000 (web container)
                                 │
                                 ▼
              [MoRe IMU WebSocket Acceptor :3002 (WS Server)]
                ├─ บันทึกข้อมูลดิบทุก ~1 วินาที ──► PostgreSQL (`imu_raw_chunks`)
                └─ ส่งต่อค่าสด (Throttle ~15 Hz) ──► Browser `/imu` (`wss://.../ws/imu/stream`)
```

- **MoRe (`imu` container)** ทำหน้าที่เป็น **WebSocket Server** รอรับการเชื่อมต่อที่พอร์ต `3002`
- **Raspberry Pi** ทำหน้าที่เป็น **WebSocket Client** เชื่อมต่อขาออกผ่าน `wss://` (ใช้งานได้ทันทีแม้ Pi จะอยู่หลัง Wi-Fi บ้าน / ฮอตสปอต 4G / NAT)

---

## 2. ตั้งค่า Cloudflare Tunnel บนเซิร์ฟเวอร์ (ทำครั้งเดียว)

เข้าไปที่ **Cloudflare Zero Trust → Networks → Tunnels → เลือก Tunnel ของ MoRe → Public Hostname**:

1. เพิ่มเส้นทาง **สำหรับ IMU WebSocket** (ต้องอยู่เหนือ catch-all ของเว็บ):
   - **Domain:** โดเมนเดิมของ MoRe (เช่น `more.yourdomain.com`)
   - **Path:** `ws/imu/*` (หรือ `/ws/imu/*` ตามหน้าจอ Cloudflare)
   - **Service Type:** `HTTP`
   - **URL:** `127.0.0.1:3002`
2. เส้นทางหลักเดิมของเว็บยังคงเดิม:
   - **Domain:** `more.yourdomain.com`, **Path:** *(เว้นว่าง)* → `HTTP` → `127.0.0.1:3000`

> *(ทางเลือก)* หากอยากแยก Subdomain เช่น `imu.yourdomain.com` → `HTTP` → `127.0.0.1:3002` ให้เพิ่ม `IMU_PUBLIC_WS_URL=wss://imu.yourdomain.com` ใน `/srv/more/.env` แล้ว recreate `web`

---

## 3. สเปกโปรโตคอลสำหรับทีม Raspberry Pi (Protocol v1)

### การเชื่อมต่อและยืนยันตัวตน
- **URL:** `wss://<your-domain>/ws/imu/ingest` (ตอนทดสอบในเครื่องพัฒนา: `ws://127.0.0.1:3002/ws/imu/ingest`)
- **Authentication:** ส่ง Header `Authorization: Bearer <DEVICE_TOKEN>` ตอนเปิด WebSocket (หรือส่ง `"token": "<DEVICE_TOKEN>"` ในข้อความ `hello` แรกภายใน 8 วินาที)
- **ขีดจำกัดความปลอดภัย:** ขนาดข้อความไม่เกิน 128 KiB, รองรับสูงสุด 6 เซนเซอร์ต่อเฟรม และสูงสุด 200 เฟรมต่อ 1 batch

### ข้อความที่ 1 — `hello` (ส่ง 1 ครั้งทันทีที่ต่อติด)
```json
{
  "type": "hello",
  "protocolVersion": 1,
  "deviceId": "pi-imu-01",
  "sampleRateHz": 50,
  "sensors": [
    { "id": "imu_1", "placement": "unassigned" },
    { "id": "imu_2", "placement": "unassigned" },
    { "id": "imu_3", "placement": "unassigned" },
    { "id": "imu_4", "placement": "unassigned" },
    { "id": "imu_5", "placement": "unassigned" },
    { "id": "imu_6", "placement": "unassigned" }
  ]
}
```
เมื่อสำเร็จ เซิร์ฟเวอร์จะตอบกลับ:
```json
{ "type": "ack", "status": "ok", "deviceId": "pi-imu-01", "serverTimeMs": 1798360000000, "activeRecordingId": null }
```

### ข้อความที่ 2 — `imu_batch` (แนะนำ: รวม 5 เฟรมต่อ 1 แพ็กเก็ตที่ 50 Hz = 10 แพ็กเก็ต/วินาที)
รองรับเฉพาะ 6 แกนดิบ (`ax, ay, az` ความเร่ง และ `gx, gy, gz` ไจโรสโคป):
```json
{
  "type": "imu_batch",
  "deviceId": "pi-imu-01",
  "seq": 1042,
  "frames": [
    {
      "tsMs": 128450,
      "sensors": {
        "imu_1": { "ax": 0.12, "ay": 9.75, "az": -0.34, "gx": 0.01, "gy": -0.45, "gz": 0.02 },
        "imu_2": { "ax": 0.08, "ay": 9.81, "az": -0.10, "gx": 0.00, "gy": -0.12, "gz": 0.01 },
        "imu_3": { "ax": -0.05, "ay": 9.70, "az": 0.22, "gx": 0.02, "gy": 0.05, "gz": -0.01 },
        "imu_4": { "ax": 0.15, "ay": 9.68, "az": -0.40, "gx": -0.03, "gy": -0.50, "gz": 0.04 },
        "imu_5": { "ax": 0.02, "ay": 9.79, "az": 0.05, "gx": 0.01, "gy": 0.00, "gz": 0.00 },
        "imu_6": { "ax": -0.11, "ay": 9.72, "az": 0.18, "gx": 0.00, "gy": 0.11, "gz": -0.02 }
      }
    }
  ]
}
```
> *(หมายเหตุ)* หากฝั่ง Pi ส่งทีละ 1 เฟรม สามารถส่ง `"type": "imu_sample"` พร้อม `tsMs` และ `sensors` ระดับบนสุดได้ ตัวรับจะแปลงให้อัตโนมัติ

### ข้อความคำสั่งจากเซิร์ฟเวอร์ → Raspberry Pi
- `{ "type": "control", "command": "start_recording", "recordingId": 12 }`
- `{ "type": "control", "command": "stop_recording", "recordingId": 12 }`
- `{ "type": "error", "code": "...", "message": "..." }`

---

## 4. ตัวอย่างโค้ด Python WebSocket Client สำหรับ Raspberry Pi

ติดตั้งบน Raspberry Pi:
```bash
pip install websockets
```

ตัวอย่างสคริปต์ `pi_imu_client.py` (พร้อม Auto-Reconnect และส่งข้อมูลแบบ Batch 6 ตัว):
```python
import asyncio
import json
import os
import time
import websockets

WS_URL = os.environ.get("IMU_WS_URL", "wss://more.yourdomain.com/ws/imu/ingest")
DEVICE_ID = os.environ.get("IMU_DEVICE_ID", "pi-imu-01")
DEVICE_TOKEN = os.environ["IMU_DEVICE_TOKEN"]
SAMPLE_RATE_HZ = 50
BATCH_SIZE = 5
SENSOR_IDS = ["imu_1", "imu_2", "imu_3", "imu_4", "imu_5", "imu_6"]

def read_all_6_sensors() -> dict:
    """แทนที่ฟังก์ชันนี้ด้วยการอ่านค่าจริงจาก IMU ทั้ง 6 ตัว (ax, ay, az, gx, gy, gz)"""
    return {
        sid: {"ax": 0.0, "ay": 9.81, "az": 0.0, "gx": 0.0, "gy": 0.0, "gz": 0.0}
        for sid in SENSOR_IDS
    }

async def listen_server(ws):
    async for raw in ws:
        print("<- server:", raw)

async def run():
    boot_ns = time.monotonic_ns()
    seq = 0
    backoff = 1

    while True:
        try:
            headers = {"Authorization": f"Bearer {DEVICE_TOKEN}"}
            async with websockets.connect(
                WS_URL,
                additional_headers=headers,
                ping_interval=15,
                ping_timeout=10,
            ) as ws:
                backoff = 1
                await ws.send(json.dumps({
                    "type": "hello",
                    "protocolVersion": 1,
                    "deviceId": DEVICE_ID,
                    "sampleRateHz": SAMPLE_RATE_HZ,
                    "sensors": [{"id": sid, "placement": "unassigned"} for sid in SENSOR_IDS],
                }))

                listener = asyncio.create_task(listen_server(ws))
                interval = 1.0 / SAMPLE_RATE_HZ
                frames = []

                try:
                    while True:
                        t0 = time.monotonic()
                        ts_ms = (time.monotonic_ns() - boot_ns) // 1_000_000
                        frames.append({"tsMs": int(ts_ms), "sensors": read_all_6_sensors()})

                        if len(frames) >= BATCH_SIZE:
                            seq += 1
                            await ws.send(json.dumps({
                                "type": "imu_batch",
                                "deviceId": DEVICE_ID,
                                "seq": seq,
                                "frames": frames,
                            }))
                            frames.clear()

                        sleep_s = interval - (time.monotonic() - t0)
                        if sleep_s > 0:
                            await asyncio.sleep(sleep_s)
                finally:
                    listener.cancel()

        except Exception as exc:
            print(f"disconnected ({exc}); reconnecting in {backoff}s...")
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 10)

if __name__ == "__main__":
    asyncio.run(run())
```

---

## 5. วิธีทดสอบในเครื่องพัฒนา (ไม่ต้องรอฮาร์ดแวร์จริง)

1. เปิด PostgreSQL (`docker compose up -d db`) และรัน migration (`npx --no-install prisma migrate deploy --config prisma7.config.ts`)
2. เปิดตัวรับ IMU WebSocket Acceptor:
   ```bash
   npm run imu:dev
   ```
3. เปิด Next.js (`npm run dev`) แล้วล็อกอินบัญชีหมอ (`/doctor/login`) หรือ `dev/password` จากนั้นเปิดหน้า **`/imu`**
4. สร้างอุปกรณ์ใหม่ในหน้า `/imu` (หรือใช้ CLI `npm run imu:device -- --code pi-imu-01 --label "Pi 1"`) แล้วคัดลอก `IMU_DEVICE_TOKEN`
5. รันตัวจำลอง Raspberry Pi ยิงข้อมูลดิบ 6 ตัวที่ 50 Hz:
   ```bash
   npm run imu:mock -- --device pi-imu-01 --token <TOKEN_ที่คัดลอกมา>
   ```
6. ดูตัวเลข 6 เซนเซอร์วิ่งสดบนหน้า `/imu`, กด **เริ่มบันทึกข้อมูลดิบ → หยุดบันทึก**, แล้วกดดาวน์โหลด **CSV / JSON** เพื่อตรวจข้อมูลดิบทุกเฟรมได้เลย
