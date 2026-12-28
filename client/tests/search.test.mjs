import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSearchSuggestions,
  filterSearchTracks,
  matchesSearchQuery,
  parseTrackDisplay,
  rankSearchResults,
  searchLocalLibrary,
} from "../src/lib/search.ts";
import { normalizeTrack } from "../src/lib/tracks.ts";

const track = (id, title, channelTitle = "Alan Walker", duration = 200) =>
  normalizeTrack({ id, title, channelTitle, duration });

test("parseTrackDisplay splits Artist - Title and strips qualifiers", () => {
  const split = parseTrackDisplay(
    track("aaaaaaaaaaa", "Alan Walker - Faded (Official Music Video)", "YouTube"),
  );
  assert.equal(split.artist, "Alan Walker");
  assert.equal(split.title, "Faded");

  const channel = parseTrackDisplay(
    track("bbbbbbbbbbb", "Faded (Official Audio)", "Alan Walker - Topic"),
  );
  assert.equal(channel.artist, "Alan Walker");
  assert.equal(channel.title, "Faded");
});

test("matchesSearchQuery requires every token, ignoring case and accents", () => {
  const song = track("aaaaaaaaaaa", "Alan Walker - Faded", "Alan Walker");
  assert.equal(matchesSearchQuery(song, "alan faded"), true);
  assert.equal(matchesSearchQuery(song, "ALAN Faded"), true);
  assert.equal(matchesSearchQuery(song, "alan wrong"), false);
  assert.equal(matchesSearchQuery(song, ""), true);

  const accented = track("ccccccccccc", "Beyoncé - Halo", "Beyoncé");
  assert.equal(matchesSearchQuery(accented, "beyonce halo"), true);
});

test("searchLocalLibrary returns liked and playlist hits instantly, deduped", () => {
  const liked = track("liked000001", "Alan Walker - Faded");
  const inPlaylist = track("liked000001", "Alan Walker - Faded");
  const other = track("other000001", "Dua Lipa - Levitating", "Dua Lipa");
  const result = searchLocalLibrary("faded", {
    liked: [liked, other],
    playlists: [{ id: "p1", name: "Gym", tracks: [inPlaylist, other] }],
    recentlyPlayed: [other],
  });
  assert.deepEqual(result.tracks.map((t) => t.id), ["liked000001"]);
  assert.deepEqual(result.playlistIds, ["p1"]);

  assert.deepEqual(
    searchLocalLibrary(" ", { liked: [liked], playlists: [], recentlyPlayed: [] }).tracks,
    [],
  );
});

test("rankSearchResults boosts exact and official matches, sinks shorts and reactions", () => {
  const query = "alan walker faded";
  const exact = track("exact000001", "Alan Walker - Faded (Official Music Video)", "Alan Walker - Topic");
  const reaction = track("react000001", "Alan Walker - Faded reaction and review", "Fan Channel");
  const shorts = track("short000001", "Alan Walker Faded #shorts", "Some Page", 25);
  const ranked = rankSearchResults([reaction, shorts, exact], query);
  assert.equal(ranked[0].id, "exact000001");
  assert.ok(ranked.indexOf(ranked.find((t) => t.id === "react000001")) > 0);
});

test("liked and recent ids boost ranking", () => {
  const a = track("aaaaaaaaaaa", "Sunrise", "Alan Walker");
  const b = track("bbbbbbbbbbb", "Sunrise", "Alan Walker");
  const ranked = rankSearchResults([a, b], "sunrise", { likedIds: new Set(["bbbbbbbbbbb"]) });
  assert.equal(ranked[0].id, "bbbbbbbbbbb");
});

test("filterSearchTracks library and official filters", () => {
  const mine = track("aaaaaaaaaaa", "Alan Walker - Faded", "Alan Walker - Topic");
  const web = track("bbbbbbbbbbb", "Alan Walker - Faded cover", "Random Person");
  const all = filterSearchTracks([mine, web], "all", { likedIds: new Set(["aaaaaaaaaaa"]) });
  assert.equal(all.length, 2);
  const library = filterSearchTracks([mine, web], "library", { likedIds: new Set(["aaaaaaaaaaa"]) });
  assert.deepEqual(library.map((t) => t.id), ["aaaaaaaaaaa"]);
  const official = filterSearchTracks([mine, web], "official", {});
  assert.deepEqual(official.map((t) => t.id), ["aaaaaaaaaaa"]);
});

test("buildSearchSuggestions surfaces matching recents and artists, deduped and capped", () => {
  const suggestions = buildSearchSuggestions("al", {
    recentSearches: ["alan walker faded", "alaina castillo", "alan walker faded"],
    tracks: [track("aaaaaaaaaaa", "Alan Walker - Faded"), track("bbbbbbbbbbb", "Alanis Morissette - Ironic", "Alanis Morissette")],
  });
  assert.ok(suggestions.includes("alan walker faded"));
  assert.ok(suggestions.some((s) => s.toLowerCase().includes("alanis")));
  assert.equal(new Set(suggestions.map((s) => s.toLowerCase())).size, suggestions.length);
  assert.deepEqual(buildSearchSuggestions("", { recentSearches: ["x"], tracks: [] }), []);
});
