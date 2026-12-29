import assert from "node:assert/strict";
import test from "node:test";
import {
  extractPlaylistId,
  parsePlaylistImport,
} from "../src/playlistImport.js";

test("extracts playlist ids from urls and bare ids, rejects other urls", () => {
  assert.equal(
    extractPlaylistId("https://www.youtube.com/playlist?list=PL1234567890abcdef"),
    "PL1234567890abcdef",
  );
  assert.equal(
    extractPlaylistId("https://music.youtube.com/watch?v=xxxxxxxxxxx&list=RD1234567890"),
    "RD1234567890",
  );
  assert.equal(extractPlaylistId("PL1234567890abcdef"), "PL1234567890abcdef");
  assert.equal(extractPlaylistId("https://evil.example.com/playlist?list=PL1234567890"), null);
  assert.equal(extractPlaylistId("https://www.youtube.com/watch?v=1-xGerv5FOk"), null);
  assert.equal(extractPlaylistId(""), null);
  assert.equal(extractPlaylistId(undefined), null);
});

test("normalizes flat playlist entries and skips unavailable videos", () => {
  const { title, tracks } = parsePlaylistImport({
    title: "Afrobeat Mix 2026",
    entries: [
      {
        id: "1-xGerv5FOk",
        title: "Alan Walker - Alone",
        channel: "Alan Walker",
        duration: 164,
        thumbnails: [{ url: "https://i.ytimg.com/vi/1-xGerv5FOk/hqdefault.jpg" }],
      },
      { id: "deleted0000", title: "Deleted video" },
      { id: "bad", title: "No valid id" },
      {
        id: "bbbbbbbbbbb",
        title: "Second Song",
        uploader: "Artist Two",
        duration: "not-a-number",
      },
    ],
  });
  assert.equal(title, "Afrobeat Mix 2026");
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].channelTitle, "Alan Walker");
  assert.equal(tracks[0].duration, 164);
  assert.match(tracks[0].thumbnail, /ytimg\.com/);
  assert.equal(tracks[1].duration, null);
  assert.equal(tracks[1].channelTitle, "Artist Two");
});

test("handles missing or malformed playlist data", () => {
  assert.deepEqual(parsePlaylistImport(null), { title: null, tracks: [] });
  assert.deepEqual(parsePlaylistImport({ entries: "nope" }), { title: null, tracks: [] });
});
