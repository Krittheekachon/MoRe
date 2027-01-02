export type PoseModel = "full" | "heavy";
export const defaultPoseModel: PoseModel = "full";
export function poseModelPath(model: PoseModel) {
  return `/mediapipe/pose_landmarker_${model === "heavy" ? "heavy" : "full"}.task`;
}
export const rtmposeModelPath = "/mediapipe/rtmpose/rtmpose-s.onnx";
export const ortWasmPath = "/mediapipe/ort/";
