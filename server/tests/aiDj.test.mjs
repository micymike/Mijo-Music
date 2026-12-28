import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPrompt,
  detectOptimizerPreset,
  extractPlayQuery,
} from "../src/aiDj.js";

test("extracts a song request after MiJo's wake word and polite phrasing", () => {
  assert.equal(
    extractPlayQuery("MiJo can you kindly play for me Faded by Alan Walker"),
    "Faded by Alan Walker",
  );
});

test("extracts a song request with an alternate greeting", () => {
  assert.equal(
    extractPlayQuery("Hey MiJo, please play me Faded by Alan Walker."),
    "Faded by Alan Walker",
  );
  assert.equal(
    extractPlayQuery("Miho, play Faded by Alan Walker."),
    "Faded by Alan Walker",
  );
});

test("keeps a plain song and artist request intact", () => {
  assert.equal(
    extractPlayQuery("Faded by Alan Walker"),
    "Faded by Alan Walker",
  );
});

test("removes trailing thanks without damaging an Alan Walker artist name", () => {
  assert.equal(
    extractPlayQuery("Play faded by Alan Walker thank"),
    "faded by Alan Walker",
  );
  assert.equal(
    extractPlayQuery("Alan Walker - Faded"),
    "Alan Walker - Faded",
  );
});

test("strips optimizer phrasing from song queries", () => {
  assert.equal(
    extractPlayQuery("Play Alone by Alan Walker with deep bass"),
    "Alone by Alan Walker",
  );
  assert.equal(
    extractPlayQuery("Play Flowers by Miley Cyrus with boosted vocals"),
    "Flowers by Miley Cyrus",
  );
  assert.equal(
    extractPlayQuery("MiJo, play Faded with the club optimizer on"),
    "Faded",
  );
});

test("keeps song titles that mention treble or clarity intact", () => {
  assert.equal(extractPlayQuery("Play Levels and Clarity"), "Levels and Clarity");
  assert.equal(extractPlayQuery("Play Treble Charger"), "Treble Charger");
});

test("detects optimizer presets from effect requests", () => {
  assert.equal(
    detectOptimizerPreset("Play Alone with deep bass"),
    "club",
  );
  assert.equal(
    detectOptimizerPreset("Boost the vocals on this track"),
    "vocal",
  );
  assert.equal(
    detectOptimizerPreset("Play something bright and euphoric"),
    "bright",
  );
  assert.equal(
    detectOptimizerPreset("Play something warm for the evening"),
    "warm",
  );
  assert.equal(detectOptimizerPreset("Play Faded by Alan Walker"), "flat");
});

test("includes selected genres, affinities, and recent searches in AI DJ prompts", () => {
  const prompt = buildPrompt({
    message: "Play something for tonight",
    orderedTracks: [],
    includeBridges: true,
    workflow: "vibe",
    selectedGenres: ["drill", "afrobeats", "amapiano"],
    genreAffinities: { drill: 6, afrobeats: 3 },
    recentSearches: ["UK drill mix", "Davido Afrobeats"],
    topArtists: ["Central Cee", "Davido"],
  });

  assert.match(prompt, /User taste genres: drill, afrobeats, amapiano/);
  assert.match(prompt, /drill=6/);
  assert.match(prompt, /Recent searches: UK drill mix \| Davido Afrobeats/);
  assert.match(prompt, /Top artists by repeat plays: Central Cee, Davido/);
  assert.match(prompt, /respect the explicit song, artist, vibe, or exact setlist request/);
});
