import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGoogleAuthorizeUrl,
  fetchYouTubeImport,
  likedPlaylistId,
  playlistItemToImportedPlay,
  subscriptionToImportedPlay,
} from "../src/lib/youtube.ts";

test("builds a Google PKCE authorize URL with the readonly scope", () => {
  const url = new URL(
    buildGoogleAuthorizeUrl({
      clientId: "gid.apps.googleusercontent.com",
      redirectUri: "https://mijo.semestra.co.ke/youtube/callback",
      state: "state-xyz",
      codeChallenge: "challenge-abc",
    }),
  );
  assert.equal(`${url.origin}${url.pathname}`, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "gid.apps.googleusercontent.com");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "https://mijo.semestra.co.ke/youtube/callback",
  );
  assert.equal(
    url.searchParams.get("scope"),
    "https://www.googleapis.com/auth/youtube.readonly",
  );
  assert.equal(url.searchParams.get("code_challenge"), "challenge-abc");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("access_type"), "online");
  assert.equal(url.searchParams.get("prompt"), "select_account");
});

test("derives the liked-videos playlist id from the channel id", () => {
  assert.equal(likedPlaylistId("UC1234567890abcdefgh"), "UU1234567890abcdefgh");
  assert.equal(likedPlaylistId("UU1234567890abcdefgh"), "UU1234567890abcdefgh");
});

test("maps playlist items and subscriptions to imported plays", () => {
  const liked = playlistItemToImportedPlay({
    snippet: {
      title: "Alan Walker - Alone (Official Music Video)",
      videoOwnerChannelTitle: "Alan Walker",
      resourceId: { videoId: "1-xGerv5FOk" },
    },
    contentDetails: { videoId: "1-xGerv5FOk" },
  });
  assert.equal(liked.videoId, "1-xGerv5FOk");
  assert.equal(liked.artist, "Alan Walker");
  assert.equal(liked.tasteOnly, undefined);

  assert.equal(
    playlistItemToImportedPlay({ snippet: { title: "Deleted video" } }),
    null,
  );

  const sub = subscriptionToImportedPlay({
    snippet: { channelId: "UCabc", title: "Wizkid" },
  });
  assert.equal(sub.artist, "Wizkid");
  assert.equal(sub.tasteOnly, true);
});

test("fetchYouTubeImport paginates liked videos and merges subscriptions", async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    const u = String(url);
    calls.push(u);
    let body;
    if (u.includes("/channels?")) {
      body = { items: [{ id: "UC1234567890abcdefgh" }] };
    } else if (u.includes("/playlistItems?")) {
      body = u.includes("pageToken=")
        ? {
            items: [
              {
                snippet: {
                  title: "Second Song",
                  videoOwnerChannelTitle: "Artist Two",
                  resourceId: { videoId: "bbbbbbbbbbb" },
                },
              },
            ],
            nextPageToken: undefined,
          }
        : {
            items: [
              {
                snippet: {
                  title: "First Song",
                  videoOwnerChannelTitle: "Artist One",
                  resourceId: { videoId: "aaaaaaaaaaa" },
                },
              },
            ],
            nextPageToken: "PAGE2",
          };
    } else if (u.includes("/subscriptions?")) {
      body = {
        items: [{ snippet: { channelId: "UCx", title: "Subscribed Channel" } }],
      };
    } else {
      body = { items: [] };
    }
    return { ok: true, status: 200, json: async () => body };
  };

  const plays = await fetchYouTubeImport("test-token", fakeFetch);
  assert.deepEqual(
    plays.map((p) => p.title),
    ["First Song", "Second Song", "Subscribed Channel"],
  );
  assert.equal(plays[2].tasteOnly, true);
  assert.ok(calls.some((u) => u.includes("playlistId=UU1234567890abcdefgh")));
});
