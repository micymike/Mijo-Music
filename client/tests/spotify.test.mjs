import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSpotifyAuthorizeUrl,
  fetchSpotifyImport,
  spotifyTrackToImportedPlay,
} from "../src/lib/spotify.ts";

test("builds a PKCE authorize URL with the minimal import scopes", () => {
  const url = new URL(
    buildSpotifyAuthorizeUrl({
      clientId: "cid123",
      redirectUri: "https://mijo.semestra.co.ke/spotify/callback",
      state: "state-xyz",
      codeChallenge: "challenge-abc",
    }),
  );
  assert.equal(`${url.origin}${url.pathname}`, "https://accounts.spotify.com/authorize");
  assert.equal(url.searchParams.get("client_id"), "cid123");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "https://mijo.semestra.co.ke/spotify/callback",
  );
  assert.equal(url.searchParams.get("code_challenge"), "challenge-abc");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("state"), "state-xyz");
  const scope = url.searchParams.get("scope") || "";
  assert.match(scope, /user-library-read/);
  assert.match(scope, /user-top-read/);
  assert.match(scope, /user-read-recently-played/);
});

test("maps liked/top track items and nested recent items to imported plays", () => {
  const liked = spotifyTrackToImportedPlay({
    name: "Essence",
    artists: [{ name: "Wizkid" }, { name: "Tems" }],
  });
  assert.deepEqual(liked, {
    source: "spotify",
    title: "Essence",
    artist: "Wizkid",
    playedAt: undefined,
  });

  const recent = spotifyTrackToImportedPlay({
    played_at: "2026-12-28T10:00:00Z",
    track: { name: "Alone", artists: [{ name: "Alan Walker" }] },
  });
  assert.equal(recent.title, "Alone");
  assert.equal(recent.artist, "Alan Walker");
  assert.equal(recent.playedAt, "2026-12-28T10:00:00Z");

  assert.equal(spotifyTrackToImportedPlay({ name: "  " }), null);
  assert.equal(spotifyTrackToImportedPlay("nope"), null);
});

test("fetchSpotifyImport paginates liked songs and merges top + recent", async () => {
  const pages = {
    liked1: {
      items: [{ name: "One", artists: [{ name: "A" }] }],
      next: "https://api.spotify.com/v1/me/tracks?limit=50&offset=50",
    },
    liked2: { items: [{ name: "Two", artists: [{ name: "B" }] }], next: null },
    top: { items: [{ name: "Three", artists: [{ name: "C" }] }], next: null },
    recent: {
      items: [
        {
          played_at: "2026-12-28T09:00:00Z",
          track: { name: "Four", artists: [{ name: "D" }] },
        },
      ],
      next: null,
    },
  };
  const fakeFetch = async (url) => {
    const u = String(url);
    const body = u.includes("/me/tracks?")
      ? u.includes("offset=50")
        ? pages.liked2
        : pages.liked1
      : u.includes("/me/top/tracks")
        ? pages.top
        : pages.recent;
    return { ok: true, status: 200, json: async () => body };
  };

  const plays = await fetchSpotifyImport("test-token", fakeFetch);
  assert.deepEqual(
    plays.map((p) => p.title),
    ["One", "Two", "Three", "Four"],
  );
  assert.equal(plays[3].playedAt, "2026-12-28T09:00:00Z");
});
