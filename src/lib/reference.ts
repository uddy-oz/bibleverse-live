import { books, correctBook, findBook } from "./books.ts";

export type ScriptureReference = {
  book: number;
  chapter: number;
  first?: number;
  last?: number;
  endChapter?: number;
  corrected?: boolean;
};

const ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const numbers = Object.fromEntries([
  ...ones.map((word, n) => [word, n]),
  ...tens.map((word, n) => [word, (n + 2) * 10]),
]);
const wordNumber = new RegExp(`\\b(one hundred(?: and)?(?: (?:${tens.join("|")})(?: (?:${ones.slice(1, 10).join("|")}))?| (?:${ones.slice(1).join("|")}))?|(?:${tens.join("|")})(?: (?:${ones.slice(1, 10).join("|")}))?|(?:${ones.join("|")}))\\b`, "g");
const address = /^(.+?)\s+(?:chapter\s+)?(\d{1,3})(?:(?:\s*:\s*|\s+(?:from\s+)?(?:verses?\s+)?)(\d{1,3}))?(?:\s*(?:-|\bto\b|\bthrough\b|\buntil\b)\s*(?:verses?\s+)?(?:(\d{1,3})\s*:\s*)?(\d{1,3}))?$/;

export function parseReference(input: string): ScriptureReference | null {
  const clean = input.toLowerCase().trim()
    .replace(/\b([a-z]+)-([a-z]+)\b/g, "$1 $2")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s*[,;]\s*/g, " ")
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .replace(wordNumber, (words: string) => String(words.replace("one hundred", "hundred").split(" ")
      .reduce((sum, word) => sum + (word === "hundred" ? 100 : numbers[word] ?? 0), 0)));
  const match = clean.match(address);
  if (!match) return null;
  const [, bookText, chapter, first, endChapter, last] = match;
  const name = bookText.replace(/^(?:(?:please )?(?:open|turn|go)(?: (?:your |the )?bibles?)? to |(?:let'?s |please )?(?:read|look at) |(?:show|find)(?: me)? )/, "");
  const exact = findBook(name);
  const book = exact ?? correctBook(name);
  if (book === undefined) return null;
  return {
    book, chapter: Number(chapter),
    first: first === undefined ? undefined : Number(first),
    last: last === undefined ? undefined : Number(last),
    endChapter: endChapter === undefined ? undefined : Number(endChapter),
    corrected: exact === undefined,
  };
}

export function formatReference({ book, chapter, first, last, endChapter }: ScriptureReference) {
  const start = `${books[book]} ${chapter}${first === undefined ? "" : `:${first}`}`;
  return last === undefined || (last === first && endChapter === undefined)
    ? start : `${start}-${endChapter === undefined ? "" : `${endChapter}:`}${last}`;
}

export function spokenReference(text: string) {
  const whole = parseReference(text);
  if (whole) return whole;
  const words = text.trim().split(/\s+/);
  const continuing = new RegExp(`^(?:\\d|chapter\\b|verses?\\b|to\\b|through\\b|until\\b|${[...ones, ...tens].map((word) => word + "\\b").join("|")})`, "i");
  // Try known book names inside longer final transcripts, without accepting a truncated address.
  for (let start = 0; start < words.length; start++) {
    if (start > 0 && /^(?:[1-3]|first|second|third|one|two|three)$/i.test(words[start - 1])) continue;
    for (let end = Math.min(words.length, start + 14); end > start + 1; end--) {
      if (end < words.length && continuing.test(words[end])) continue;
      const candidate = parseReference(words.slice(start, end).join(" "));
      if (candidate && !candidate.corrected) return candidate;
    }
  }
  return null;
}
