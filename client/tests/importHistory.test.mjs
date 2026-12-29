import assert from "node:assert/strict";
import test from "node:test";
import {
  importedPlayToTrack,
  parseImportHistory,
  parseSongListText,
  parseSpotifyHistory,
  parseYouTubeHistory,
} from "../src/lib/importHistory.ts";

test("parses YouTube watch history with video ids from urls", () => {
  const parsed = parseYouTubeHistory([
    {
      header: "Watch History",
      title: "Alan Walker - Alone (Official Music Video)",
      subtitles: [{ name: "Alan Walker", url: "https://www.youtube.com/channel/UC" }],
      time: "2026-12-01T10:00:00.000Z",
      url: "https://www.youtube.com/watch?v=1-xGerv5FOk",
    },
    {
      title: "Some Afrobeats Mix 2026",
      subtitles: [{ name: "DJ Neptune" }],
      time: "2026-12-02T10:00:00.000Z",
    },
    { title: "Watched a video you deleted", subtitles: [{ name: "Unknown" }] },
  ]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].source, "youtube");
  assert.equal(parsed[0].artist, "Alan Walker");
  assert.equal(parsed[0].videoId, "1-xGerv5FOk");
  assert.equal(parsed[1].videoId, undefined);
});

test("parses Spotify extended streaming history and skips short plays", () => {
  const parsed = parseSpotifyHistory([
    {
      ts: "2026-11-30T20:00:00Z",
      ms_played: 180000,
      master_metadata_track_name: "Essence",
      master_metadata_album_artist_name: "Wizkid",
    },
    {
      ts: "2026-11-30T20:05:00Z",
      ms_played: 4000,
      master_metadata_track_name: "Skipped Song",
      master_metadata_album_artist_name: "Wizkid",
    },
    {
      ts: "2026-11-30T20:06:00Z",
      ms_played: 200000,
      master_metadata_track_name: null,
      master_metadata_album_artist_name: null,
    },
  ]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source, "spotify");
  assert.equal(parsed[0].title, "Essence");
  assert.equal(parsed[0].artist, "Wizkid");
  assert.equal(parsed[0].playedAt, "2026-11-30T20:00:00Z");
});

test("auto-detects the export format", () => {
  const spotify = parseImportHistory([
    { master_metadata_track_name: "S.", master_metadata_album_artist_name: "A" },
  ]);
  assert.equal(spotify[0].source, "spotify");
  const youtube = parseImportHistory([
    { title: "Song", subtitles: [{ name: "Artist" }] },
  ]);
  assert.equal(youtube[0].source, "youtube");
  assert.deepEqual(parseImportHistory("nope"), []);
  assert.deepEqual(parseImportHistory([]), []);
});

test("builds playable tracks from imported plays", () => {
  const withId = importedPlayToTrack({
    source: "youtube",
    title: "Alan Walker - Alone",
    artist: "Alan Walker",
    videoId: "1-xGerv5FOk",
  });
  assert.equal(withId.id, "1-xGerv5FOk");
  assert.match(withId.thumbnail, /i\.ytimg\.com\/vi\/1-xGerv5FOk/);

  const withoutId = importedPlayToTrack({
    source: "spotify",
    title: "Essence",
    artist: "Wizkid",
  });
  assert.match(withoutId.id, /^import-wizkid-essence$/);
  assert.equal(withoutId.channelTitle, "Wizkid");
});

test("parses a pasted song list (artist - title per line)", () => {
  const parsed = parseSongListText(
    [
      "Alan Walker - Alone",
      "# comment line",
      "",
      "Essence Wizkid",
      "Tems - Love Me JeJe",
    ].join("\n"),
  );
  assert.equal(parsed.length, 3);
  assert.deepEqual(
    parsed.map((p) => [p.title, p.artist]),
    [
      ["Alone", "Alan Walker"],
      ["Essence Wizkid", ""],
      ["Love Me JeJe", "Tems"],
    ],
  );
  assert.ok(parsed.every((p) => p.source === "youtube"));
});
