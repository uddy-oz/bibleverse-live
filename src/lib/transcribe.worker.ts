import { env, pipeline } from "@huggingface/transformers";

env.allowLocalModels = false;
env.backends.onnx.wasm!.numThreads = 1;
async function initialize() {
  const transcribe = await pipeline("automatic-speech-recognition", "onnx-community/whisper-tiny.en", {
    revision: "794207fec2761281fe63a23a94b7e9f53a4efbc1", dtype: "q8", device: "wasm",
  });
  self.onmessage = async ({ data }: MessageEvent<Float32Array>) => {
    try {
      const output = await transcribe(data);
      self.postMessage({ text: (Array.isArray(output) ? output[0] : output).text.trim() });
    } catch { self.postMessage({ error: "On-device transcription failed. Try Browser speech." }); }
  };
  self.postMessage({ ready: true });
}
void initialize().catch(() => self.postMessage({ error: "Could not load on-device speech. Check your connection or try Browser speech." }));
