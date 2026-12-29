import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { books } from "../src/lib/books.ts";

const revision = "59b18c5af5845728c275d5b7178ad0d024172b1f";
const source = `https://raw.githubusercontent.com/scrollmapper/bible_databases/${revision}/formats/json/KJV.json`;
const response = process.argv[2] ? null : await fetch(source);
if (response && !response.ok) throw new Error(`KJV download failed: ${response.status}`);
const data = response ? await response.json() : JSON.parse(await readFile(process.argv[2], "utf8"));
const corpus = data.books.map(({ name, chapters }, index) => {
  const normalized = name.replace(/^III /, "3 ").replace(/^II /, "2 ").replace(/^I /, "1 ")
    .replace(/^Psalms$/, "Psalm").replace(/^Revelation of John$/, "Revelation");
  assert.equal(normalized, books[index]);
  return chapters.map(({ chapter, verses }, chapterIndex) => {
    assert.equal(chapter, chapterIndex + 1);
    return verses.map(({ verse, text }, verseIndex) => {
      assert.equal(verse, verseIndex + 1);
      assert.ok(typeof text === "string" && text.trim().length);
      return text.replace(/\s+/g, " ").trim();
    });
  });
});
assert.equal(corpus.length, 66);
assert.equal(corpus.flat().flat().length, 31102);
await writeFile(new URL("../public/kjv-1769.json", import.meta.url), JSON.stringify(corpus) + "\n");
