import { normalizeTrack, type TrackResult } from "../lib/tracks.ts";

export const PLAYBACK_SESSION_KEY = "alhan-dj:resume:v1";

export type PlaybackSession = {
  track: TrackResult;
  position: number;
  volume: number;
  savedAt: number;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function savePlaybackSession(
  storage: StorageLike,
  session: PlaybackSession,
): void {
  storage.setItem(
    PLAYBACK_SESSION_KEY,
    JSON.stringify({
      track: normalizeTrack(session.track),
      position: Math.max(0, session.position),
      volume: Math.min(1, Math.max(0, session.volume)),
      savedAt: session.savedAt,
    }),
  );
}

export function loadPlaybackSession(storage: StorageLike): PlaybackSession | null {
  const saved = storage.getItem(PLAYBACK_SESSION_KEY);
  if (!saved) return null;
  try {
    const value = JSON.parse(saved) as Partial<PlaybackSession>;
    if (!value.track || typeof value.track.id !== "string" || !value.track.id) return null;
    if (typeof value.track.title !== "string" || !value.track.title.trim()) return null;
    return {
      track: normalizeTrack(value.track as TrackResult),
      position:
        typeof value.position === "number" && Number.isFinite(value.position)
          ? Math.max(0, value.position)
          : 0,
      volume:
        typeof value.volume === "number" && Number.isFinite(value.volume)
          ? Math.min(1, Math.max(0, value.volume))
          : 1,
      savedAt: typeof value.savedAt === "number" ? value.savedAt : 0,
    };
  } catch {
    return null;
  }
}

export function clearPlaybackSession(storage: StorageLike): void {
  storage.removeItem(PLAYBACK_SESSION_KEY);
}

export function isResumable(session: PlaybackSession | null): boolean {
  if (!session) return false;
  const duration = session.track.duration;
  if (session.position < 10) return false;
  if (duration != null && duration > 0 && session.position > duration - 15) return false;
  return true;
}
