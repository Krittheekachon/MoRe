import { mkdir, copyFile, readdir, writeFile, rename, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "public/mediapipe");

const CHECKSUMS = {
  full: "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1",
  heavy: "64437af838a65d18e5ba7a0d39b465540069bc8aae308de3e318aad31fcbc7b",
};

const RTMPOSE_URL = "https://huggingface.co/pzoltowski/rtmpose-s-onnx/resolve/main/rtmpose-s_working.onnx";
const RTMPOSE_SHA256 = "d869413ccfbc0ed027337c773f124d6362436239a83fd0a6e2d43b7a8377792e";

const onlyRtmpose = process.argv.includes("--rtmpose") && !process.argv.includes("--full") && !process.argv.includes("--heavy");
const onlyHeavy = process.argv.includes("--heavy") && !process.argv.includes("--full");
const onlyFull = process.argv.includes("--full") && !process.argv.includes("--heavy");
const models = onlyRtmpose ? [] : onlyHeavy ? ["heavy"] : onlyFull ? ["full"] : ["full", "heavy"];
const includeRtmpose = onlyRtmpose || (!onlyHeavy && !onlyFull);

if (models.length) {
  await mkdir(path.join(output, "wasm"), { recursive: true });
  for (const name of await readdir(path.join(root, "node_modules/@mediapipe/tasks-vision/wasm"))) {
    if (/\.(js|wasm)$/.test(name)) {
      await copyFile(path.join(root, "node_modules/@mediapipe/tasks-vision/wasm", name), path.join(output, "wasm", name));
    }
  }
}

for (const model of models) {
  const modelUrl = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${model}/float16/1/pose_landmarker_${model}.task`;
  const response = await fetch(modelUrl);
  if (!response.ok) throw new Error(`Model download failed (${model}: ${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length < 1000000 || data.length > 60000000) throw new Error(`Unexpected model size (${model})`);
  const hash = createHash("sha256").update(data).digest("hex");
  if (hash !== CHECKSUMS[model]) throw new Error(`${model} model v1 checksum does not match the verified artifact`);
  const temporary = path.join(output, `pose_landmarker_${model}.task.tmp`);
  try {
    await writeFile(temporary, data);
    await rename(temporary, path.join(output, `pose_landmarker_${model}.task`));
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`Local MediaPipe assets ready; ${model} model v1 SHA256 ${hash}`);
}

if (includeRtmpose) {
  const ortOut = path.join(output, "ort");
  const rtmOut = path.join(output, "rtmpose");
  await mkdir(ortOut, { recursive: true });
  await mkdir(rtmOut, { recursive: true });
  const ortDist = path.join(root, "node_modules/onnxruntime-web/dist");
  for (const name of await readdir(ortDist)) {
    if (/^ort-wasm-simd-threaded(\.jsep)?\.(wasm|mjs)$/.test(name)) {
      await copyFile(path.join(ortDist, name), path.join(ortOut, name));
    }
  }
  const response = await fetch(RTMPOSE_URL);
  if (!response.ok) throw new Error(`RTMPose download failed (${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length < 5000000 || data.length > 80000000) throw new Error("Unexpected RTMPose model size");
  const hash = createHash("sha256").update(data).digest("hex");
  if (hash !== RTMPOSE_SHA256) throw new Error(`RTMPose checksum mismatch (${hash})`);
  const temporary = path.join(rtmOut, "rtmpose-s.onnx.tmp");
  try {
    await writeFile(temporary, data);
    await rename(temporary, path.join(rtmOut, "rtmpose-s.onnx"));
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`Local RTMPose-S ONNX + ORT WASM assets ready; SHA256 ${hash}`);
}
