import assert from "node:assert/strict";
import test from "node:test";
import { fetchServerTaste, pushTasteNow } from "../src/lib/tasteSync.ts";

test("fetchServerTaste returns null on 404 and profile on 200", async () => {
  const notFound = async () => ({ ok: false, status: 404, json: async () => ({}) });
  assert.equal(await fetchServerTaste("client-aaaa1111", notFound), null);

  const profile = { selectedGenres: ["afrobeats"], genreAffinities: {}, artistAffinities: {}, recentSearches: [] };
  const found = async (url) => {
    assert.match(String(url), /\/api\/taste\/client-aaaa1111$/);
    return { ok: true, status: 200, json: async () => ({ profile }) };
  };
  assert.deepEqual(await fetchServerTaste("client-aaaa1111", found), profile);
});

test("pushTasteNow posts the profile and reports failure honestly", async () => {
  let captured;
  const okFetch = async (url, init) => {
    captured = { url: String(url), init };
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const profile = { selectedGenres: ["drill"], genreAffinities: { drill: 4 }, artistAffinities: {}, recentSearches: [] };
  assert.equal(await pushTasteNow("client-bbbb2222", profile, okFetch), true);
  assert.equal(captured.init.method, "POST");
  assert.deepEqual(JSON.parse(captured.init.body).profile, profile);

  const failFetch = async () => ({
    ok: false,
    status: 500,
    json: async () => ({}),
  });
  assert.equal(await pushTasteNow("client-bbbb2222", profile, failFetch), false);
});
