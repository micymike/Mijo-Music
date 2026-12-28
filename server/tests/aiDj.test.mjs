import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAzureRequest,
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

test("builds a v1-style Azure chat request with the deployment as model", () => {
  const { url, body } = buildAzureRequest({
    baseUrl: "https://sasapay-ai.services.ai.azure.com/openai/v1",
    deployment: "DeepSeek-V4-Flash",
    systemInstruction: "SYS",
    userPrompt: "USER",
  });

  assert.equal(
    url,
    "https://sasapay-ai.services.ai.azure.com/openai/v1/chat/completions",
  );
  assert.equal(body.model, "DeepSeek-V4-Flash");
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.deepEqual(
    body.messages.map((m) => m.role),
    ["system", "user"],
  );
  // No max-token param: DeepSeek and GPT-5-family deployments disagree on it.
  assert.equal("max_tokens" in body, false);
  assert.equal("max_completion_tokens" in body, false);
});

test("builds a classic deployment-style Azure request without a model field", () => {
  const { url, body } = buildAzureRequest({
    baseUrl: "https://example.openai.azure.com/",
    deployment: "gpt-4.1-mini",
    systemInstruction: "SYS",
    userPrompt: "USER",
  });

  assert.equal(
    url,
    "https://example.openai.azure.com/openai/deployments/gpt-4.1-mini/chat/completions?api-version=2024-10-21",
  );
  assert.equal("model" in body, false);
  assert.deepEqual(body.response_format, { type: "json_object" });
});
