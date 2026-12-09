# MoRe Problem Log

Shared bug & issue tracker for the MoRe team and advisor.  
Status legend: `🔴 Open` · `🟡 In Progress` · `🟢 Fixed` · `✅ Verified`

> **Privacy note:** Do not include real National IDs, real passwords, or sensitive patient personal data in screenshots committed to Git.

## Summary

| ID | Date | Device / Page | Problem | Status |
| --- | --- | --- | --- | --- |
| BUG-01 | 2026-12-06 | Phone · `/patient/exercises/seated-leg-raise/camera` | Camera overlays block view; Heavy model 404 blocks Start; unclear bilateral (`both`) side selection (`เซต ? / 12`) | 🟢 Fixed |
| BUG-02 | 2026-12-06 | Phone Chrome · `/patient/exercises/seated-leg-raise/camera` | Posture audio/prompts nag before tapping `"เริ่ม"`; ~1s skeleton latency & frequent tracking loss on mobile CPU | 🟢 Fixed |
| BUG-03 | 2026-12-09 | Desktop · `/doctor/patients/[id]` (`bug-02.png`) | Patient profile avatar rendered as an oval instead of a circle; raw English `unspecified` stroke label; duplicate age line & unlabeled HN | 🟢 Fixed |
| BUG-04 | 2026-12-09 | Phone Chrome · `/patient/exercises/seated-leg-raise/camera` (`bug-03.jpeg`) | `"การตรวจท่าไม่พร้อมใช้งาน / โหลดหรือประมวลผลการตรวจท่าไม่ได้"` blocks `"เริ่ม"` after opening camera (GPU→CPU worker fallback failed with `ModuleFactory not set.` / GPU first-frame failure) | 🟢 Fixed |

---

## Issue Details

### BUG-01 — Camera view obstructed, pose model load error, and unclear bilateral side selection
- **Status:** 🟢 Fixed
- **Date:** 2026-12-06
- **Device / Page:** Phone · `/patient/exercises/seated-leg-raise/camera`
- **Problem:**
  1. Top `.pose-chain-check` box and bottom `.pose-control-card` cover ~85% of the live camera preview on mobile without a collapse/hide control.
  2. Error `"โหลดหรือประมวลผลการตรวจท่าไม่ได้ กรุณาปิดกล้องแล้วลองใหม่"` persists even after closing/reopening the camera, keeping `"เริ่ม"` disabled (caused by missing `public/mediapipe/pose_landmarker_heavy.task` while `defaultPoseModel = "heavy"`).
  3. On bilateral (`both`) plans, header displays `เซต ? / 12` and plain `ซ้าย` / `ขวา` buttons give no cue on which side to start with or per-side progress.
- **Screenshot:**

  ![BUG-01](images/bug-01.jpeg)

- **Fix notes:**
  1. Made `.pose-control-card` collapsible via touch drag-down/up handle (phone/tablet) and `ซ่อนแผง` / `แสดงแผง` button (phone & PC) into a slim mini bar (auto-collapses on Start, auto-expands on Pause/Error), replaced the large top `.pose-chain-check` card with a slim dismissible translucent pill, and compacted the pilot notice (`knee-camera.tsx`, `pose-camera.css`).
  2. Provisioned checksum-verified `public/mediapipe/pose_landmarker_heavy.task` (`node scripts/setup-pose-assets.mjs --heavy`) and updated `scripts/setup-pose-assets.mjs` to provision both `full` and `heavy` by default.
  3. Added derived per-side progress (`sideProgress`) in `routine-progress.ts` / `training-service.ts`, auto-selected the first incomplete side (`ข้างซ้าย` → auto-switch to `ข้างขวา` on completion) with clear segmented progress pills (`0/6 เซต`) and header (`ข้างซ้าย · เซต 1 / 6 (รวม 0/12)`). Verified with `tsc`, `eslint`, `next build`, 1,819 pose/routine checks, and live Chromium Heavy-model Playwright checks across 390/820/1440px.

### BUG-02 — Premature posture prompts before `"เริ่ม"`, ~1s mobile skeleton lag & tracking loss
- **Status:** 🟢 Fixed
- **Date:** 2026-12-06
- **Device / Page:** Phone Chrome · `/patient/exercises/seated-leg-raise/camera`
- **Problem:**
  1. Opening the camera immediately played `"intro"` and looped posture guidance before the user pressed `"เริ่ม"`.
  2. Heavy model on CPU-only WASM with uncapped phone camera resolution took ~1 second/frame, repeatedly exceeding `maxFrameGapMs: 500` and forcing tracking resets / redoing the sitting posture.
- **Fix notes:**
  1. Kept `KneeAudio` paused and suppressed `.pose-chain-check` / `.pose-tracking-card` during idle preview until the user presses `"เริ่ม"`; simplified closed-camera prompt to `"กดปุ่ม เปิดกล้อง เพื่อเริ่ม"` (`knee-camera.tsx`).
  2. Per user-approved Option A, switched `defaultPoseModel` to `"full"` (`model-config.ts`; Heavy remains selectable in `/developer`), enabled `GPU` delegate with automatic `CPU` fallback in `worker.ts`, capped `getUserMedia` to `{ width: { ideal: 640 }, height: { ideal: 480 } }`, and lowered `runtime.ts` min frame interval from `100ms` to `50ms`. Verified with `tsc`, `eslint`, `next build`, 1,966 audio/pose/tracking/continuity checks, and 26 live Chromium Playwright checks.

### BUG-03 — Oval patient avatar and profile UX/UI polish on Doctor Patient Profile (`bug-02.png`)
- **Status:** 🟢 Fixed
- **Date:** 2026-12-09
- **Device / Page:** Desktop · `/doctor/patients/[id]`
- **Problem:**
  1. The patient profile avatar (`.doctor-app .profile-avatar`) rendered as a `64×84` vertical oval on desktop/tablet (and `84×64` horizontal oval on mobile) because patient `.profile-avatar` set `flex: 0 0 64px` and `.doctor-app .profile-avatar` overrode `width`/`height` to `84px` without resetting `flex-basis`.
  2. `ประเภทอาการหลอดเลือดสมอง (Stroke Classification)` displayed raw English database enum values (e.g., `unspecified`) instead of Thai labels, and `sex` fell through to raw English for `unspecified`/`other`.
  3. `อายุ` appeared duplicated (under HN and again inside `.profile-stats-bar`), and HN (`00001`) lacked an `HN:` prefix.
- **Screenshot:**

  ![BUG-03](images/bug-02.png)

- **Fix notes:**
  1. Set `flex: 0 0 84px; width: 84px; height: 84px; aspect-ratio: 1 / 1;` on `.doctor-app .profile-avatar` (and `flex: 0 0 72px; aspect-ratio: 1 / 1;` on `.doctor-app .patient-banner-avatar` & `.exercise-icon-avatar`), and aligned `.doctor-app .profile-stats-bar` CSS grid to 3 columns (`src/app/system.css`).
  2. Mapped `stroke_type` and `sex` to canonical Thai labels (`strokeLabel` / `sexLabel`) in `doctor-patient-profile.tsx` and `doctor-patient-assessments.tsx`.
  3. Prefixed `HN:` and removed the duplicate `อายุ:` line from `.profile-user-info` (`doctor-patient-profile.tsx`). Verified with `npx next typegen`, `npx tsc --noEmit`, `npm run lint` (0 errors), `npm run build` (29/29 routes), and Chromium Playwright geometry checks (`84×84` and `72×72`, zero horizontal overflow across `1440px`, `820px`, and `390px`).

### BUG-04 — Pose worker fails on mobile Chrome and disables `"เริ่ม"` (`bug-03.jpeg`)
- **Status:** 🟢 Fixed
- **Date:** 2026-12-09
- **Device / Page:** Phone Chrome · `/patient/exercises/seated-leg-raise/camera`
- **Problem:**
  1. After opening the camera on phone Chrome, pose initialization or first-frame GPU inference failed and displayed `"การตรวจท่าไม่พร้อมใช้งาน / โหลดหรือประมวลผลการตรวจท่าไม่ได้ กรุณาปิดกล้องแล้วลองใหม่"`, keeping `"เริ่ม"` disabled.
  2. Root causes in `src/lib/pose/worker.ts`:
     - `FilesetResolver.forVisionTasks(basePath)` defaulted to `useModule = false` inside `{ type: "module" }` workers, and when `GPU` failed and fell back to `CPU`, ES module `import(wasmLoaderPath)` cached the identical URL as a no-op after MediaPipe cleared `self.ModuleFactory = undefined`, throwing `Error: ModuleFactory not set.`.
     - If `GPU` delegate succeeded during `init` on a worker `OffscreenCanvas` and then threw on the first `detectForVideo(bitmap, timestamp)` frame, `worker.ts` immediately posted `"error"` instead of falling back to `CPU`.
- **Screenshot:**

  ![BUG-04](images/bug-03.jpeg)

- **Fix notes:**
  1. Updated `src/lib/pose/worker.ts` to detect ES module vs classic worker (`isModuleWorker()`) and pass `useModule` to `FilesetResolver.forVisionTasks`, cache-bust `wasmLoaderPath` per attempt (`?attempt=N`) so fallback always re-sets `globalThis.ModuleFactory`, fetch the `.task` model once into a reusable `Uint8Array` (`modelAssetBuffer`), run a `16×16` `ImageBitmap` GPU smoke test during `init` (closing `gpuTask` on failure), add runtime `GPU → CPU` fallback inside `"frame"` if GPU ever throws on a live frame, and enforce strictly monotonic integer timestamps.
  2. Increased `inferenceTimer` in `src/lib/pose/runtime.ts` from `15000ms` to `20000ms` to accommodate mid-stream fallback on slower mobile CPUs.
  3. Verified with `npx next typegen`, `npx tsc --noEmit`, `npm run lint` (0 errors), `npm run build` (29/29 routes), 1,966 pose/audio unit checks, and a Chromium ES module worker test verifying forced `GPU → CPU` fallback and 3-frame `ImageBitmap` inference (`14–16 ms/frame`). Physical phone Chrome retest remains with the user.
