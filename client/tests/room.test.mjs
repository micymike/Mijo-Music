import assert from "node:assert/strict";
import test from "node:test";
import { buildRoomShareUrl, parseRoomCode } from "../src/lib/room.ts";

test("builds invite links with the room code", () => {
  assert.equal(
    buildRoomShareUrl("ABC234", "https://mijo.semestra.co.ke"),
    "https://mijo.semestra.co.ke/?room=ABC234",
  );
});

test("parses room codes from invite links (case-insensitive)", () => {
  assert.equal(parseRoomCode("?room=ABC234"), "ABC234");
  assert.equal(parseRoomCode("?foo=1&room=xyz789"), "XYZ789");
  assert.equal(parseRoomCode("?room=toolongcode"), null);
  assert.equal(parseRoomCode("?room=AB-12"), null);
  assert.equal(parseRoomCode(""), null);
  assert.equal(parseRoomCode("?other=ABC234"), null);
});
