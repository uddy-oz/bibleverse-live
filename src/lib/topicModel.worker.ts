import { env, pipeline } from "@huggingface/transformers";
import { topics } from "./topics.ts";

env.allowLocalModels = false;
env.backends.onnx.wasm!.numThreads = 1;
const revision = "4b544e74dfc3256b2b56849ea5d7064fee1ac846";
const loadModel = () => pipeline("feature-extraction", "Xenova/paraphrase-MiniLM-L3-v2", {
  revision, dtype: "q8", device: "wasm",
});
let model: ReturnType<typeof loadModel> | undefined;

async function prepare() {
  const embed = await (model ??= loadModel());
  const anchors = (await embed(topics.map(([description]) => description), {
    pooling: "mean", normalize: true,
  })).tolist() as number[][];
  return { embed, anchors };
}
let index: ReturnType<typeof prepare> | undefined;

self.onmessage = async ({ data }: MessageEvent<{ id: number; query: string }>) => {
  try {
    // Do not run ONNX inference concurrently on the same session.
    queue = queue.catch(() => {}).then(async () => {
      const { embed, anchors } = await (index ??= prepare());
      const [query] = (await embed(data.query, { pooling: "mean", normalize: true })).tolist() as number[][];
      const scores = anchors.map((vector) => vector.reduce((sum, value, i) => sum + value * query[i], 0));
      self.postMessage({ id: data.id, scores });
    });
    await queue;
  } catch {
    self.postMessage({ id: data.id, scores: null });
  }
};
let queue = Promise.resolve();
