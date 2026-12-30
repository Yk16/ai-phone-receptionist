import { copyFileSync, mkdirSync } from "node:fs";

const dest = "public/voice-assets";
mkdirSync(dest, { recursive: true });
for (const [pkg, files] of Object.entries({
  "@ricky0123/vad-web": ["bundle.min.js", "bundle.min.js.LICENSE.txt", "vad.worklet.bundle.min.js", "silero_vad_v5.onnx"],
  "onnxruntime-web": ["ort.wasm.min.js", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"],
})) {
  for (const file of files) copyFileSync(`node_modules/${pkg}/dist/${file}`, `${dest}/${file}`);
}
