import assert from "node:assert/strict";
import test from "node:test";
import {
  createPlaybackSettings,
  loadPlaybackSettings,
  normalizePlaybackSettings,
  PLAYBACK_SETTINGS_KEY,
  savePlaybackSettings,
} from "../src/utils/playbackSettings.ts";

test("falls back to Spotify-style defaults for missing or invalid values", () => {
  assert.deepEqual(createPlaybackSettings(), {
    normalize: "normal",
    smoothTransitions: true,
    shuffle: false,
    repeat: "off",
  });
  assert.deepEqual(normalizePlaybackSettings(null), createPlaybackSettings());
  assert.deepEqual(
    normalizePlaybackSettings({
      normalize: "extreme",
      smoothTransitions: "yes",
      shuffle: 1,
      repeat: "sometimes",
    }),
    createPlaybackSettings(),
  );
  assert.deepEqual(
    normalizePlaybackSettings({
      normalize: "loud",
      smoothTransitions: false,
      shuffle: true,
      repeat: "all",
    }),
    { normalize: "loud", smoothTransitions: false, shuffle: true, repeat: "all" },
  );
});

test("round-trips playback settings through storage", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  savePlaybackSettings(storage, {
    normalize: "quiet",
    smoothTransitions: false,
    shuffle: true,
    repeat: "one",
  });

  assert.equal(values.has(PLAYBACK_SETTINGS_KEY), true);
  assert.deepEqual(loadPlaybackSettings(storage), {
    normalize: "quiet",
    smoothTransitions: false,
    shuffle: true,
    repeat: "one",
  });

  values.set(PLAYBACK_SETTINGS_KEY, "{broken json");
  assert.deepEqual(loadPlaybackSettings(storage), createPlaybackSettings());
});
