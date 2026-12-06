import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { poseTrackingConfig } from "./tracking-config";
import { poseModelPath } from "./model-config";

let task: PoseLandmarker | null = null;
let closed = false;

async function createLandmarker(files: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, modelAssetPath: string, delegate: "GPU" | "CPU") {
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath, delegate },
    runningMode: "VIDEO",
    numPoses: 1,
    outputSegmentationMasks: false,
    minPoseDetectionConfidence: poseTrackingConfig.minPoseDetectionConfidence,
    minPosePresenceConfidence: poseTrackingConfig.minPosePresenceConfidence,
    minTrackingConfidence: poseTrackingConfig.minTrackingConfidence,
    canvas: new OffscreenCanvas(1, 1),
  });
}

self.onmessage = async (event: MessageEvent) => {
  const message = event.data;
  if (message.type === "close") { closed = true; task?.close(); task = null; self.postMessage({ type: "closed" }); return; }
  if (message.type === "init") {
    try {
      const files = await FilesetResolver.forVisionTasks(`${message.origin}/mediapipe/wasm`);
      const modelAssetPath = `${message.origin}${poseModelPath(message.model)}`;
      let activeDelegate: "GPU" | "CPU" = "GPU";
      let created: PoseLandmarker;
      try {
        created = await createLandmarker(files, modelAssetPath, "GPU");
      } catch {
        activeDelegate = "CPU";
        created = await createLandmarker(files, modelAssetPath, "CPU");
      }
      if (closed) { created.close(); return; }
      task = created;
      self.postMessage({ type: "ready", delegate: activeDelegate });
    } catch { self.postMessage({ type: "error" }); }
    return;
  }
  if (message.type === "frame") {
    const bitmap: ImageBitmap = message.bitmap;
    try {
      if (!task || closed) return;
      const inferenceStarted = performance.now();
      const result = task.detectForVideo(bitmap, message.timestamp);
      self.postMessage({ type: "pose", inferenceMs: performance.now() - inferenceStarted, points: result.landmarks[0] || [], world: result.worldLandmarks[0] || [], timestamp: message.timestamp, at: message.at, width: bitmap.width, height: bitmap.height });
      result.close();
    } catch { self.postMessage({ type: "error" }); }
    finally { bitmap.close(); }
  }
};
