import { apiUrl } from "./api.ts";
import { getClientId } from "./analytics.ts";
import type { TrackResult } from "./tracks.ts";

export type RoomMember = {
  clientId: string;
  isHost: boolean;
  lastSeen: number;
};

export type RoomState = {
  code: string;
  hostClientId: string;
  trackId: string | null;
  title: string | null;
  artist: string | null;
  thumbnail: string | null;
  duration: number | null;
  playing: boolean;
  position: number;
  positionNow: number;
  serverNow: number;
  members: number;
  membersList: RoomMember[];
  lastSearch: { query: string; byClientId: string; at: number } | null;
  updatedAt: number;
};

const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;

export function buildRoomShareUrl(
  code: string,
  origin: string = window.location.origin,
): string {
  return `${origin}/?room=${encodeURIComponent(code)}`;
}

export function parseRoomCode(search: string): string | null {
  try {
    const code = new URLSearchParams(search).get("room")?.toUpperCase() ?? null;
    return code && ROOM_CODE_PATTERN.test(code) ? code : null;
  } catch {
    return null;
  }
}

async function roomRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), init);
  const data = (await res.json().catch(() => ({}))) as {
    room?: T;
    error?: { message?: unknown };
  };
  if (!res.ok) {
    throw new Error(
      typeof data.error?.message === "string"
        ? data.error.message
        : `Room request failed (${res.status})`,
    );
  }
  return (data.room ?? data) as T;
}

function jsonPost(body: Record<string, unknown>): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function createRoom(track?: TrackResult | null): Promise<RoomState> {
  return roomRequest<RoomState>(
    "/api/rooms",
    jsonPost({
      clientId: getClientId(),
      ...(track
        ? {
            track: {
              id: track.id,
              title: track.title,
              artist: track.channelTitle,
              thumbnail: track.thumbnail,
              duration: track.duration,
            },
          }
        : {}),
    }),
  );
}

export async function joinRoom(code: string): Promise<RoomState> {
  return roomRequest<RoomState>(
    `/api/rooms/${encodeURIComponent(code)}/join`,
    jsonPost({ clientId: getClientId() }),
  );
}

export async function fetchRoomState(code: string): Promise<RoomState> {
  return roomRequest<RoomState>(`/api/rooms/${encodeURIComponent(code)}`);
}

export async function sendRoomCommand(
  code: string,
  command: {
    action: "play" | "pause" | "seek" | "track" | "search";
    position?: number;
    playing?: boolean;
    query?: string;
    track?: TrackResult;
  },
): Promise<RoomState> {
  return roomRequest<RoomState>(
    `/api/rooms/${encodeURIComponent(code)}/command`,
    jsonPost({
      ...command,
      clientId: getClientId(),
      ...(command.track
        ? {
            track: {
              id: command.track.id,
              title: command.track.title,
              artist: command.track.channelTitle,
              thumbnail: command.track.thumbnail,
              duration: command.track.duration,
            },
          }
        : {}),
    }),
  );
}

export async function leaveRoom(code: string): Promise<void> {
  try {
    await fetch(apiUrl(`/api/rooms/${encodeURIComponent(code)}/leave`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: getClientId() }),
    });
  } catch {
    // Leaving is best-effort; the room prunes stale members anyway.
  }
}

export function subscribeRoom(
  code: string,
  onState: (state: RoomState) => void,
  onClosed?: () => void,
): () => void {
  const source = new EventSource(
    apiUrl(
      `/api/rooms/${encodeURIComponent(code)}/events?clientId=${encodeURIComponent(getClientId())}`,
    ),
  );
  source.addEventListener("state", (event) => {
    try {
      onState(JSON.parse((event as MessageEvent<string>).data) as RoomState);
    } catch {
      // Ignore malformed events.
    }
  });
  source.addEventListener("closed", () => {
    onClosed?.();
  });
  return () => source.close();
}
