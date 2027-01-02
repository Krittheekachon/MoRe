export type LightingQuality = "normal" | "bright" | "glare";

export type LightingMetrics = {
  meanLuma: number;
  clippedRatio: number;
  quality: LightingQuality;
};

/** Fast perceptual luminance and highlight-clipping analysis on RGBA pixels. */
export function analyzeLuminance(rgba: Uint8ClampedArray): LightingMetrics {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount <= 0) return { meanLuma: 128, clippedRatio: 0, quality: "normal" };
  let lumaSum = 0;
  let clipped = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const y = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    lumaSum += y;
    if (y >= 238) clipped++;
  }
  const meanLuma = lumaSum / pixelCount;
  const clippedRatio = clipped / pixelCount;
  const quality: LightingQuality =
    clippedRatio >= 0.28 || meanLuma >= 205
      ? "glare"
      : clippedRatio >= 0.12 || meanLuma >= 180
        ? "bright"
        : "normal";
  return { meanLuma, clippedRatio, quality };
}

/**
 * Builds a 256-entry tone-mapping LUT that compresses washed-out highlights
 * and expands midtone contrast when bright light or backlighting degrades pose edges.
 */
export function buildBrightLightLut(meanLuma: number, clippedRatio: number): Uint8Array {
  const lut = new Uint8Array(256);
  const severity = Math.min(1, Math.max(0, Math.max((clippedRatio - 0.1) / 0.35, (meanLuma - 170) / 65)));
  const gamma = 1 + severity * 0.65; // 1.0 (normal) -> 1.65 (strong highlight compression)
  const blackFloor = Math.round(severity * 18); // mild contrast stretch on washed haze
  const span = Math.max(1, 255 - blackFloor);
  for (let v = 0; v < 256; v++) {
    const stretched = Math.max(0, Math.min(1, (v - blackFloor) / span));
    // Gamma > 1 pulls overexposed bright values down while preserving leg/clothing edges.
    const mapped = Math.pow(stretched, gamma);
    lut[v] = Math.max(0, Math.min(255, Math.round(mapped * 255)));
  }
  return lut;
}

export function applyLutInPlace(rgba: Uint8ClampedArray, lut: Uint8Array): void {
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = lut[rgba[i]];
    rgba[i + 1] = lut[rgba[i + 1]];
    rgba[i + 2] = lut[rgba[i + 2]];
  }
}

/**
 * Per-crop adaptive contrast normalization (2nd–98th percentile stretch + bright gamma)
 * applied to the tight person crop before RTMPose so bright background windows no longer wash out leg edges.
 */
export function normalizeCropRgba(rgba: Uint8ClampedArray): void {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount <= 0) return;
  const hist = new Uint32Array(256);
  let sum = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const y = Math.min(255, Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]));
    hist[y]++;
    sum += y;
  }
  const lowTarget = Math.floor(pixelCount * 0.02);
  const highTarget = Math.floor(pixelCount * 0.98);
  let acc = 0;
  let low = 0;
  let high = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget) { low = v; break; }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highTarget) { high = v; break; }
  }
  const mean = sum / pixelCount;
  const range = high - low;
  // Skip when the crop already has well-balanced full dynamic range and neutral brightness.
  if (range >= 195 && low <= 25 && high >= 225 && mean >= 90 && mean <= 168) return;
  const safeRange = Math.max(32, range);
  const gamma = mean > 175 ? 1.35 : mean < 75 ? 0.8 : 1.0;
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    const norm = Math.max(0, Math.min(1, (v - low) / safeRange));
    lut[v] = Math.max(0, Math.min(255, Math.round(Math.pow(norm, gamma) * 255)));
  }
  applyLutInPlace(rgba, lut);
}
