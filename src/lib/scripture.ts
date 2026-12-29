import { books } from "./books.ts";
import { formatReference, type ScriptureReference } from "./reference.ts";

export type Corpus = string[][][];
export type Slide = { reference: string; text: string; chapter: number; verse: number };
export type Passage = { reference: string; address: ScriptureReference; slides: Slide[] };
export type Match = { reference: string; text: string; address: ScriptureReference };
export class SearchError extends Error {}

let corpus: Promise<Corpus> | undefined;
export function loadCorpus() {
  corpus ??= fetch("/kjv-1769.json", { signal: AbortSignal.timeout(12000) }).then(async (response) => {
    if (!response.ok) throw new Error("Scripture download failed");
    const data: Corpus = await response.json();
    if (!Array.isArray(data) || data.length !== books.length) throw new Error("Invalid scripture data");
    return data;
  }).catch((error) => {
    corpus = undefined;
    throw error;
  });
  return corpus;
}

export function getPassage(data: Corpus, address: ScriptureReference): Passage {
  const { book, chapter, first, last, endChapter } = address;
  const chapters = data[book];
  const finalChapter = endChapter ?? chapter;
  const start = first ?? 1;
  const end = last ?? first ?? chapters?.[chapter - 1]?.length;
  if (!chapters?.[chapter - 1] || !chapters[finalChapter - 1] ||
    finalChapter < chapter || start < 1 || start > chapters[chapter - 1].length ||
    end < 1 || end > chapters[finalChapter - 1].length || (chapter === finalChapter && end < start) ||
    (last !== undefined && first === undefined)) {
    throw new SearchError(`${formatReference(address)} is not a valid passage.`);
  }
  const slides: Slide[] = [];
  for (let ch = chapter; ch <= finalChapter; ch++) {
    const from = ch === chapter ? start : 1;
    const to = ch === finalChapter ? end : chapters[ch - 1].length;
    for (let v = from; v <= to; v++) {
      slides.push({ reference: formatReference({ book, chapter: ch, first: v }), text: chapters[ch - 1][v - 1], chapter: ch, verse: v });
    }
  }
  return { address, reference: formatReference(address), slides };
}

export function adjacentVerse(data: Corpus, passage: Passage, position: number, direction: -1 | 1) {
  const { chapter, verse } = passage.slides[position];
  const { book } = passage.address;
  const next = verse + direction;
  if (next < 1 || next > data[book][chapter - 1].length) {
    throw new SearchError(`Already at the ${direction < 0 ? "first" : "last"} verse of this chapter.`);
  }
  return getPassage(data, { book, chapter, first: next });
}

function quoteWords(text: string) {
  return text.toLowerCase().replace(/['\u2019]/g, "").match(/[a-z0-9]+/g) ?? [];
}

let quoteIndex: { data: Corpus; rows: { match: Match; normalized: string }[] } | undefined;
export function findQuotes(data: Corpus, query: string): Match[] {
  const terms = quoteWords(query.replace(/^(?:(?:the )?(?:bible )?verse (?:that (?:says|reads)|about)|it says|the bible says)\s+/i, ""));
  if (terms.length < 2 || terms.join(" ").length < 6) return [];
  if (quoteIndex?.data !== data) {
    quoteIndex = {
      data,
      rows: data.flatMap((chapters, book) => chapters.flatMap((verses, ch) => verses.map((text, v) => {
        const address = { book, chapter: ch + 1, first: v + 1 };
        return { match: { address, reference: formatReference(address), text }, normalized: ` ${quoteWords(text).join(" ")} ` };
      }))),
    };
  }
  const phrase = ` ${terms.join(" ")} `;
  return quoteIndex.rows.filter(({ normalized }) => normalized.includes(phrase)).slice(0, 6).map(({ match }) => match);
}
