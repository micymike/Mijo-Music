import { normalizeTrack, type TrackResult } from "../lib/tracks.ts";

// The "alhan-dj" prefix is the pre-rebrand storage namespace. It is kept
// deliberately: renaming these keys would orphan every existing user's
// library, playlists, and settings. Migrate only with a read-old/write-new
// migration in each loader.
export const LIBRARY_STORAGE_KEY = "alhan-dj:library:v1";
export const LIKED_LIMIT = 200;
export const PLAYLIST_LIMIT = 50;
export const PLAYLIST_TRACK_LIMIT = 500;

export type Playlist = {
  id: string;
  name: string;
  createdAt: number;
  tracks: TrackResult[];
};

export type MusicLibrary = {
  liked: TrackResult[];
  playlists: Playlist[];
};

export function generatePlaylistId(): string {
  return `pl_${Date.now().toString(36)}${Math.floor(Math.random() * 1_000_000).toString(36)}`;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function createLibrary(): MusicLibrary {
  return { liked: [], playlists: [] };
}

function normalizeTrackList(value: unknown, limit: number): TrackResult[] {
  const entries = Array.isArray(value) ? value : [];
  const tracks: TrackResult[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as Partial<TrackResult>;
    if (typeof candidate.id !== "string" || !candidate.id) continue;
    if (typeof candidate.title !== "string" || !candidate.title.trim()) continue;
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    try {
      tracks.push(normalizeTrack(candidate as TrackResult));
    } catch {
      continue;
    }
    if (tracks.length >= limit) break;
  }
  return tracks;
}

export function normalizeLibrary(value: unknown): MusicLibrary {
  if (!value || typeof value !== "object") return createLibrary();
  const record = value as Record<string, unknown>;
  const liked = normalizeTrackList(record.liked, LIKED_LIMIT);
  const rawPlaylists = Array.isArray(record.playlists) ? record.playlists : [];
  const playlists: Playlist[] = [];
  const seen = new Set<string>();
  for (const entry of rawPlaylists) {
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as Partial<Playlist>;
    if (typeof candidate.id !== "string" || !candidate.id) continue;
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    playlists.push({
      id: candidate.id,
      name:
        typeof candidate.name === "string" && candidate.name.trim()
          ? candidate.name.trim().slice(0, 80)
          : "Untitled playlist",
      createdAt:
        typeof candidate.createdAt === "number" &&
        Number.isFinite(candidate.createdAt)
          ? candidate.createdAt
          : Date.now(),
      tracks: normalizeTrackList(candidate.tracks, PLAYLIST_TRACK_LIMIT),
    });
    if (playlists.length >= PLAYLIST_LIMIT) break;
  }
  return { liked, playlists };
}

export function loadLibrary(storage: StorageLike): MusicLibrary {
  const saved = storage.getItem(LIBRARY_STORAGE_KEY);
  if (!saved) return createLibrary();
  try {
    return normalizeLibrary(JSON.parse(saved) as unknown);
  } catch {
    return createLibrary();
  }
}

export function saveLibrary(storage: StorageLike, library: MusicLibrary): void {
  storage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
}

export function isLiked(library: MusicLibrary, id: string): boolean {
  return library.liked.some((track) => track.id === id);
}

export function toggleLikedTrack(
  library: MusicLibrary,
  track: TrackResult,
): MusicLibrary {
  if (isLiked(library, track.id)) {
    return {
      ...library,
      liked: library.liked.filter((item) => item.id !== track.id),
    };
  }
  return {
    ...library,
    liked: [normalizeTrack(track), ...library.liked].slice(0, LIKED_LIMIT),
  };
}

export function getPlaylist(
  library: MusicLibrary,
  id: string,
): Playlist | null {
  return library.playlists.find((playlist) => playlist.id === id) ?? null;
}

export function createPlaylist(
  library: MusicLibrary,
  name: string,
  tracks: TrackResult[] = [],
): { library: MusicLibrary; id: string } {
  const id = generatePlaylistId();
  const playlist: Playlist = {
    id,
    name: name.trim().slice(0, 80) || "Untitled playlist",
    createdAt: Date.now(),
    tracks: normalizeTrackList(tracks, PLAYLIST_TRACK_LIMIT),
  };
  return {
    library: {
      ...library,
      playlists: [...library.playlists, playlist].slice(-PLAYLIST_LIMIT),
    },
    id,
  };
}

export function renamePlaylist(
  library: MusicLibrary,
  id: string,
  name: string,
): MusicLibrary {
  const trimmed = name.trim().slice(0, 80);
  if (!trimmed) return library;
  return {
    ...library,
    playlists: library.playlists.map((playlist) =>
      playlist.id === id ? { ...playlist, name: trimmed } : playlist,
    ),
  };
}

export function deletePlaylist(
  library: MusicLibrary,
  id: string,
): MusicLibrary {
  return {
    ...library,
    playlists: library.playlists.filter((playlist) => playlist.id !== id),
  };
}

export function addTrackToPlaylist(
  library: MusicLibrary,
  id: string,
  track: TrackResult,
): MusicLibrary {
  return {
    ...library,
    playlists: library.playlists.map((playlist) => {
      if (playlist.id !== id) return playlist;
      if (playlist.tracks.some((item) => item.id === track.id)) return playlist;
      return {
        ...playlist,
        tracks: [...playlist.tracks, normalizeTrack(track)].slice(
          0,
          PLAYLIST_TRACK_LIMIT,
        ),
      };
    }),
  };
}

export function removeTrackFromPlaylist(
  library: MusicLibrary,
  id: string,
  trackId: string,
): MusicLibrary {
  return {
    ...library,
    playlists: library.playlists.map((playlist) =>
      playlist.id === id
        ? {
            ...playlist,
            tracks: playlist.tracks.filter((item) => item.id !== trackId),
          }
        : playlist,
    ),
  };
}
