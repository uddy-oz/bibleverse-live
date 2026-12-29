import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { books, bookSuggestions, findBook } from "../src/lib/books.ts";
import { parseReference, spokenReference, formatReference } from "../src/lib/reference.ts";
import { adjacentVerse, findQuotes, getPassage, SearchError } from "../src/lib/scripture.ts";
import { topics } from "../src/lib/topics.ts";

const corpus = JSON.parse(readFileSync(new URL("../public/kjv-1769.json", import.meta.url)));

test("the pinned KJV corpus is complete and every topic has valid scripture", () => {
  assert.equal(corpus.length, books.length);
  assert.equal(corpus.flat(2).length, 31102);
  for (const [, ...references] of topics) {
    for (const reference of references) assert.ok(getPassage(corpus, parseReference(reference)).slides.length > 0);
  }
});

test("exact, abbreviated, misspelled, spoken, and ranged references normalize correctly", () => {
  for (const [input, expected] of [
    ["John 3:16", "John 3:16"], ["Jn 3:16", "John 3:16"], ["Rom 8:28", "Romans 8:28"],
    ["Psalm 23", "Psalm 23"], ["Psalms 23:1-6", "Psalm 23:1-6"], ["1 Cor 13:4", "1 Corinthians 13:4"],
    ["First Corinthians chapter thirteen verse four", "1 Corinthians 13:4"],
    ["Open your Bible to John chapter three verse sixteen", "John 3:16"],
    ["Psalm one hundred and nineteen verse one hundred seventy-six", "Psalm 119:176"],
    ["Revalation 21:4", "Revelation 21:4"], ["CanticLes 2:17", "Song of Solomon 2:17"],
    ["John 3:35-4:2", "John 3:35-4:2"],
  ]) assert.equal(formatReference(parseReference(input)), expected, input);
  assert.equal(formatReference(spokenReference("Our reading is First Corinthians chapter thirteen verse four today.")), "1 Corinthians 13:4");
  assert.equal(spokenReference("Do not clear the display during this sermon."), null);
  assert.equal(spokenReference("The next verse is such a comfort to us."), null);
});

test("book autocomplete ranks numbered books by name and preserves a reference suffix", () => {
  assert.equal(books[findBook("1st Cor")], "1 Corinthians");
  assert.deepEqual(bookSuggestions("s").map(({ book }) => book), ["1 Samuel", "2 Samuel", "Song of Solomon"]);
  assert.equal(bookSuggestions("2").length, 8);
  assert.deepEqual(bookSuggestions("cor 13:4").map(({ input }) => input), ["1 Corinthians 13:4", "2 Corinthians 13:4"]);
  assert.deepEqual(bookSuggestions("Jn 3:16"), []);
});

test("chapters and ranges keep one verse per slide; adjacent navigation stays in chapter", () => {
  const chapter = getPassage(corpus, parseReference("Psalm 119"));
  assert.equal(chapter.slides.length, 176);
  assert.equal(chapter.slides.at(-1).reference, "Psalm 119:176");
  const range = getPassage(corpus, parseReference("John 12:1-7"));
  assert.equal(range.slides.length, 7);
  assert.equal(adjacentVerse(corpus, range, 6, 1).reference, "John 12:8");
  assert.throws(() => adjacentVerse(corpus, range, 0, -1), /first verse/);
  assert.throws(() => adjacentVerse(corpus, chapter, 175, 1), /last verse/);
  assert.throws(() => getPassage(corpus, parseReference("John 3:999")), SearchError);
  assert.throws(() => getPassage(corpus, parseReference("John 3:18-16")), SearchError);
  assert.deepEqual(getPassage(corpus, parseReference("John 3:36-4:2")).slides.map(({ reference }) => reference),
    ["John 3:36", "John 4:1", "John 4:2"]);
});

test("partial quotations return only text from the checked-in corpus", () => {
  const [match] = findQuotes(corpus, "The Lord is my shepherd");
  assert.equal(match.reference, "Psalm 23:1");
  assert.equal(match.text, getPassage(corpus, match.address).slides[0].text);
  assert.equal(findQuotes(corpus, "verse that says faith is the substance of things hoped for")[0].reference, "Hebrews 11:1");
  assert.deepEqual(findQuotes(corpus, "obviously not an actual verse"), []);
});
