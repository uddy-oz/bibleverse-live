export const books = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth",
  "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra",
  "Nehemiah", "Esther", "Job", "Psalm", "Proverbs", "Ecclesiastes", "Song of Solomon",
  "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos",
  "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah",
  "Malachi", "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians",
  "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians",
  "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James",
  "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation",
] as const;

const shortNames = [
  "gen ge gn", "ex exo", "lev", "num", "deut dt", "josh", "judg jdg", "ru",
  "1 sam", "2 sam", "1 kgs 1 ki", "2 kgs 2 ki", "1 chr 1 chron", "2 chr 2 chron", "ezr",
  "neh", "est", "jb", "ps psa psalms", "prov pr", "eccl ecc", "song sos",
  "isa", "jer", "lam", "ezek", "dan", "hos", "jl", "am", "obad", "jon",
  "mic", "nah", "hab", "zeph", "hag", "zech", "mal", "matt mt mat", "mk mrk",
  "lk luk", "jn joh", "ac", "rom ro", "1 cor 1 co", "2 cor 2 co", "gal",
  "eph", "phil php", "col", "1 thess 1 th", "2 thess 2 th", "1 tim 1 ti",
  "2 tim 2 ti", "tit", "phlm phm", "heb", "jas jm", "1 pet 1 pe",
  "2 pet 2 pe", "1 jn", "2 jn", "3 jn", "jud", "rev re",
];

export function normalizeBook(text: string) {
  return text.toLowerCase().trim()
    .replace(/^(first|1st|i)\b\s*/i, "1 ")
    .replace(/^(second|2nd|ii)\b\s*/i, "2 ")
    .replace(/^(third|3rd|iii)\b\s*/i, "3 ")
    .replace(/^([1-3])(?=[a-z])/, "$1 ")
    .replace(/\./g, "")
    .replace(/\s+/g, " ");
}

const bookAliases = new Map<string, number>();
books.forEach((book, index) => {
  bookAliases.set(book.toLowerCase(), index);
  for (const alias of shortNames[index].match(/(?:[1-3] )?[a-z]+/g) ?? []) {
    bookAliases.set(alias, index);
  }
});
for (const alias of ["song of songs", "song solomon", "canticles", "songs of solomon"]) {
  bookAliases.set(alias, books.indexOf("Song of Solomon"));
}

export function findBook(value: string) {
  return bookAliases.get(normalizeBook(value));
}

function editDistance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  let before = row;
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]
        ? before[j - 2] + 1 : Infinity;
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]), swap);
    }
    before = row;
    row = next;
  }
  return row[b.length];
}

export function correctBook(value: string) {
  const query = normalizeBook(value);
  if (query.length < 4) return undefined;
  const prefix = query.match(/^[1-3] /)?.[0] ?? "";
  const candidates = books.flatMap((book, index) => {
    const name = book.toLowerCase();
    if ((name.match(/^[1-3] /)?.[0] ?? "") !== prefix) return [];
    const distance = editDistance(name, query);
    return distance <= (query.length >= 8 ? 2 : 1) ? [{ index, distance }] : [];
  }).sort((a, b) => a.distance - b.distance);
  return candidates[0] && candidates[0].distance !== candidates[1]?.distance
    ? candidates[0].index : undefined;
}

export function bookSuggestions(input: string) {
  const match = input.trimStart().match(/^(.+?)(\s+\d.*)$/);
  const name = match?.[1] ?? input;
  const query = normalizeBook(name);
  if (!query || !/^[a-z0-9 ]+$/.test(query) || (match && findBook(name) !== undefined)) return [];
  const exact = findBook(name);
  return books.map((book, index) => {
    const display = book.toLowerCase();
    const base = display.replace(/^[1-3] /, "");
    const ordinal = display.replace(/^[1-3] /, (number) => ["", "first ", "second ", "third "][Number(number)]);
    const word = name.toLowerCase().trim();
    const score = display === query || exact === index ? 0
      : display.startsWith(query) || base.startsWith(query) ? 1
      : word.length >= 3 && ordinal.startsWith(word) ? 2 : Infinity;
    return { book, score };
  }).filter(({ score }) => Number.isFinite(score)).sort((a, b) => a.score - b.score)
    .slice(0, 8).map(({ book }) => ({ book, input: book + (match?.[2] ?? " ") }));
}
