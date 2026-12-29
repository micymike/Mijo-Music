import assert from "node:assert/strict";
import test from "node:test";
import {
  applyRoomCommand,
  computeRoomPosition,
  createRoomState,
  generateRoomCode,
  roomPublicState,
} from "../src/rooms.js";

const HOST = "host-client-0001";
const TRACK = {
  id: "1-xGerv5FOk",
  title: "Alan Walker - Alone",
  artist: "Alan Walker",
  thumbnail: "https://i.ytimg.com/vi/1-xGerv5FOk/hqdefault.jpg",
  duration: 164,
};

test("generates 6-char unambiguous room codes", () => {
  assert.equal(generateRoomCode(() => 0), "AAAAAA");
  const code = generateRoomCode(() => 0.999);
  assert.equal(code.length, 6);
  assert.match(code, /^[A-Z0-9]{6}$/);
  assert.ok(!/[01IO]/.test(code));
});

test("computes live position from base position + elapsed time", () => {
  const room = createRoomState({ code: "ABC234", hostClientId: HOST, track: TRACK, now: 1000 });
  assert.equal(computeRoomPosition(room, 5000), 0); // paused at 0
  applyRoomCommand(room, { clientId: HOST, action: "play", position: 10 }, 1000);
  assert.equal(computeRoomPosition(room, 6000), 15);
  assert.equal(computeRoomPosition(room, 999_000), 164); // capped at duration
});

test("pause freezes position; seek clamps to duration", () => {
  const room = createRoomState({ code: "ABC234", hostClientId: HOST, track: TRACK, now: 0 });
  applyRoomCommand(room, { clientId: HOST, action: "play", position: 0 }, 0);
  applyRoomCommand(room, { clientId: HOST, action: "pause" }, 5000);
  assert.equal(room.playing, false);
  assert.equal(room.basePosition, 5);
  assert.equal(computeRoomPosition(room, 60_000), 5);

  applyRoomCommand(room, { clientId: HOST, action: "seek", position: 9999 }, 6000);
  assert.equal(room.basePosition, 164);
});

test("track command replaces the current track and plays by default", () => {
  const room = createRoomState({ code: "ABC234", hostClientId: HOST, track: TRACK, now: 0 });
  applyRoomCommand(
    room,
    {
      clientId: HOST,
      action: "track",
      track: { id: "bbbbbbbbbbb", title: "Second", channelTitle: "Artist Two", duration: 200 },
      position: 3,
    },
    1000,
  );
  assert.equal(room.trackId, "bbbbbbbbbbb");
  assert.equal(room.title, "Second");
  assert.equal(room.artist, "Artist Two");
  assert.equal(room.playing, true);
  assert.equal(computeRoomPosition(room, 4000), 6);
});

test("members may control playback and search; outsiders may not", () => {
  const room = createRoomState({ code: "ABC234", hostClientId: HOST, track: TRACK, now: 0 });
  room.members.set("guest-client-99", 0);

  // Member DJ-ing works (jam-session semantics).
  applyRoomCommand(room, { clientId: "guest-client-99", action: "play", position: 5 }, 1000);
  assert.equal(room.playing, true);

  // Member search is recorded for broadcast to the room.
  applyRoomCommand(room, { clientId: "guest-client-99", action: "search", query: "afrobeats mix" }, 2000);
  assert.deepEqual(room.lastSearch, { query: "afrobeats mix", byClientId: "guest-client-99", at: 2000 });

  // Empty search is rejected.
  assert.throws(
    () => applyRoomCommand(room, { clientId: HOST, action: "search", query: "  " }, 3000),
    (error) => error.status === 400,
  );

  // Non-members are rejected for everything.
  assert.throws(
    () => applyRoomCommand(room, { clientId: "outsider-00001", action: "pause" }, 1000),
    (error) => error.status === 403,
  );
});

test("rooms can be created without a track and list their members", () => {
  const room = createRoomState({ code: "ABC234", hostClientId: HOST, track: null, now: 0 });
  assert.equal(room.trackId, null);
  const state = roomPublicState(room, 1000);
  assert.equal(state.members, 1);
  assert.deepEqual(state.membersList, [{ clientId: HOST, isHost: true, lastSeen: 0 }]);
  assert.equal(state.lastSearch, null);
});

test("public state carries positionNow and member count", () => {
  const room = createRoomState({ code: "ABC234", hostClientId: HOST, track: TRACK, now: 0 });
  room.members.set("guest-client-99", 0);
  applyRoomCommand(room, { clientId: HOST, action: "play", position: 20 }, 0);
  const state = roomPublicState(room, 3000);
  assert.equal(state.code, "ABC234");
  assert.equal(state.positionNow, 23);
  assert.equal(state.members, 2);
  assert.equal(state.trackId, TRACK.id);
});
