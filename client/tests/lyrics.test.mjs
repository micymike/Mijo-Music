import assert from "node:assert/strict";
import test from "node:test";
import {
  activeLyricIndex,
  chooseLyrics,
  parseLrc,
} from "../src/lib/lyrics.ts";

test("parseLrc parses timestamps, sorts lines, and skips metadata", () => {
  const lrc = [
    "[ti:Faded]",
    "[ar:Alan Walker]",
    "[00:12.50]Where are you now?",
    "[00:05.00]You were the shadow",
    "not a lyric line",
    "[00:20.25][00:30.00]Repeated line",
  ].join("\n");
  const lines = parseLrc(lrc);
  assert.deepEqual(lines.map((l) => l.time), [5, 12.5, 20.25, 30]);
  assert.equal(lines[0].text, "You were the shadow");
  assert.equal(lines[3].text, "Repeated line");
  assert.deepEqual(parseLrc(""), []);
  assert.deepEqual(parseLrc(null), []);
});

test("activeLyricIndex handles before-first, between, and past-end positions", () => {
  const lines = parseLrc("[00:05.00]a\n[00:12.50]b\n[00:20.00]c");
  assert.equal(activeLyricIndex(lines, 0), -1);
  assert.equal(activeLyricIndex(lines, 5), 0);
  assert.equal(activeLyricIndex(lines, 12.49), 0);
  assert.equal(activeLyricIndex(lines, 12.5), 1);
  assert.equal(activeLyricIndex(lines, 999), 2);
  assert.equal(activeLyricIndex([], 30), -1);
});

test("chooseLyrics prefers synced lyrics with a duration match", () => {
  const plainOnly = { syncedLyrics: "", plainLyrics: "pla\nin", duration: 199 };
  const syncedMatch = { syncedLyrics: "[00:01.00]hi", plainLyrics: "hi", duration: 200 };
  const syncedWrongLength = { syncedLyrics: "[00:01.00]hi", plainLyrics: "hi", duration: 320 };
  const chosen = chooseLyrics([plainOnly, syncedWrongLength, syncedMatch], 199);
  assert.equal(chosen, syncedMatch);
});

test("chooseLyrics falls back to plain lyrics and rejects empty entries", () => {
  const plain = { syncedLyrics: "  ", plainLyrics: "just words", duration: null };
  const empty = { syncedLyrics: "", plainLyrics: "", duration: 199 };
  assert.equal(chooseLyrics([empty, plain], 199), plain);
  assert.equal(chooseLyrics([empty], 199), null);
  assert.equal(chooseLyrics([], 199), null);
});
