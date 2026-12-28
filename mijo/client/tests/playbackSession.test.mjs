import assert from "node:assert/strict";
import test from "node:test";
import {
  clearPlaybackSession,
  isResumable,
  loadPlaybackSession,
  savePlaybackSession,
} from "../src/utils/playbackSession.ts";
import { normalizeTrack } from "../src/lib/tracks.ts";

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

const song = normalizeTrack({ id: "aaaaaaaaaaa", title: "Faded", channelTitle: "Alan Walker", duration: 200 });

test("saves and reloads a session, clamping position and volume", () => {
  const storage = fakeStorage();
  savePlaybackSession(storage, { track: song, position: -5, volume: 2, savedAt: 123 });
  const loaded = loadPlaybackSession(storage);
  assert.equal(loaded.track.id, "aaaaaaaaaaa");
  assert.equal(loaded.position, 0);
  assert.equal(loaded.volume, 1);
  assert.equal(loaded.savedAt, 123);
});

test("returns null for missing or corrupt sessions", () => {
  const storage = fakeStorage();
  assert.equal(loadPlaybackSession(storage), null);
  storage.setItem("alhan-dj:resume:v1", "{not json");
  assert.equal(loadPlaybackSession(storage), null);
  storage.setItem("alhan-dj:resume:v1", JSON.stringify({ track: { title: "No id" } }));
  assert.equal(loadPlaybackSession(storage), null);
});

test("isResumable only for mid-track positions", () => {
  assert.equal(isResumable(null), false);
  assert.equal(isResumable({ track: song, position: 5, volume: 1, savedAt: 0 }), false);
  assert.equal(isResumable({ track: song, position: 60, volume: 1, savedAt: 0 }), true);
  assert.equal(isResumable({ track: song, position: 195, volume: 1, savedAt: 0 }), false);
  clearPlaybackSession(fakeStorage());
});
