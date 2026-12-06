# MoRe Problem Log

Shared bug & issue tracker for the MoRe team and advisor.  
Status legend: `🔴 Open` · `🟡 In Progress` · `🟢 Fixed` · `✅ Verified`

> **Privacy note:** Do not include real National IDs, real passwords, or sensitive patient personal data in screenshots committed to Git.

## Summary

| ID | Date | Device / Page | Problem | Status |
| --- | --- | --- | --- | --- |
| BUG-01 | 2026-12-06 | Phone · `/patient/exercises/seated-leg-raise/camera` | Camera overlays block view; Heavy model 404 blocks Start; unclear bilateral (`both`) side selection (`เซต ? / 12`) | 🟢 Fixed |
| BUG-02 | 2026-12-06 | Phone Chrome · `/patient/exercises/seated-leg-raise/camera` | Posture audio/prompts nag before tapping `"เริ่ม"`; ~1s skeleton latency & frequent tracking loss on mobile CPU | 🟢 Fixed |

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
