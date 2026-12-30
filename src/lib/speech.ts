import { books } from "./books.ts";
import { formatReference, normalizeNumbers, parseReference, spokenReference, type ScriptureReference } from "./reference.ts";
import { getPassage, type Corpus } from "./scripture.ts";

export type Utterance = { transcript: string; confidence?: number };
type Detection = { type: "match"; address: ScriptureReference } |
  { type: "suggest"; references: string[] };

function followUp(text: string, context?: ScriptureReference) {
  if (!context || context.endChapter) return null;
  const { book, chapter, first } = context;
  const tail = text.replace(/^(?:now |please |sorry |i meant |let['’]?s |go |back |to |read |from |the )+/, "");
  if (/^(next|previous|last) verse$/.test(tail) && first) {
    return { book, chapter, first: first + (tail.startsWith("next") ? 1 : -1), corrected: false };
  }
  if (/^verses? \d/.test(tail)) return parseReference(books[book] + " " + chapter + " " + tail);
  if (/^chapter \d/.test(tail)) return parseReference(books[book] + " " + tail);
  return null;
}

function resolve(raw: string, prefix: string, context?: ScriptureReference) {
  const text = normalizeNumbers(raw.slice(-500));
  const parts = text.split(/\b(?:sorry(?: i meant)?|i meant|actually|correction) /);
  const last = parts.at(-1)!;
  const prior = parts.length > 1 ? spokenReference(parts.at(-2)!) ?? context : context;
  const direct = spokenReference(last);
  const continuation = /^(?:\d+|chapter|verses?|versus|is|through|to|until)\b/.test(last) &&
    !/^\d+ (?:minutes?|seconds?|years?|hours?|tickets?|times?|people|pages?)\b/.test(last);
  const ordinal = /^(?:first|second|third|[123])$/.test(prefix);
  const joined = prefix && (continuation || ordinal) ? prefix + " " + last : last;
  const address = direct ?? (joined !== last ? spokenReference(joined) : null) ?? followUp(last, prior);
  return { address, text: direct ? last : joined, correction: parts.length > 1 };
}

// One detector per listening session. Only a validated, confident result
// establishes a context. Never carry it across unrelated final utterances.
export function createDetector(data: Corpus) {
  let context: ScriptureReference | undefined;
  let fragment = "", lastKey = "", lastCommand = "";
  let at = -Infinity, sent = -Infinity;
  return (alternatives: Utterance[], now = Date.now()): Detection | null => {
    const command = normalizeNumbers(alternatives[0]?.transcript.slice(-500) ?? "");
    if (lastCommand && lastCommand === command && now - sent < 1500) return null;
    lastCommand = "";
    const prefix = now - at <= 4000 ? fragment : "";
    const recent = now - at <= 15000 ? context : undefined;
    at = now;
    const candidates = new Map<string, { address: ScriptureReference; score: number; votes: number }>();
    fragment = "";
    context = undefined;
    for (const [i, row] of alternatives.slice(0, 5).entries()) {
      const { address, text, correction } = resolve(row.transcript, prefix, recent);
      // Browser confidence can be absent or zero (unspecified). Scores are
      // ordering heuristics, not calibrated probabilities.
      const confidence = row.confidence || 0.8;
      if (confidence < 0.25) continue;
      if (!address) {
        if (!i) fragment = text.split(/\s+/).slice(-10).join(" ");
        continue;
      }
      try { getPassage(data, address); } catch { continue; }
      if (!i && !address.first && confidence >= 0.5) fragment = text.split(/\s+/).slice(-10).join(" ");
      const weak = !address.first && !/\b(?:chapter|read|turn|open|book)\b/.test(text);
      const score = confidence + (address.first ? 0.35 : 0.15) - (address.corrected ? 0.14 : 0)
        - i * 0.05 - (weak ? 0.4 : 0) + (address.last ? 0.1 : 0);
      const key = formatReference(address);
      const prior = candidates.get(key);
      if (prior) prior.votes++;
      if (!prior || prior.score < score) candidates.set(key, {
        address: { ...address, corrected: address.corrected || correction || i > 0 }, score, votes: prior?.votes ?? 1,
      });
    }
    for (const candidate of candidates.values()) {
      if (candidate.votes > 1 && candidate.score >= 0.7) candidate.score += 0.15;
    }
    const ranked = [...candidates].sort((a,b) => b[1].score - a[1].score);
    if (!ranked.length) return null;
    const [key, { address, score }] = ranked[0];
    if (score < 0.76 || (ranked[1] && score - ranked[1][1].score < 0.1)) {
      return { type: "suggest", references: ranked.slice(0, 3).map(([name]) => name) };
    }
    context = address;
    fragment = address.first ? "" : key;
    if (key === lastKey && now - sent < 1500) return null;
    lastKey = key;
    if (/\b(?:next|previous|last) verse$/.test(command)) lastCommand = command;
    sent = now;
    return { type: "match", address };
  };
}
