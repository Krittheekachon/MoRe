import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { poseTrackingConfig } from "./tracking-config";
import { ortWasmPath, poseModelPath, rtmposeModelPath } from "./model-config";
import { analyzeLuminance, applyLutInPlace, buildBrightLightLut, normalizeCropRgba, type LightingQuality } from "./frame-lighting";
import {
  computePersonCrop,
  decodeSimcc,
  fuseMediaPipeWithRtmpose,
  OneEuroKeypointFilter,
  rgbaToRtmposeTensor,
  RTMPOSE_HEIGHT,
  RTMPOSE_WIDTH,
  smoothPersonCrop,
  type DecodedKeypoint,
  type PersonCrop,
} from "./rtmpose-refine";
import type { PosePoint } from "./types";

type OrtModule = typeof import("onnxruntime-web");
type OrtSession = import("onnxruntime-web").InferenceSession;

let task: PoseLandmarker | null = null;
let closed = false;
let activeDelegate: "GPU" | "CPU" = "CPU";
let cachedOrigin = "";
let cachedModelBytes: Uint8Array | null = null;
let lastTimestamp = 0;
let loaderAttempt = 0;

// Reusable offscreen canvases: compact 384px max width for fast Stage-1 MediaPipe + LUT,
// full-resolution source ImageBitmap for Stage-2 tight 192x256 RTMPose crop.
let lumaCanvas: OffscreenCanvas | null = null;
let lumaCtx: OffscreenCanvasRenderingContext2D | null = null;
let stage1Canvas: OffscreenCanvas | null = null;
let stage1Ctx: OffscreenCanvasRenderingContext2D | null = null;
let cropCanvas: OffscreenCanvas | null = null;
let cropCtx: OffscreenCanvasRenderingContext2D | null = null;

// Stage-2 RTMPose-S ONNX refiner + temporal crop/keypoint stabilizers.
let ortApi: OrtModule | null = null;
let rtmSession: OrtSession | null = null;
let rtmProvider: "webgpu" | "wasm" | "off" = "off";
let rtmInputName = "input";
let rtmOutX = "simcc_x";
let rtmOutY = "simcc_y";
let rtmLoading = false;
let lastCrop: PersonCrop | null = null;
let lastRtmKpts: DecodedKeypoint[] | null = null;
let lastFusedPoints: PosePoint[] | null = null;
let lastFusedAt = -Infinity;
const rtmFilter = new OneEuroKeypointFilter(1.6, 3.2, 1.0, 500);

function resetTemporalRefiner() {
  lastCrop = null;
  lastRtmKpts = null;
  lastFusedPoints = null;
  lastFusedAt = -Infinity;
  rtmFilter.reset();
}

function isModuleWorker(): boolean {
  const importScriptsFn = (self as unknown as { importScripts?: (...urls: string[]) => void }).importScripts;
  if (typeof importScriptsFn !== "function") return false;
  try {
    importScriptsFn();
    return false;
  } catch {
    return true;
  }
}

function canUseWorkerWebGL2(): boolean {
  try {
    const probe = new OffscreenCanvas(1, 1);
    const gl = probe.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function ensureLumaContext() {
  if (!lumaCanvas) {
    lumaCanvas = new OffscreenCanvas(64, 48);
    lumaCtx = lumaCanvas.getContext("2d", { willReadFrequently: true });
  }
  return lumaCtx;
}

function ensureStage1Context(width: number, height: number) {
  if (!stage1Canvas || stage1Canvas.width !== width || stage1Canvas.height !== height) {
    stage1Canvas = new OffscreenCanvas(width, height);
    stage1Ctx = stage1Canvas.getContext("2d", { willReadFrequently: true });
  }
  return { canvas: stage1Canvas, ctx: stage1Ctx };
}

function ensureCropContext() {
  if (!cropCanvas) {
    cropCanvas = new OffscreenCanvas(RTMPOSE_WIDTH, RTMPOSE_HEIGHT);
    cropCtx = cropCanvas.getContext("2d", { willReadFrequently: true });
  }
  return cropCtx;
}

async function createLandmarker(origin: string, modelBytes: Uint8Array, delegate: "GPU" | "CPU") {
  const baseFiles = await FilesetResolver.forVisionTasks(`${origin}/mediapipe/wasm`, isModuleWorker());
  const files = {
    ...baseFiles,
    wasmLoaderPath: `${baseFiles.wasmLoaderPath}?attempt=${++loaderAttempt}`,
  };
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: modelBytes.slice(), delegate },
    runningMode: "VIDEO",
    numPoses: 1,
    outputSegmentationMasks: false,
    minPoseDetectionConfidence: poseTrackingConfig.minPoseDetectionConfidence,
    minPosePresenceConfidence: poseTrackingConfig.minPosePresenceConfidence,
    minTrackingConfidence: poseTrackingConfig.minTrackingConfidence,
    canvas: new OffscreenCanvas(1, 1),
  });
}

function smokeTestGpu(landmarker: PoseLandmarker) {
  const probe = new OffscreenCanvas(16, 16);
  const ctx = probe.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 16, 16);
  }
  const bitmap = probe.transferToImageBitmap();
  try {
    const result = landmarker.detectForVideo(bitmap, 1);
    result.close();
  } finally {
    bitmap.close();
  }
}

async function initCpuFallback(origin: string, modelBytes: Uint8Array) {
  lastTimestamp = 0;
  activeDelegate = "CPU";
  return createLandmarker(origin, modelBytes, "CPU");
}

/** Lazy-loads RTMPose-S ONNX in the background; never blocks initial MediaPipe readiness. */
async function initRtmposeBackground(origin: string) {
  if (rtmLoading || rtmSession || closed) return;
  rtmLoading = true;
  try {
    const modelResp = await fetch(`${origin}${rtmposeModelPath}`);
    if (!modelResp.ok || closed) return;
    const modelBytes = new Uint8Array(await modelResp.arrayBuffer());
    if (closed) return;

    const ort = await import("onnxruntime-web");
    if (closed) return;
    ort.env.wasm.wasmPaths = `${origin}${ortWasmPath}`;
    ort.env.wasm.numThreads = 1;
    ortApi = ort;

    const providers: ("webgpu" | "wasm")[] =
      typeof navigator !== "undefined" && "gpu" in navigator ? ["webgpu", "wasm"] : ["wasm"];

    for (const provider of providers) {
      if (closed) return;
      try {
        const session = await ort.InferenceSession.create(modelBytes, {
          executionProviders: [provider],
        });
        if (closed) {
          await session.release?.();
          return;
        }
        rtmSession = session;
        rtmProvider = provider;
        rtmInputName = session.inputNames[0] || "input";
        rtmOutX = session.outputNames[0] || "simcc_x";
        rtmOutY = session.outputNames[1] || "simcc_y";
        return;
      } catch {
        /* Try next provider. */
      }
    }
  } catch (err) {
    console.warn("[MoRe pose] RTMPose refiner unavailable; continuing with MediaPipe only.", err instanceof Error ? err.message : "");
  } finally {
    rtmLoading = false;
  }
}

/** Runs Stage-2 tight stabilized person-crop + One-Euro smoothed RTMPose-S consistently every frame. */
async function refineWithRtmpose(
  source: ImageBitmap,
  mpPoints: PosePoint[],
  brightLighting: boolean,
  atMs: number,
): Promise<PosePoint[]> {
  if (!rtmSession || !ortApi || !mpPoints.length || closed) return mpPoints;
  if (atMs - lastFusedAt > poseTrackingConfig.maxFrameGapMs) {
    resetTemporalRefiner();
  }
  const rawCrop = computePersonCrop(mpPoints, source.width, source.height, 1.45, lastRtmKpts);
  if (!rawCrop) {
    resetTemporalRefiner();
    return mpPoints;
  }
  const crop = smoothPersonCrop(lastCrop, rawCrop);
  lastCrop = crop;

  const ctx = ensureCropContext();
  if (!ctx) return mpPoints;

  const sx = crop.cx - crop.scaleW * 0.5;
  const sy = crop.cy - crop.scaleH * 0.5;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, RTMPOSE_WIDTH, RTMPOSE_HEIGHT);
  ctx.drawImage(source, sx, sy, crop.scaleW, crop.scaleH, 0, 0, RTMPOSE_WIDTH, RTMPOSE_HEIGHT);

  const imgData = ctx.getImageData(0, 0, RTMPOSE_WIDTH, RTMPOSE_HEIGHT);
  // Per-crop local contrast stretch removes bright background washout from leg edges.
  normalizeCropRgba(imgData.data);
  const tensorData = rgbaToRtmposeTensor(imgData.data);
  const inputTensor = new ortApi.Tensor("float32", tensorData, [1, 3, RTMPOSE_HEIGHT, RTMPOSE_WIDTH]);

  try {
    const outputs = await rtmSession.run({ [rtmInputName]: inputTensor });
    const simccX = outputs[rtmOutX]?.data as Float32Array | undefined;
    const simccY = outputs[rtmOutY]?.data as Float32Array | undefined;
    if (!simccX || !simccY) return mpPoints;
    const rawDecoded = decodeSimcc(simccX, simccY, crop, source.width, source.height);
    const smoothed = rtmFilter.update(rawDecoded, atMs);
    lastRtmKpts = smoothed;
    const fused = fuseMediaPipeWithRtmpose(mpPoints, smoothed, brightLighting, lastFusedPoints);
    lastFusedPoints = fused;
    lastFusedAt = atMs;
    return fused;
  } catch {
    return mpPoints;
  } finally {
    inputTensor.dispose?.();
  }
}

/**
 * Prepares a fast 384px-max bitmap for Stage-1 MediaPipe (which internally resizes to 256x256)
 * and applies highlight-compression tone mapping when bright light or glare is detected.
 * Stage-2 RTMPose still crops from the crisp full-resolution source bitmap.
 */
function prepareStage1Frame(bitmap: ImageBitmap): { input: ImageBitmap; owned: boolean; quality: LightingQuality } {
  const ctx = ensureLumaContext();
  if (!ctx) return { input: bitmap, owned: false, quality: "normal" };
  ctx.drawImage(bitmap, 0, 0, 64, 48);
  const sample = ctx.getImageData(0, 0, 64, 48).data;
  const metrics = analyzeLuminance(sample);

  const needsDownscale = bitmap.width > 384;
  if (metrics.quality === "normal" && !needsDownscale) {
    return { input: bitmap, owned: false, quality: "normal" };
  }

  const scale = needsDownscale ? 384 / bitmap.width : 1;
  const nw = Math.max(1, Math.round(bitmap.width * scale));
  const nh = Math.max(1, Math.round(bitmap.height * scale));
  const { canvas, ctx: sCtx } = ensureStage1Context(nw, nh);
  if (!sCtx) return { input: bitmap, owned: false, quality: metrics.quality };
  sCtx.drawImage(bitmap, 0, 0, nw, nh);
  if (metrics.quality !== "normal") {
    const frameData = sCtx.getImageData(0, 0, nw, nh);
    const lut = buildBrightLightLut(metrics.meanLuma, metrics.clippedRatio);
    applyLutInPlace(frameData.data, lut);
    sCtx.putImageData(frameData, 0, 0);
  }
  return { input: canvas.transferToImageBitmap(), owned: true, quality: metrics.quality };
}

self.onmessage = async (event: MessageEvent) => {
  const message = event.data;
  if (message.type === "close") {
    closed = true;
    resetTemporalRefiner();
    task?.close();
    task = null;
    try { await rtmSession?.release?.(); } catch {}
    rtmSession = null;
    rtmProvider = "off";
    cachedModelBytes = null;
    self.postMessage({ type: "closed" });
    return;
  }
  if (message.type === "init") {
    try {
      resetTemporalRefiner();
      cachedOrigin = String(message.origin || "");
      const modelUrl = `${cachedOrigin}${poseModelPath(message.model)}`;
      const response = await fetch(modelUrl);
      if (!response.ok) throw new Error(`Model fetch failed (${response.status})`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (closed) return;
      cachedModelBytes = bytes;

      let created: PoseLandmarker | null = null;
      if (canUseWorkerWebGL2()) {
        let gpuTask: PoseLandmarker | null = null;
        try {
          gpuTask = await createLandmarker(cachedOrigin, bytes, "GPU");
          if (closed) { gpuTask.close(); return; }
          smokeTestGpu(gpuTask);
          created = gpuTask;
          activeDelegate = "GPU";
          lastTimestamp = 1;
        } catch (gpuError) {
          try { gpuTask?.close(); } catch {}
          console.warn("[MoRe pose] GPU delegate unavailable in worker; falling back to CPU.", gpuError instanceof Error ? gpuError.message : "");
          created = null;
        }
      }

      if (!created) {
        created = await initCpuFallback(cachedOrigin, bytes);
      }
      if (closed) { created.close(); return; }
      task = created;
      self.postMessage({ type: "ready", delegate: activeDelegate });
      void initRtmposeBackground(cachedOrigin);
    } catch (initError) {
      console.warn("[MoRe pose] Initialization failed.", initError instanceof Error ? initError.message : "");
      self.postMessage({ type: "error" });
    }
    return;
  }
  if (message.type === "frame") {
    const bitmap: ImageBitmap = message.bitmap;
    let stage1Bitmap: ImageBitmap | null = null;
    try {
      if (!task || closed) return;
      const rawTs = Number.isFinite(message.timestamp) ? Math.floor(message.timestamp) : lastTimestamp + 1;
      let ts = Math.max(lastTimestamp + 1, rawTs);
      const inferenceStarted = performance.now();

      const prepared = prepareStage1Frame(bitmap);
      if (prepared.owned) stage1Bitmap = prepared.input;

      let result;
      try {
        result = task.detectForVideo(prepared.input, ts);
        lastTimestamp = ts;
      } catch (frameError) {
        if (activeDelegate !== "GPU" || closed || !cachedModelBytes) throw frameError;
        console.warn("[MoRe pose] GPU frame inference failed; switching to CPU delegate.", frameError instanceof Error ? frameError.message : "");
        try { task.close(); } catch {}
        task = null;
        const cpuTask = await initCpuFallback(cachedOrigin, cachedModelBytes);
        if (closed) { cpuTask.close(); return; }
        task = cpuTask;
        ts = Math.max(1, rawTs);
        result = task.detectForVideo(prepared.input, ts);
        lastTimestamp = ts;
      }

      const rawPoints: PosePoint[] = result.landmarks[0] || [];
      const worldPoints: PosePoint[] = result.worldLandmarks[0] || [];
      result.close();

      const refinedPoints = rawPoints.length
        ? await refineWithRtmpose(bitmap, rawPoints, prepared.quality !== "normal", Number(message.at) || Date.now())
        : (resetTemporalRefiner(), rawPoints);

      if (closed) return;
      self.postMessage({
        type: "pose",
        delegate: activeDelegate,
        refiner: rtmProvider,
        lighting: prepared.quality,
        inferenceMs: performance.now() - inferenceStarted,
        points: refinedPoints,
        world: worldPoints,
        timestamp: message.timestamp,
        at: message.at,
        width: bitmap.width,
        height: bitmap.height,
      });
    } catch (err) {
      console.warn("[MoRe pose] Frame processing failed.", err instanceof Error ? err.message : "");
      self.postMessage({ type: "error" });
    } finally {
      stage1Bitmap?.close();
      bitmap.close();
    }
  }
};
