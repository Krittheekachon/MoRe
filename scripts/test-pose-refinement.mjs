import assert from "node:assert/strict";
import fs from "node:fs";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { analyzeLuminance, buildBrightLightLut, applyLutInPlace, normalizeCropRgba } = await jiti.import("../src/lib/pose/frame-lighting.ts");
const { computePersonCrop, smoothPersonCrop, OneEuroKeypointFilter, rgbaToRtmposeTensor, decodeSimcc, fuseMediaPipeWithRtmpose, RTMPOSE_WIDTH, RTMPOSE_HEIGHT, RTMPOSE_NUM_KEYPOINTS } = await jiti.import("../src/lib/pose/rtmpose-refine.ts");
const { poseOverlayConfig } = await jiti.import("../src/lib/pose/overlay-config.ts");

let checks = 0;
const check = (cond, msg) => { assert.ok(cond, msg); checks++; };

// 1) Blue ready skeleton color
check(poseOverlayConfig.statusColors.ready === "#38bdf8", "ready skeleton color is blue");
check(poseOverlayConfig.statusColors["target-reached"] === "#31e981", "target-reached color is green");
check(poseOverlayConfig.statusColors["tracking-lost"] === "#b0b8c4", "tracking-lost color is gray");

// 2) Luminance analysis
const makeSolid = (r, g, b, pixels = 100) => {
  const arr = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < arr.length; i += 4) { arr[i] = r; arr[i + 1] = g; arr[i + 2] = b; arr[i + 3] = 255; }
  return arr;
};
check(analyzeLuminance(makeSolid(120, 120, 120)).quality === "normal", "midtone frame is normal");
check(analyzeLuminance(makeSolid(190, 190, 190)).quality === "bright", "bright frame detected");
check(analyzeLuminance(makeSolid(248, 248, 248)).quality === "glare", "glare frame detected");

// 3) Bright-light LUT monotonicity & highlight compression
const lut = buildBrightLightLut(215, 0.35);
check(lut.length === 256, "LUT has 256 entries");
check(lut[180] < 180, "bright midtones compressed to restore leg edge contrast");
for (let i = 1; i < 256; i++) check(lut[i] >= lut[i - 1], `LUT monotonic at ${i}`);
const brightPx = makeSolid(200, 200, 200, 4);
applyLutInPlace(brightPx, lut);
check(brightPx[0] < 200 && brightPx[3] === 255, "LUT modifies RGB and preserves alpha");

// 4) Per-crop contrast normalization expands washed-out bright crop
const washedCrop = new Uint8ClampedArray(4 * 100);
for (let i = 0; i < 100; i++) {
  const v = 185 + Math.floor((i / 100) * 55); // narrow bright range 185..240
  washedCrop[i * 4] = v; washedCrop[i * 4 + 1] = v; washedCrop[i * 4 + 2] = v; washedCrop[i * 4 + 3] = 255;
}
normalizeCropRgba(washedCrop);
check(washedCrop[0] < 50 && washedCrop[99 * 4] > 200, "washed-out crop contrast expanded");

// 5) Person crop & tensor shape
const mpPoints = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.1 }));
mpPoints[11] = { x: 0.4, y: 0.3, z: 0, visibility: 0.9 };
mpPoints[23] = { x: 0.42, y: 0.55, z: 0, visibility: 0.9 };
mpPoints[25] = { x: 0.55, y: 0.58, z: 0, visibility: 0.85 };
mpPoints[27] = { x: 0.68, y: 0.59, z: 0, visibility: 0.4 }; // bright-light dropped ankle!
mpPoints[29] = { x: 0.66, y: 0.62, z: 0, visibility: 0.8 };
const crop = computePersonCrop(mpPoints, 960, 720);
check(crop !== null, "person crop computed");
check(Math.abs(crop.scaleW / crop.scaleH - RTMPOSE_WIDTH / RTMPOSE_HEIGHT) < 1e-4, "crop matches 192:256 aspect ratio");
const tensor = rgbaToRtmposeTensor(new Uint8ClampedArray(RTMPOSE_WIDTH * RTMPOSE_HEIGHT * 4));
check(tensor.length === 3 * RTMPOSE_WIDTH * RTMPOSE_HEIGHT, "tensor is 3x256x192");

// 6) SimCC decoding round-trip
const wx = RTMPOSE_WIDTH * 2;
const wy = RTMPOSE_HEIGHT * 2;
const simccX = new Float32Array(RTMPOSE_NUM_KEYPOINTS * wx);
const simccY = new Float32Array(RTMPOSE_NUM_KEYPOINTS * wy);
// Put COCO left ankle (k=15) right at crop center
simccX[15 * wx + RTMPOSE_WIDTH] = 0.82;
simccY[15 * wy + RTMPOSE_HEIGHT] = 0.85;
const decoded = decodeSimcc(simccX, simccY, crop, 960, 720);
check(decoded.length === 17, "decoded 17 COCO keypoints");
check(Math.abs(decoded[15].x - crop.cx / 960) < 0.01, "decoded center X matches crop center");
check(Math.abs(decoded[15].y - crop.cy / 720) < 0.01, "decoded center Y matches crop center");
check(decoded[15].score > 0.8, "SimCC peak score preserved");

// 7) Hybrid fusion rescues bright-light ankle while preserving heel (29) and rejecting cross-body swaps
const syntheticRtm = Array.from({ length: 17 }, () => ({ x: 0, y: 0, score: 0 }));
syntheticRtm[15] = { x: 0.70, y: 0.59, score: 0.82 }; // rescue low-vis MP ankle 27
syntheticRtm[5] = { x: 0.95, y: 0.95, score: 0.9 };   // wild jump far from confident MP shoulder 11 -> must reject!
const fused = fuseMediaPipeWithRtmpose(mpPoints, syntheticRtm, true);
check(fused[27].visibility > 0.7, "RTMPose rescues low-visibility bright-light ankle");
check(Math.abs(fused[27].x - 0.70) < 0.01, "fused ankle moves toward RTMPose peak");
check(Math.abs(fused[11].x - 0.4) < 1e-6, "wild jump rejected for confident MP shoulder");
const origAnkleHeelDx = mpPoints[29].x - mpPoints[27].x;
const fusedAnkleHeelDx = fused[29].x - fused[27].x;
check(Math.abs(fusedAnkleHeelDx - origAnkleHeelDx) < 1e-6, "ankle->heel vector preserved rigidly during ankle refinement");

// 7b) Side-view left/right leg swap MUST NOT drag extended leg back toward stationary floor leg!
const raiseMp = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.1 }));
raiseMp[11] = { x: 0.42, y: 0.30, z: 0, visibility: 0.9 };
raiseMp[23] = { x: 0.44, y: 0.56, z: 0, visibility: 0.9 };
raiseMp[24] = { x: 0.43, y: 0.58, z: 0, visibility: 0.85 };
raiseMp[25] = { x: 0.55, y: 0.57, z: 0, visibility: 0.9 }; // extended left knee
raiseMp[26] = { x: 0.54, y: 0.60, z: 0, visibility: 0.85 }; // stationary right knee
raiseMp[27] = { x: 0.68, y: 0.59, z: 0, visibility: 0.88 }; // extended left ankle
raiseMp[28] = { x: 0.55, y: 0.84, z: 0, visibility: 0.85 }; // stationary right ankle on floor
const swappedRtm = Array.from({ length: 17 }, () => ({ x: 0, y: 0, score: 0 }));
swappedRtm[13] = { x: 0.54, y: 0.60, score: 0.8 };
swappedRtm[14] = { x: 0.55, y: 0.57, score: 0.8 };
swappedRtm[15] = { x: 0.55, y: 0.84, score: 0.82 }; // RTMPose put left ankle on the floor leg!
swappedRtm[16] = { x: 0.68, y: 0.59, score: 0.82 }; // RTMPose put right ankle on the extended leg!
const swapSafe = fuseMediaPipeWithRtmpose(raiseMp, swappedRtm, true);
check(Math.abs(swapSafe[27].x - 0.68) < 1e-6 && Math.abs(swapSafe[27].y - 0.59) < 1e-6, "swapped RTMPose never pulls extended leg back to floor");

// Also reject single-leg pull toward opposite stationary ankle during early lift (distance < 0.15)
const earlyMp = raiseMp.map(p => ({ ...p }));
earlyMp[27] = { x: 0.61, y: 0.72, z: 0, visibility: 0.78 }; // lifting partway up
const pullRtm = Array.from({ length: 17 }, () => ({ x: 0, y: 0, score: 0 }));
pullRtm[15] = { x: 0.56, y: 0.83, score: 0.8 }; // lands on stationary right ankle (0.55, 0.84)
const pullSafe = fuseMediaPipeWithRtmpose(earlyMp, pullRtm, true);
check(Math.abs(pullSafe[27].x - 0.61) < 1e-6 && Math.abs(pullSafe[27].y - 0.72) < 1e-6, "RTMPose point near opposite stationary leg never pulls lifting leg back");

// 7c) One-Euro filter damps stationary micro-bounce and smoothPersonCrop expands quickly without jitter
const oneEuro = new OneEuroKeypointFilter();
const jitteredYs = [];
for (let i = 0; i < 12; i++) {
  const kps = Array.from({ length: 17 }, () => ({ x: 0.5, y: 0.5, score: 0.8 }));
  kps[15] = { x: 0.68, y: 0.59 + (i % 2 ? 0.015 : -0.015), score: 0.85 };
  jitteredYs.push(oneEuro.update(kps, i * 100)[15].y);
}
const jitterSpan = Math.max(...jitteredYs.slice(4)) - Math.min(...jitteredYs.slice(4));
check(jitterSpan < 0.022, `One-Euro damps stationary bounce (span=${jitterSpan.toFixed(4)})`);
const smoothedCrop = smoothPersonCrop(crop, { ...crop, cx: crop.cx + 40, scaleW: crop.scaleW + 60, scaleH: crop.scaleH + 80 });
check(smoothedCrop.cx > crop.cx && smoothedCrop.cx < crop.cx + 20, "crop center smooths gently");
check(smoothedCrop.scaleW > crop.scaleW + 25, "crop expands promptly for extending leg");

// 8) Local RTMPose ONNX + ORT WASM assets present
check(fs.existsSync("public/mediapipe/rtmpose/rtmpose-s.onnx"), "rtmpose-s.onnx provisioned");
check(fs.existsSync("public/mediapipe/ort/ort-wasm-simd-threaded.wasm"), "ORT WASM provisioned");

console.log(JSON.stringify({ checks, rtmposeAssetReady: true }));
