import assert from "node:assert/strict";
import test from "node:test";
import {
  findCachedTrackTitle,
  sanitizeDownloadFilename,
} from "../src/downloadHelpers.js";

test("finds a cached track title from the search-cache shape", () => {
  // Regression test: searchCache stores { createdAt, value: { tracks } }.
  // Reading entry.value.find crashed every MP3 download after a search.
  const searchCache = new Map([
    [
      "alan walker alone",
      {
        createdAt: 1,
        value: {
          tracks: [
            { id: "abc123XYZ-_", title: "Alan Walker - Alone" },
            { id: "other000000", title: "Something Else" },
          ],
        },
      },
    ],
  ]);

  assert.equal(
    findCachedTrackTitle(searchCache, "abc123XYZ-_"),
    "Alan Walker - Alone",
  );
  assert.equal(findCachedTrackTitle(searchCache, "missing0000"), null);
});

test("skips malformed cache entries instead of throwing", () => {
  const searchCache = new Map([
    ["bad1", null],
    ["bad2", { value: {} }],
    ["bad3", { value: { tracks: "not-an-array" } }],
    ["good", { value: { tracks: [{ id: "abc123XYZ-_", title: "Found" }] } }],
  ]);

  assert.equal(findCachedTrackTitle(searchCache, "abc123XYZ-_"), "Found");
  assert.equal(findCachedTrackTitle(new Map(), "abc123XYZ-_"), null);
});

test("sanitizes download filenames", () => {
  assert.equal(
    sanitizeDownloadFilename("Alan Walker - Alone (Official Video)", "abc123XYZ-_"),
    "Alan-Walker-Alone-Official-Video.mp3",
  );
  assert.equal(
    sanitizeDownloadFilename("!!!", "abc123XYZ-_"),
    "mijo-abc123XYZ-_.mp3",
  );
  assert.equal(
    sanitizeDownloadFilename(undefined, "abc123XYZ-_"),
    "mijo-abc123XYZ-_.mp3",
  );
});
