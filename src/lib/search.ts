import { formatReference, parseReference } from "./reference.ts";
import { findQuotes, getPassage, loadCorpus, type Match, type Passage } from "./scripture.ts";
import { topics } from "./topics.ts";

export type SearchOutcome =
  | { type: "passage"; passage: Passage; corrected: boolean }
  | { type: "matches"; matches: Match[]; method: "quote" | "model" | "keywords" }
  | { type: "empty"; modelUnavailable: boolean };

const topicPrefix = /^(?:(?:show|find)(?: me)?\s+|(?:bible\s+)?(?:scriptures?|passages?|verses?)\s+(?:about|for|on)\s+)+/i;
const stop = new Set("a an the of to for in on at i me my is are be it a god gods bible scripture jesus and or that when how can need you your us what".split(" "));
function keywords(text: string) {
  return (text.toLowerCase().match(/[a-z]+/g) ?? [])
    .filter((word) => word.length > 2 && !stop.has(word))
    .map((word) => word.replace(/s$/, ""));
}

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, (scores: number[] | null) => void>();

function resetModel() {
  worker?.terminate();
  worker = undefined;
  for (const finish of pending.values()) finish(null);
}

function rankWithModel(query: string, signal: AbortSignal) {
  return new Promise<number[] | null>((resolve) => {
    if (signal.aborted) return resolve(null);
    try {
      if (!worker) {
        worker = new Worker(new URL("./topicModel.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = ({ data }: MessageEvent<{ id: number; scores: number[] | null }>) => {
          pending.get(data.id)?.(data.scores);
          if (!data.scores) resetModel();
        };
        worker.onerror = resetModel;
      }
      const id = ++nextId;
      const timer = setTimeout(resetModel, 25000);
      const abort = () => finish(null);
      function finish(scores: number[] | null) {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        pending.delete(id);
        resolve(scores);
      }
      pending.set(id, finish);
      signal.addEventListener("abort", abort, { once: true });
      worker.postMessage({ id, query });
    } catch {
      resetModel();
      resolve(null);
    }
  });
}

export async function searchScripture(query: string, signal: AbortSignal, fromVoice = false): Promise<SearchOutcome> {
  // Speech references have already passed through the detector. Only explicit
  // topic requests should reach this fallback from the microphone.
  const reference = fromVoice ? null : parseReference(query);
  const data = await loadCorpus();
  signal.throwIfAborted();
  if (reference) return { type: "passage", passage: getPassage(data, reference), corrected: !!reference.corrected };

  const quote = findQuotes(data, query);
  if (quote.length) return { type: "matches", matches: quote, method: "quote" };
  if (/(?:\b\d{1,3}\s*:|\bchapter\s+\d|^.{1,22}\s+\d{1,3}$)/i.test(query)) {
    return { type: "empty", modelUnavailable: false };
  }

  const topic = query.replace(topicPrefix, "").trim();
  const words = keywords(topic);
  if (!words.length) return { type: "empty", modelUnavailable: false };
  const scores = await rankWithModel(topic, signal);
  signal.throwIfAborted();

  const ranked = topics.map(([description], index) => {
    const anchor = keywords(description);
    const overlap = new Set(words.filter((word) => anchor.includes(word))).size;
    return { index, overlap, similarity: scores?.[index] ?? 0, score: (scores?.[index] ?? 0) + Math.min(0.24, overlap * 0.12) };
  }).filter(({ overlap, similarity }) => overlap > 0 || similarity >= 0.44)
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best) return { type: "empty", modelUnavailable: !scores };
  const matches = topics[best.index].slice(1).map((ref) => {
    const address = parseReference(ref)!;
    const passage = getPassage(data, address);
    return { address, reference: formatReference(address), text: passage.slides[0].text };
  });
  return { type: "matches", matches, method: scores ? "model" : "keywords" };
}
