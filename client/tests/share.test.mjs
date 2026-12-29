import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPlaylistShareUrl,
  buildTrackShareUrl,
  decodePlaylistShareHash,
} from "../src/lib/share.ts";

test("builds track share urls", () => {
  assert.equal(
    buildTrackShareUrl("1-xGerv5FOk", "https://mijo.semestra.co.ke"),
    "https://mijo.semestra.co.ke/?track=1-xGerv5FOk",
  );
});

test("playlist share urls round-trip through the hash decoder", () => {
  const url = buildPlaylistShareUrl(
    {
      name: "Afrobeat Mix",
      tracks: [
        { id: "1-xGerv5FOk", title: "Alone", channelTitle: "Alan Walker" },
        { id: "bad-id", title: "Skipped", channelTitle: "X" },
        { id: "bbbbbbbbbbb", title: "Second", channelTitle: "Y" },
      ],
    },
    "https://mijo.semestra.co.ke",
  );
  const hash = url.slice(url.indexOf("#"));
  const decoded = decodePlaylistShareHash(hash);
  assert.equal(decoded.name, "Afrobeat Mix");
  assert.deepEqual(decoded.ids, ["1-xGerv5FOk", "bbbbbbbbbbb"]);
});

test("decoder rejects garbage hashes", () => {
  assert.equal(decodePlaylistShareHash(""), null);
  assert.equal(decodePlaylistShareHash("#playlist=!!!not-base64!!!"), null);
  assert.equal(decodePlaylistShareHash("#other"), null);
});
