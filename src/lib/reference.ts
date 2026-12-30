import { books, correctBook, findBook, normalizeBook } from "./books.ts";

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

export function normalizeNumbers(input: string) {
  return input.toLowerCase().trim()
    .replace(/\b([a-z]+)-([a-z]+)\b/g, "$1 $2")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s*[,;]\s*/g, " ")
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .replace(wordNumber, (words: string) => String(words.replace("one hundred", "hundred").split(" ")
      .reduce((sum, word) => sum + (word === "hundred" ? 100 : numbers[word] ?? 0), 0)));
}

export function parseReference(input: string): ScriptureReference | null {
  const match = normalizeNumbers(input).match(address);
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

// Accept sound-alikes with a verse number or an explicit chapter cue.
// Keep this vocabulary out of typed searches and ordinary quotations.
const soundsLike = new Map([
  ["relations", "Revelation"], ["revolutions", "Revelation"], ["revolution", "Revelation"],
  ["revelations", "Revelation"], ["revelation's", "Revelation"],
  ["salm", "Psalm"], ["salms", "Psalm"], ["palm", "Psalm"], ["palms", "Psalm"],
  ["sam", "Psalm"], ["jean", "John"], ["johns", "John"],
  ["axe", "Acts"], ["ax", "Acts"], ["romance", "Romans"], ["he brews", "Hebrews"],
  ["filippians", "Philippians"], ["collossians", "Colossians"],
]);

// Only accept a unique consonant pattern on longer names. Preserve ordinals
// and the first letter so a weak resemblance cannot cross book families.
function soundKey(name: string) {
  return normalizeBook(name).replace(/ph/g, "f").replace(/ck/g, "k")
    .replace(/([a-z])\1+/g, "$1").replace(/([a-z])[aeiouy]+/g, "$1").replace(/s$/, "");
}
function phoneticBook(name: string) {
  const key = soundKey(name);
  if (key.replace(/[^a-z]/g, "").length < 4) return;
  const matches = books.filter(book => soundKey(book) === key &&
    Math.abs(book.length - normalizeBook(name).length) <= 2);
  if (matches.length === 1) return books.indexOf(matches[0]);
}

export function spokenReference(text: string): ScriptureReference | null {
  const normalized = normalizeNumbers(text.slice(-500));
  const clean = normalized.replace(/(\d)\s*(?:s|v|vs\.?)\s*(?=\d)/g, "$1 verse ")
    .replace(/(\d+)\s+(\d+)\s+2\s+(\d+)\b/g, "$1:$2-$3")
    .replace(/(\d)\s+(?:is|versus|verce|verse is|(?:beginning|starting) (?:at|from|with) verse|and verse)\s+(?=\d)/g, "$1 verse ")
    .replace(/(\d)\s*[.]\s*(?=\d)/g, "$1:")
    .replace(/[.!?]+(?=\s|$)/g, "").replace(/\s*:\s*/g, ":");
  const words = clean.split(/\s+/);
  // Look only at names immediately before an address. Prefer the last complete
  // reference if a speaker corrects themselves within the same utterance.
  for (let i = words.length - 1; i > 0; i--) {
    if (!/^\d/.test(words[i])) continue;
    const offset = words[i - 1] === "chapter" ? i - 1 : i;
    for (let start = Math.max(0, offset - 4); start < offset; start++) {
      const name = words.slice(start, offset).join(" ");
      if (start && /^(?:[1-3]|first|second|third|[123](?:st|nd|rd))$/.test(words[start - 1])) continue;
      const exact = findBook(name);
      if (/^(?:am|re|ex)$/.test(name) && (start || !words[i].includes(":")) && offset === i) continue;
      // "Some" is too common to treat as Psalm without a scripture cue.
      const alias = name === "some" && /\b(?:turn|open|read|book)\b/.test(words.slice(0,start).join(" "))
        ? "Psalm" : soundsLike.get(name);
      let book = exact ?? (alias ? findBook(alias) : undefined);
      if (book === undefined && /^(?:[1-3] )?[a-z]{5,}$/.test(normalizeBook(name))) {
        book = correctBook(name) ?? phoneticBook(name);
      }
      if (book === undefined) continue;
      for (let end = Math.min(words.length, i + 8); end > i; end--) {
        if (/^(?:\d|chapter\b|verses?\b|through\b|until\b|to\b|-)/.test(words[end] ?? "")) continue;
        const digits = words.slice(i, end).join(" ");
        // A spaced dash between two numbers can be ASR punctuation.
        // Never reinterpret a verse range after a colon or "verse".
        const fixed = digits.replace(/^(\d+) - (\d+)$/, "$1:$2");
        const parsed = parseReference(books[book] + " " + fixed);
        if (!parsed || parsed.book !== book) continue;
        if (parsed.first === undefined && offset === i) {
          if (exact === undefined || end !== words.length) continue;
          if (start && !/\b(?:read|open|turn|look|go|book|bibles?)\b/.test(words.slice(0, start).join(" "))) continue;
        }
        return { ...parsed, corrected: exact === undefined || clean !== normalized || fixed !== digits };
      }
    }
  }
  return null;
}
