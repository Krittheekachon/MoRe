import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { poseTrackingConfig } from "./tracking-config";
import { poseModelPath } from "./model-config";

let task: PoseLandmarker | null = null;
let closed = false;
let activeDelegate: "GPU" | "CPU" = "CPU";
let cachedOrigin = "";
let cachedModelBytes: Uint8Array | null = null;
let lastTimestamp = 0;
let loaderAttempt = 0;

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

async function createLandmarker(origin: string, modelBytes: Uint8Array, delegate: "GPU" | "CPU") {
  const baseFiles = await FilesetResolver.forVisionTasks(`${origin}/mediapipe/wasm`, isModuleWorker());
  // Cache-bust wasmLoaderPath per attempt so ES module import() re-executes and sets
  // globalThis.ModuleFactory freshly if GPU fails and falls back to CPU.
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

self.onmessage = async (event: MessageEvent) => {
  const message = event.data;
  if (message.type === "close") {
    closed = true;
    task?.close();
    task = null;
    cachedModelBytes = null;
    self.postMessage({ type: "closed" });
    return;
  }
  if (message.type === "init") {
    try {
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
          // Verify real ImageBitmap upload/inference on GPU before reporting ready;
          // some mobile WebGL2 worker contexts succeed at init but fail on first frame.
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
    } catch (initError) {
      console.warn("[MoRe pose] Initialization failed.", initError instanceof Error ? initError.message : "");
      self.postMessage({ type: "error" });
    }
    return;
  }
  if (message.type === "frame") {
    const bitmap: ImageBitmap = message.bitmap;
    try {
      if (!task || closed) return;
      const rawTs = Number.isFinite(message.timestamp) ? Math.floor(message.timestamp) : lastTimestamp + 1;
      let ts = Math.max(lastTimestamp + 1, rawTs);
      let inferenceStarted = performance.now();
      let result;
      try {
        result = task.detectForVideo(bitmap, ts);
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
        inferenceStarted = performance.now();
        result = task.detectForVideo(bitmap, ts);
        lastTimestamp = ts;
      }
      self.postMessage({
        type: "pose",
        delegate: activeDelegate,
        inferenceMs: performance.now() - inferenceStarted,
        points: result.landmarks[0] || [],
        world: result.worldLandmarks[0] || [],
        timestamp: message.timestamp,
        at: message.at,
        width: bitmap.width,
        height: bitmap.height,
      });
      result.close();
    } catch (err) {
      console.warn("[MoRe pose] Frame processing failed.", err instanceof Error ? err.message : "");
      self.postMessage({ type: "error" });
    } finally {
      bitmap.close();
    }
  }
};
