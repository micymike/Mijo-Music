import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGenreMix,
  pickDiverseTracks,
  rankFreshTracks,
  scoreRecommendation,
} from "../src/utils/mijoAlgorithm.ts";
import { createTasteProfile } from "../src/utils/tasteProfile.ts";
import { normalizeTrack } from "../src/lib/tracks.ts";

const track = (id, title, channelTitle = "Alan Walker") =>
  normalizeTrack({ id, title, channelTitle, duration: 180 });

test("scores affinity artists, liked artists, and seed genres above strangers", () => {
  const profile = createTasteProfile(["house-edm", "drill", "amapiano"]);
  profile.genreAffinities["house-edm"] = 6;
  profile.artistAffinities["alan walker"] = { name: "Alan Walker", score: 12 };
  const likedArtists = new Set(["dua lipa"]);

  const affinity = track("affinity01", "Faded", "Alan Walker");
  const liked = track("liked00001", "Levitating", "Dua Lipa");
  const stranger = track("stranger01", "Random Song", "Unknown Artist");
  const context = { profile, likedArtists };

  assert.ok(scoreRecommendation(affinity, context) > scoreRecommendation(stranger, context));
  assert.ok(scoreRecommendation(liked, context) > scoreRecommendation(stranger, context));

  const plain = scoreRecommendation(
    track("seed000001", "House Party", "Some DJ"),
    { profile },
  );
  const seeded = scoreRecommendation(
    track("seed000001", "House Party", "Some DJ"),
    { profile, seedGenres: ["house-edm"] },
  );
  assert.ok(seeded > plain);
  assert.equal(scoreRecommendation(stranger, { profile: null }), 0);
});

test("penalizes reaction-style titles without hiding them from radio pools", () => {
  const profile = createTasteProfile(["pop", "rock", "jazz"]);
  const clean = track("clean00001", "Hit Song", "Pop Star");
  const junk = track("junk000001", "Hit Song reaction and review", "Pop Star");

  assert.ok(
    scoreRecommendation(clean, { profile }) >
      scoreRecommendation(junk, { profile }) + 40,
  );
});

test("excludes played ids and duplicate candidates", () => {
  const profile = createTasteProfile(["pop", "rock", "jazz"]);
  const played = track("played00001", "Old Favorite", "Pop Star");
  const fresh = track("fresh000001", "New Single", "Pop Star");
  const ranked = rankFreshTracks(
    [played, fresh, fresh],
    { profile },
    { playedIds: new Set(["played00001"]), limit: 5 },
  );

  assert.deepEqual(ranked.map((item) => item.id), ["fresh000001"]);
  assert.deepEqual(rankFreshTracks([], { profile }), []);
  assert.deepEqual(rankFreshTracks([fresh], { profile }, { limit: 0 }), []);
});

test("caps repeat artists so mixes stay diverse", () => {
  const profile = createTasteProfile(["pop", "rock", "jazz"]);
  const pool = [
    track("a1", "Song One", "Same Artist"),
    track("a2", "Song Two", "Same Artist"),
    track("a3", "Song Three", "Same Artist"),
    track("b1", "Other Song", "Other Artist"),
  ];
  const ranked = rankFreshTracks(pool, { profile }, { limit: 4, maxPerArtist: 1 });

  assert.deepEqual(ranked.map((item) => item.id).sort(), ["a1", "b1"].sort());
  assert.equal(ranked.length, 2);
});

test("builds genre mixes led by matching tracks", () => {
  const profile = createTasteProfile(["amapiano", "drill", "afrobeats"]);
  const pool = [
    track("mix000001", "Amapiano Mix 2025", "Kabza De Small"),
    track("mix000002", "Log Drum Heater", "DJ Maphorisa"),
    track("mix000003", "UK Drill Anthem", "Central Cee"),
  ];
  const mix = buildGenreMix(pool, "amapiano", { profile }, 3);

  assert.equal(mix[0]?.id, "mix000001");
  assert.ok(mix.length <= 3);
});

test("picks keep title order when scores tie", () => {
  const ranked = pickDiverseTracks(
    [
      { track: track("t2", "Beta", "Artist B"), score: 5 },
      { track: track("t1", "Alpha", "Artist A"), score: 5 },
    ],
    2,
  );

  assert.deepEqual(ranked.map((item) => item.id), ["t2", "t1"]);
});
