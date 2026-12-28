import assert from "node:assert/strict";
import test from "node:test";
import {
  addTrackToPlaylist,
  createLibrary,
  createPlaylist,
  deletePlaylist,
  getPlaylist,
  isLiked,
  LIBRARY_STORAGE_KEY,
  loadLibrary,
  normalizeLibrary,
  removeTrackFromPlaylist,
  renamePlaylist,
  saveLibrary,
  toggleLikedTrack,
} from "../src/utils/library.ts";
import { normalizeTrack } from "../src/lib/tracks.ts";

const track = (id, title) =>
  normalizeTrack({ id, title, channelTitle: "Artist", duration: 180 });

test("toggles liked tracks with the newest first", () => {
  let library = createLibrary();
  library = toggleLikedTrack(library, track("a", "Song A"));
  library = toggleLikedTrack(library, track("b", "Song B"));

  assert.equal(isLiked(library, "a"), true);
  assert.deepEqual(library.liked.map((item) => item.id), ["b", "a"]);

  library = toggleLikedTrack(library, track("b", "Song B"));
  assert.equal(isLiked(library, "b"), false);
  assert.deepEqual(library.liked.map((item) => item.id), ["a"]);
});

test("drops malformed and duplicate entries when normalizing", () => {
  const library = normalizeLibrary({
    liked: [
      { id: "a", title: "Song A" },
      { id: "a", title: "Song A duplicate" },
      { id: "", title: "Missing id" },
      { id: "b", title: "   " },
      null,
      "nope",
    ],
  });

  assert.deepEqual(library.liked.map((item) => item.id), ["a"]);
  assert.deepEqual(normalizeLibrary(null), createLibrary());
  assert.deepEqual(normalizeLibrary("broken"), createLibrary());
});

test("creates, renames, and deletes playlists", () => {
  let library = createLibrary();
  const first = createPlaylist(library, "  Gym Energy  ");
  library = first.library;
  const second = createPlaylist(library, "Chill");
  library = second.library;

  assert.notEqual(first.id, second.id);
  assert.equal(getPlaylist(library, first.id)?.name, "Gym Energy");

  library = renamePlaylist(library, first.id, "  Workout  ");
  assert.equal(getPlaylist(library, first.id)?.name, "Workout");
  library = renamePlaylist(library, first.id, "   ");
  assert.equal(getPlaylist(library, first.id)?.name, "Workout");

  library = deletePlaylist(library, first.id);
  assert.equal(getPlaylist(library, first.id), null);
  assert.equal(library.playlists.length, 1);
});

test("adds tracks to playlists without duplicates and removes them", () => {
  let library = createLibrary();
  const { library: created, id } = createPlaylist(library, "Mix");
  library = created;

  library = addTrackToPlaylist(library, id, track("a", "Song A"));
  library = addTrackToPlaylist(library, id, track("a", "Song A"));
  library = addTrackToPlaylist(library, id, track("b", "Song B"));
  assert.deepEqual(
    getPlaylist(library, id)?.tracks.map((item) => item.id),
    ["a", "b"],
  );

  library = removeTrackFromPlaylist(library, id, "a");
  assert.deepEqual(
    getPlaylist(library, id)?.tracks.map((item) => item.id),
    ["b"],
  );
});

test("normalizes stored playlists and drops malformed entries", () => {
  const library = normalizeLibrary({
    liked: [{ id: "a", title: "Song A" }],
    playlists: [
      { id: "p1", name: "Good", createdAt: 1, tracks: [{ id: "a", title: "Song A" }] },
      { id: "p1", name: "Duplicate id", tracks: [] },
      { id: "", name: "Missing id", tracks: [] },
      null,
    ],
  });

  assert.deepEqual(library.liked.map((item) => item.id), ["a"]);
  assert.deepEqual(library.playlists.map((item) => item.id), ["p1"]);
  assert.equal(library.playlists[0]?.name, "Good");
});

test("round-trips liked tracks through storage", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  saveLibrary(storage, toggleLikedTrack(createLibrary(), track("a", "Song A")));

  assert.equal(values.has(LIBRARY_STORAGE_KEY), true);
  assert.deepEqual(
    loadLibrary(storage).liked.map((item) => item.id),
    ["a"],
  );

  values.set(LIBRARY_STORAGE_KEY, "{broken json");
  assert.deepEqual(loadLibrary(storage), createLibrary());
});
