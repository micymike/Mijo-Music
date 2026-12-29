import { createRateLimiter } from "./rateLimiter.js";
import { isValidClientId } from "./store.js";

// Collaborative listening rooms ("listen together").
//
// Model: the host's player is the source of truth. Room state is a base
// position + the server timestamp it was set at; every participant derives
// the current position from that (positionNow) and seeks to it on drift.
// Commands (play/pause/seek/track) are host-only and broadcast over SSE.

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const VIDEO_ID_PATTERN = /^[\w-]{11}$/;
const ROOM_TTL_MS = 4 * 60 * 60 * 1000;
const MEMBER_STALE_MS = 60_000;

export function generateRoomCode(random = Math.random) {
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  }
  return code;
}

function clampPosition(value, duration) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return typeof duration === "number" && duration > 0 ? Math.min(n, duration) : n;
}

function cleanTrack(track) {
  if (!track || typeof track !== "object") return null;
  const id = typeof track.id === "string" ? track.id.trim() : "";
  if (!VIDEO_ID_PATTERN.test(id)) return null;
  const thumbnail = typeof track.thumbnail === "string" ? track.thumbnail.trim() : "";
  return {
    id,
    title: typeof track.title === "string" ? track.title.trim().slice(0, 200) : "Unknown track",
    artist:
      (typeof track.artist === "string" && track.artist.trim()) ||
      (typeof track.channelTitle === "string" && track.channelTitle.trim()) ||
      "",
    thumbnail: thumbnail.startsWith("https://") ? thumbnail.slice(0, 500) : null,
    duration:
      typeof track.duration === "number" && Number.isFinite(track.duration) && track.duration > 0
        ? track.duration
        : null,
  };
}

export function createRoomState({ code, hostClientId, track, now = Date.now() }) {
  return {
    code,
    hostClientId,
    trackId: track?.id ?? null,
    title: track?.title ?? null,
    artist: track?.artist ?? null,
    thumbnail: track?.thumbnail ?? null,
    duration: track?.duration ?? null,
    playing: false,
    basePosition: 0,
    baseAt: now,
    members: new Map([[hostClientId, now]]),
    listeners: new Set(),
    lastSearch: null,
    createdAt: now,
    lastActivityAt: now,
    updatedAt: now,
  };
}

export function computeRoomPosition(room, now = Date.now()) {
  if (!room.playing) return room.basePosition;
  const pos = room.basePosition + (now - room.baseAt) / 1000;
  return room.duration ? Math.min(pos, room.duration) : pos;
}

export function roomPublicState(room, now = Date.now()) {
  return {
    code: room.code,
    hostClientId: room.hostClientId,
    trackId: room.trackId,
    title: room.title,
    artist: room.artist,
    thumbnail: room.thumbnail,
    duration: room.duration,
    playing: room.playing,
    position: room.basePosition,
    positionNow: computeRoomPosition(room, now),
    serverNow: now,
    members: room.members.size,
    membersList: [...room.members.entries()].map(([clientId, lastSeen]) => ({
      clientId,
      isHost: clientId === room.hostClientId,
      lastSeen,
    })),
    lastSearch: room.lastSearch ?? null,
    updatedAt: room.updatedAt,
  };
}

export function pruneRoomMembers(room, now = Date.now()) {
  let changed = false;
  for (const [clientId, lastSeen] of room.members) {
    if (clientId !== room.hostClientId && now - lastSeen > MEMBER_STALE_MS) {
      room.members.delete(clientId);
      changed = true;
    }
  }
  return changed;
}

export function applyRoomCommand(room, command, now = Date.now()) {
  if (!command || typeof command !== "object") {
    throw Object.assign(new Error("Invalid room command."), { status: 400 });
  }
  // Any member may DJ and search (rooms are jam sessions, not broadcasts);
  // outsiders who never joined are rejected.
  if (command.clientId !== room.hostClientId && !room.members.has(command.clientId)) {
    throw Object.assign(new Error("Join the room before controlling playback."), { status: 403 });
  }
  if (command.action === "search") {
    const query = typeof command.query === "string" ? command.query.trim().slice(0, 200) : "";
    if (!query) throw Object.assign(new Error("Search query is empty."), { status: 400 });
    room.lastSearch = { query, byClientId: command.clientId, at: now };
    room.updatedAt = now;
    room.lastActivityAt = now;
    return room;
  }
  switch (command.action) {
    case "play":
      if (command.position !== undefined) {
        room.basePosition = clampPosition(command.position, room.duration);
      }
      room.playing = true;
      room.baseAt = now;
      break;
    case "pause":
      room.basePosition = clampPosition(
        command.position !== undefined ? command.position : computeRoomPosition(room, now),
        room.duration,
      );
      room.playing = false;
      room.baseAt = now;
      break;
    case "seek":
      room.basePosition = clampPosition(command.position, room.duration);
      room.baseAt = now;
      break;
    case "track": {
      const track = cleanTrack(command.track);
      if (!track) throw Object.assign(new Error("Invalid track payload."), { status: 400 });
      room.trackId = track.id;
      room.title = track.title;
      room.artist = track.artist;
      room.thumbnail = track.thumbnail;
      room.duration = track.duration;
      room.basePosition = clampPosition(command.position, track.duration);
      room.baseAt = now;
      room.playing = command.playing !== false;
      break;
    }
    default:
      throw Object.assign(new Error("Unknown room command."), { status: 400 });
  }
  room.updatedAt = now;
  room.lastActivityAt = now;
  return room;
}

function errorBody(code, message, retryable = false) {
  return { ok: false, error: { code, message, retryable } };
}

export function registerRoomsRoutes(app, { now = () => Date.now(), random = Math.random } = {}) {
  const rooms = new Map();
  const createLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

  const getLiveRoom = (code) => {
    const room = rooms.get(code);
    if (!room) return null;
    const ts = now();
    if (ts - room.lastActivityAt > ROOM_TTL_MS) {
      rooms.delete(code);
      return null;
    }
    if (pruneRoomMembers(room, ts)) {
      room.lastActivityAt = ts;
      broadcast(room);
    }
    return room;
  };

  const broadcast = (room) => {
    const payload = `event: state\ndata: ${JSON.stringify(roomPublicState(room, now()))}\n\n`;
    for (const res of room.listeners) {
      try {
        res.write(payload);
      } catch {
        // Listener went away; cleanup happens on close.
      }
    }
  };

  app.post("/api/rooms", createLimiter, (request, response) => {
    const clientId = request.body?.clientId;
    if (!isValidClientId(clientId)) {
      response.status(400).json(errorBody("INVALID_REQUEST", "Invalid client id."));
      return;
    }
    const track = cleanTrack(request.body?.track);
    const ts = now();
    let code = generateRoomCode(random);
    for (let attempts = 0; attempts < 10 && rooms.has(code); attempts += 1) {
      code = generateRoomCode(random);
    }
    const room = createRoomState({ code, hostClientId: clientId, track, now: ts });
    rooms.set(code, room);
    response.status(201).json({ room: roomPublicState(room, ts) });
  });

  app.get("/api/rooms/:code", (request, response) => {
    const room = getLiveRoom(request.params.code);
    if (!room) {
      response.status(404).json(errorBody("NOT_FOUND", "That listening room no longer exists."));
      return;
    }
    response.json({ room: roomPublicState(room, now()) });
  });

  app.post("/api/rooms/:code/join", (request, response) => {
    const room = getLiveRoom(request.params.code);
    if (!room) {
      response.status(404).json(errorBody("NOT_FOUND", "That listening room no longer exists."));
      return;
    }
    const clientId = request.body?.clientId;
    if (!isValidClientId(clientId)) {
      response.status(400).json(errorBody("INVALID_REQUEST", "Invalid client id."));
      return;
    }
    const ts = now();
    room.members.set(clientId, ts);
    room.lastActivityAt = ts;
    broadcast(room);
    response.json({ room: roomPublicState(room, ts) });
  });

  app.post("/api/rooms/:code/command", (request, response) => {
    const room = getLiveRoom(request.params.code);
    if (!room) {
      response.status(404).json(errorBody("NOT_FOUND", "That listening room no longer exists."));
      return;
    }
    try {
      applyRoomCommand(room, request.body ?? {}, now());
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 400;
      response
        .status(status)
        .json(errorBody(status === 403 ? "NOT_HOST" : "INVALID_REQUEST", error.message));
      return;
    }
    broadcast(room);
    response.json({ room: roomPublicState(room, now()) });
  });

  app.post("/api/rooms/:code/leave", (request, response) => {
    const room = getLiveRoom(request.params.code);
    if (!room) {
      response.status(404).json(errorBody("NOT_FOUND", "That listening room no longer exists."));
      return;
    }
    const clientId = request.body?.clientId;
    if (clientId === room.hostClientId) {
      rooms.delete(room.code);
      for (const res of room.listeners) {
        try {
          res.write(`event: closed\ndata: ${JSON.stringify({ code: room.code })}\n\n`);
          res.end();
        } catch {
          // Listener already gone.
        }
      }
      room.listeners.clear();
      response.json({ ok: true, closed: true });
      return;
    }
    if (isValidClientId(clientId)) {
      room.members.delete(clientId);
      broadcast(room);
    }
    response.json({ ok: true, closed: false });
  });

  app.get("/api/rooms/:code/events", (request, response) => {
    const room = getLiveRoom(request.params.code);
    if (!room) {
      response.status(404).json(errorBody("NOT_FOUND", "That listening room no longer exists."));
      return;
    }
    const clientId = request.query.clientId;
    if (typeof clientId === "string" && isValidClientId(clientId)) {
      room.members.set(clientId, now());
      room.lastActivityAt = now();
    }
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    response.write(`event: state\ndata: ${JSON.stringify(roomPublicState(room, now()))}\n\n`);
    room.listeners.add(response);
    broadcast(room);
    const heartbeat = setInterval(() => {
      try {
        response.write(": ping\n\n");
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);
    heartbeat.unref?.();
    request.on("close", () => {
      clearInterval(heartbeat);
      room.listeners.delete(response);
    });
  });

  return rooms;
}
