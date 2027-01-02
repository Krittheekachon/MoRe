import { pointConfidence } from "./cycle";
import type { PosePoint } from "./types";

export const RTMPOSE_WIDTH = 192;
export const RTMPOSE_HEIGHT = 256;
export const RTMPOSE_SIMCC_SPLIT_RATIO = 2.0;
export const RTMPOSE_NUM_KEYPOINTS = 17;

const RTMPOSE_MEAN = [123.675, 116.28, 103.53] as const;
const RTMPOSE_STD = [58.395, 57.12, 57.375] as const;

/** Maps COCO-17 torso & lower-limb keypoints directly into MediaPipe's 33-point layout. */
export const COCO_TO_MEDIAPIPE_MAP: readonly [cocoIndex: number, mpIndex: number][] = [
  [5, 11],  // left shoulder
  [6, 12],  // right shoulder
  [11, 23], // left hip
  [12, 24], // right hip
  [13, 25], // left knee
  [14, 26], // right knee
  [15, 27], // left ankle
  [16, 28], // right ankle
];

export type PersonCrop = {
  /** Center X in source image pixels */
  cx: number;
  /** Center Y in source image pixels */
  cy: number;
  /** Crop width in source image pixels (matches 192:256 aspect ratio) */
  scaleW: number;
  /** Crop height in source image pixels (matches 192:256 aspect ratio) */
  scaleH: number;
};

export type DecodedKeypoint = {
  /** Normalized [0..1] X in source image */
  x: number;
  /** Normalized [0..1] Y in source image */
  y: number;
  /** Peak SimCC score (higher = stronger keypoint localization) */
  score: number;
};

/**
 * Computes a generous aspect-matched (192x256) person crop from MediaPipe landmarks
 * (and optional previous RTMPose keypoints) so extended legs never exit the crop.
 */
export function computePersonCrop(
  points: PosePoint[],
  imageWidth: number,
  imageHeight: number,
  padding = 1.45,
  extraPoints?: DecodedKeypoint[] | null,
): PersonCrop | null {
  if (!points.length || imageWidth <= 0 || imageHeight <= 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < -0.05 || p.x > 1.05 || p.y < -0.05 || p.y > 1.05) continue;
    if (pointConfidence(p) < 0.25) continue;
    const px = Math.max(0, Math.min(imageWidth, p.x * imageWidth));
    const py = Math.max(0, Math.min(imageHeight, p.y * imageHeight));
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
    count++;
  }

  if (extraPoints) {
    for (let i = 0; i < extraPoints.length; i++) {
      const p = extraPoints[i];
      if (!p || p.score < 0.45 || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) continue;
      const px = p.x * imageWidth;
      const py = p.y * imageHeight;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
  }

  if (count < 4 || maxX - minX < 24 || maxY - minY < 24) return null;

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  let scaleW = (maxX - minX) * padding;
  let scaleH = (maxY - minY) * padding;
  const aspect = RTMPOSE_WIDTH / RTMPOSE_HEIGHT; // 0.75
  if (scaleW > scaleH * aspect) {
    scaleH = scaleW / aspect;
  } else {
    scaleW = scaleH * aspect;
  }
  return { cx, cy, scaleW, scaleH };
}

/** Smooths crop window across frames so Stage-1 box jitter never shakes Stage-2 RTMPose. */
export function smoothPersonCrop(prev: PersonCrop | null, next: PersonCrop): PersonCrop {
  if (!prev) return next;
  // Expand quickly if the leg extends outward; settle smoothly when shrinking or shifting.
  const alphaPos = 0.25;
  const alphaW = next.scaleW > prev.scaleW ? 0.55 : 0.12;
  const alphaH = next.scaleH > prev.scaleH ? 0.55 : 0.12;
  const scaleW = prev.scaleW + (next.scaleW - prev.scaleW) * alphaW;
  const scaleH = prev.scaleH + (next.scaleH - prev.scaleH) * alphaH;
  const aspect = RTMPOSE_WIDTH / RTMPOSE_HEIGHT;
  const finalW = scaleW > scaleH * aspect ? scaleW : scaleH * aspect;
  const finalH = finalW / aspect;
  return {
    cx: prev.cx + (next.cx - prev.cx) * alphaPos,
    cy: prev.cy + (next.cy - prev.cy) * alphaPos,
    scaleW: finalW,
    scaleH: finalH,
  };
}

/** Converts a 192x256 RGBA crop buffer into an NCHW Float32 tensor normalized for RTMPose. */
export function rgbaToRtmposeTensor(rgba: Uint8ClampedArray): Float32Array {
  const planeSize = RTMPOSE_WIDTH * RTMPOSE_HEIGHT;
  const tensor = new Float32Array(3 * planeSize);
  const invStdR = 1 / RTMPOSE_STD[0];
  const invStdG = 1 / RTMPOSE_STD[1];
  const invStdB = 1 / RTMPOSE_STD[2];

  for (let i = 0, p = 0; i < planeSize; i++, p += 4) {
    tensor[i] = (rgba[p] - RTMPOSE_MEAN[0]) * invStdR;
    tensor[planeSize + i] = (rgba[p + 1] - RTMPOSE_MEAN[1]) * invStdG;
    tensor[2 * planeSize + i] = (rgba[p + 2] - RTMPOSE_MEAN[2]) * invStdB;
  }
  return tensor;
}

/** Decodes SimCC 1D X/Y logits with sub-pixel parabolic peak refinement into normalized [0..1] image coords. */
export function decodeSimcc(
  simccX: Float32Array,
  simccY: Float32Array,
  crop: PersonCrop,
  imageWidth: number,
  imageHeight: number,
): DecodedKeypoint[] {
  const wx = Math.floor(simccX.length / RTMPOSE_NUM_KEYPOINTS);
  const wy = Math.floor(simccY.length / RTMPOSE_NUM_KEYPOINTS);
  const out: DecodedKeypoint[] = [];
  const left = crop.cx - crop.scaleW * 0.5;
  const top = crop.cy - crop.scaleH * 0.5;

  for (let k = 0; k < RTMPOSE_NUM_KEYPOINTS; k++) {
    const xBase = k * wx;
    let bestX = 0;
    let bestXVal = -Infinity;
    for (let i = 0; i < wx; i++) {
      const v = simccX[xBase + i];
      if (v > bestXVal) { bestXVal = v; bestX = i; }
    }
    const yBase = k * wy;
    let bestY = 0;
    let bestYVal = -Infinity;
    for (let i = 0; i < wy; i++) {
      const v = simccY[yBase + i];
      if (v > bestYVal) { bestYVal = v; bestY = i; }
    }

    let subX = bestX;
    if (bestX > 0 && bestX < wx - 1) {
      const l = simccX[xBase + bestX - 1];
      const r = simccX[xBase + bestX + 1];
      const denom = l - 2 * bestXVal + r;
      if (Math.abs(denom) > 1e-6) subX += Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / denom));
    }
    let subY = bestY;
    if (bestY > 0 && bestY < wy - 1) {
      const l = simccY[yBase + bestY - 1];
      const r = simccY[yBase + bestY + 1];
      const denom = l - 2 * bestYVal + r;
      if (Math.abs(denom) > 1e-6) subY += Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / denom));
    }

    const cropX = subX / RTMPOSE_SIMCC_SPLIT_RATIO;
    const cropY = subY / RTMPOSE_SIMCC_SPLIT_RATIO;
    const px = left + (cropX / RTMPOSE_WIDTH) * crop.scaleW;
    const py = top + (cropY / RTMPOSE_HEIGHT) * crop.scaleH;
    const rawScore = Math.min(bestXVal, bestYVal);
    const score = rawScore > 1.0 ? 1 / (1 + Math.exp(-rawScore)) : Math.max(0, Math.min(1, rawScore));

    out.push({
      x: px / imageWidth,
      y: py / imageHeight,
      score,
    });
  }

  return out;
}

/**
 * Lightweight 1-Euro velocity-adaptive smoother for Stage-2 RTMPose keypoints.
 * Heavily damps micro-bounce when holding/moving slowly while preserving fast leg-extension peaks.
 */
export class OneEuroKeypointFilter {
  private state = new Map<number, { x: number; y: number; dx: number; dy: number; at: number }>();

  constructor(
    private minCutoff = 1.6,
    private beta = 3.2,
    private dCutoff = 1.0,
    private maxGapMs = 500,
  ) {}

  reset() {
    this.state.clear();
  }

  private alpha(cutoff: number, dtSec: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / Math.max(1e-4, dtSec));
  }

  update(keypoints: DecodedKeypoint[], atMs: number): DecodedKeypoint[] {
    return keypoints.map((kp, idx) => {
      if (!Number.isFinite(kp.x) || !Number.isFinite(kp.y) || kp.score < 0.35) {
        this.state.delete(idx);
        return kp;
      }
      const prev = this.state.get(idx);
      const dtMs = prev ? atMs - prev.at : 0;
      if (!prev || dtMs <= 0 || dtMs > this.maxGapMs) {
        this.state.set(idx, { x: kp.x, y: kp.y, dx: 0, dy: 0, at: atMs });
        return kp;
      }
      const dtSec = dtMs / 1000;
      const aD = this.alpha(this.dCutoff, dtSec);
      const rawDx = (kp.x - prev.x) / dtSec;
      const rawDy = (kp.y - prev.y) / dtSec;
      const dx = prev.dx + aD * (rawDx - prev.dx);
      const dy = prev.dy + aD * (rawDy - prev.dy);
      const speed = Math.hypot(dx, dy);
      const cutoff = this.minCutoff + this.beta * speed;
      const a = this.alpha(cutoff, dtSec);
      const x = prev.x + a * (kp.x - prev.x);
      const y = prev.y + a * (kp.y - prev.y);
      this.state.set(idx, { x, y, dx, dy, at: atMs });
      return { x, y, score: kp.score };
    });
  }
}

/** Detects when single-frame RTMPose swapped left/right knees+ankles relative to reference legs. */
function isLegPairSwapped(refPoints: PosePoint[], rtmposeKpts: DecodedKeypoint[]): boolean {
  const pairs: readonly [mpLeft: number, mpRight: number, cocoLeft: number, cocoRight: number][] = [
    [25, 26, 13, 14], // knees
    [27, 28, 15, 16], // ankles
  ];
  let directSum = 0;
  let swappedSum = 0;
  let counted = 0;

  for (const [mpL, mpR, cocoL, cocoR] of pairs) {
    const ml = refPoints[mpL];
    const mr = refPoints[mpR];
    const rl = rtmposeKpts[cocoL];
    const rr = rtmposeKpts[cocoR];
    if (!ml || !mr || !rl || !rr) continue;
    if (pointConfidence(ml) < 0.45 || pointConfidence(mr) < 0.45) continue;
    if (rl.score < 0.35 || rr.score < 0.35) continue;
    directSum += Math.hypot(ml.x - rl.x, ml.y - rl.y) + Math.hypot(mr.x - rr.x, mr.y - rr.y);
    swappedSum += Math.hypot(ml.x - rr.x, ml.y - rr.y) + Math.hypot(mr.x - rl.x, mr.y - rl.y);
    counted++;
  }

  return counted > 0 && swappedSum < directSum * 0.92;
}

/**
 * Fuses Stage-2 RTMPose keypoints into MediaPipe's 33-point array with RTMPose as the
 * consistent primary tracker for torso/leg joints (no MediaPipe<->RTMPose ping-ponging),
 * while guarding against side-view left/right leg swaps and preserving rigid ankle->heel/toe geometry.
 */
export function fuseMediaPipeWithRtmpose(
  mpPoints: PosePoint[],
  rtmposeKpts: DecodedKeypoint[],
  brightLighting: boolean,
  prevFused?: PosePoint[] | null,
): PosePoint[] {
  if (!mpPoints.length || rtmposeKpts.length < RTMPOSE_NUM_KEYPOINTS) return mpPoints;
  const merged = mpPoints.map(p => ({ ...p }));
  // Check swap against temporally continuous previous fused frame first, falling back to MediaPipe.
  const refPoints = prevFused && prevFused.length === mpPoints.length ? prevFused : mpPoints;
  const legsSwapped = isLegPairSwapped(refPoints, rtmposeKpts);

  for (const [cocoIdx, mpIdx] of COCO_TO_MEDIAPIPE_MAP) {
    const isLegJoint = mpIdx === 25 || mpIdx === 26 || mpIdx === 27 || mpIdx === 28;
    if (isLegJoint && legsSwapped) continue;

    const rtm = rtmposeKpts[cocoIdx];
    const mp = merged[mpIdx];
    if (!mp || !rtm || !Number.isFinite(rtm.x) || !Number.isFinite(rtm.y)) continue;
    if (rtm.x < 0 || rtm.x > 1 || rtm.y < 0 || rtm.y > 1) continue;
    if (rtm.score < 0.4) continue;

    const ref = refPoints[mpIdx] ?? mp;
    const mpConf = pointConfidence(mp);
    const distFromRef = Math.hypot(rtm.x - ref.x, rtm.y - ref.y);

    // Never allow RTMPose to snap onto the opposite (stationary) leg.
    if (isLegJoint) {
      const oppMpIdx = mpIdx % 2 === 1 ? mpIdx + 1 : mpIdx - 1;
      const oppRef = refPoints[oppMpIdx];
      if (oppRef && pointConfidence(oppRef) >= 0.45) {
        const distToOpp = Math.hypot(rtm.x - oppRef.x, rtm.y - oppRef.y);
        if (distToOpp < distFromRef * 0.85) continue;
      }
    }

    // Reject wild teleports (>0.24 from previous/MP reference) while allowing RTMPose to
    // cleanly correct MediaPipe drift during bright light or leg extension.
    if (mpConf >= 0.75 && distFromRef > 0.24) continue;

    // Make confident RTMPose the consistent primary coordinate (eliminates MP<->RTMPose bounce).
    const rtmWeight =
      rtm.score >= 0.52 || brightLighting || mpConf < 0.65
        ? 0.9
        : 0.72;

    const x = mp.x + (rtm.x - mp.x) * rtmWeight;
    const y = mp.y + (rtm.y - mp.y) * rtmWeight;
    const dx = x - mp.x;
    const dy = y - mp.y;

    const fusedVis = Math.max(mp.visibility ?? 0, Math.min(0.95, rtm.score * 1.15));
    const fusedPres = mp.presence !== undefined ? Math.max(mp.presence, Math.min(0.95, rtm.score * 1.15)) : undefined;

    merged[mpIdx] = {
      ...mp,
      x,
      y,
      visibility: fusedVis,
      ...(fusedPres !== undefined ? { presence: fusedPres } : {}),
    };

    // Preserve rigid ankle -> heel/toe geometry when shifting ankle 27/28 so
    // PoseChainContinuity's optional foot-geometry check never fires false disconnects.
    if (mpIdx === 27 || mpIdx === 28) {
      const auxIds = mpIdx === 27 ? [29, 31] : [30, 32];
      for (const auxId of auxIds) {
        const aux = merged[auxId];
        if (!aux || !Number.isFinite(aux.x) || !Number.isFinite(aux.y)) continue;
        merged[auxId] = {
          ...aux,
          x: Math.max(0, Math.min(1, aux.x + dx)),
          y: Math.max(0, Math.min(1, aux.y + dy)),
        };
      }
    }
  }

  return merged;
}
