import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { TasteStore, sanitizeTasteProfile } from "../src/store.js";

test("sanitizes taste profiles (clamps scores, caps lists, rejects non-objects)", () => {
  assert.equal(sanitizeTasteProfile(null), null);
  assert.equal(sanitizeTasteProfile("nope"), null);
  assert.equal(sanitizeTasteProfile([1, 2]), null);

  const clean = sanitizeTasteProfile({
    selectedGenres: ["afrobeats", 42, "amapiano"],
    genreAffinities: { afrobeats: 250, amapiano: -5, drill: "loud" },
    artistAffinities: {
      wizkid: { name: "Wizkid", score: 999 },
      nobody: { name: "", score: 10 },
    },
    recentSearches: ["  afrobeats mix  ", 42],
  });
  assert.deepEqual(clean.selectedGenres, ["afrobeats", "amapiano"]);
  assert.equal(clean.genreAffinities.afrobeats, 100);
  assert.equal(clean.genreAffinities.amapiano, 0);
  assert.equal(clean.genreAffinities.drill, 0);
  assert.deepEqual(clean.artistAffinities.wizkid, { name: "Wizkid", score: 100 });
  assert.equal(clean.artistAffinities.nobody, undefined);
  assert.deepEqual(clean.recentSearches, ["afrobeats mix"]);
});

test("store upserts and reads profiles per client id", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mijo-store-"));
  const store = new TasteStore(path.join(dir, "mijo.db"));
  try {
    assert.equal(store.get("client-aaaa1111"), null);
    const saved = store.upsert("client-aaaa1111", {
      selectedGenres: ["afrobeats"],
      genreAffinities: { afrobeats: 12 },
      artistAffinities: { wizkid: { name: "Wizkid", score: 8 } },
      recentSearches: ["wizkid mix"],
    });
    assert.equal(saved.genreAffinities.afrobeats, 12);
    assert.deepEqual(store.get("client-aaaa1111"), saved);

    store.upsert("client-aaaa1111", { selectedGenres: ["amapiano"] });
    assert.deepEqual(store.get("client-aaaa1111").selectedGenres, ["amapiano"]);

    if (store.persistent) {
      const reopened = new TasteStore(path.join(dir, "mijo.db"));
      try {
        assert.deepEqual(reopened.get("client-aaaa1111").selectedGenres, ["amapiano"]);
      } finally {
        reopened.close();
      }
    }
  } finally {
    store.close();
  }
});
