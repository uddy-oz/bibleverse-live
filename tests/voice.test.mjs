import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { spokenReference, formatReference, parseReference } from "../src/lib/reference.ts";
import { getPassage } from "../src/lib/scripture.ts";
import { books } from "../src/lib/books.ts";
import { speechSession } from "../src/lib/speech.ts";

const data = JSON.parse(readFileSync(new URL("../public/kjv-1769.json", import.meta.url)));
const match = text => {
  const ref = spokenReference(text);
  return ref && getPassage(data, ref).reference;
};
test("browser transcripts from a real rehearsal and similar sounding books", () => {
  for (const [input, expected] of [
    ["relations five is five", "Revelation 5:5"],
    ["Revolution 5 verse 5", "Revelation 5:5"],
    ["Revelations five five", "Revelation 5:5"],
    ["Please read from Revolutions chapter five versus five today", "Revelation 5:5"],
    ["let's turn to revelations 5.5", "Revelation 5:5"],
    ["what's happened to John 3:16", "John 3:16"],
    ["and now let's open to Genesis chapter 1 verse 1 and", "Genesis 1:1"],
    ["first John chapter 5 verse 5", "1 John 5:5"],
    ["go to palms twenty three verse one", "Psalm 23:1"],
    ["Romans 8:28, actually Revelation 5:5", "Revelation 5:5"],
    ["Please open to second Corintheans 5 verse 7", "2 Corinthians 5:7"],
    ["Acts two verse four through six", "Acts 2:4-6"],
    ["Psalm one hundred and nineteen verse one hundred seventy-six", "Psalm 119:176"],
  ]) assert.equal(match(input), expected, input);
  assert.equal(parseReference("relations five is five"), null);
  assert.throws(() => match("relations five is 999"), /not a valid passage/);
});

test("avoid guessing on ordinary speech and incomplete sound-alikes", () => {
  for (const input of ["I am five years old", "we have five minutes", "relations five",
    "it's five is five", "our relations are improving", "let's focus on something",
    "we begin in chapter five verse five", "the time is 5:05", "clear display",
    "what a revelation", "turn to Revelation chapter five verse"]) {
    assert.equal(spokenReference(input), null, input);
  }
});

test("join recent final fragments, prefer exact alternatives and expire stale context", () => {
  const results = [];
  const accept = speechSession(text => {
    const ref = spokenReference(text);
    if (ref) results.push(formatReference(ref));
  });
  accept(["turn to relations"], 0);
  accept(["chapter five"], 800);
  accept(["verse five"], 1600);
  assert.equal(results.at(-1), "Revelation 5:5");
  accept(["relations five is five"], 1700);
  assert.equal(results.filter(x => x === "Revelation 5:5").length, 1);
  accept(["unrelated noise", "Romans 8:28"], 1900);
  assert.equal(results.at(-1), "Romans 8:28");
  accept(["John"], 2100);
  accept(["three sixteen"], 7200);
  assert.equal(results.at(-1), "Romans 8:28");
  accept(["Revelations 5:5"], 8000);
  assert.equal(results.at(-1), "Revelation 5:5");
});

test("canonical names retain their identity for all books", () => {
  for (const book of books) {
    assert.equal(match("please read " + book + " chapter one verse one today"), book + " 1:1");
  }
});
