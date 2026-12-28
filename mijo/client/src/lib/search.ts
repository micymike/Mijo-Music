import {
  getTrackArtist,
  stripTrackQualifiersExport,
  type TrackResult,
} from "./tracks.ts";
import type { Playlist } from "../utils/library.ts";

export type SearchFilter = "all" | "library" | "official";

export type RankOptions = {
  likedIds?: ReadonlySet<string>;
  recentIds?: ReadonlySet<string>;
};

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function parseTrackDisplay(track: TrackResult): { artist: string; title: string } {
  const cleanTitle = stripTrackQualifiersExport(track.title);
  const channelArtist = track.channelTitle
    .replace(/\s+-\s+Topic$/i, "")
    .replace(/\s+(?:official|VEVO)$/i, "")
    .trim();
  const split = cleanTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (split && split[2].trim()) {
    return { artist: split[1].trim(), title: split[2].trim() };
  }
  const artist =
    channelArtist && channelArtist.toLowerCase() !== "youtube"
      ? channelArtist
      : getTrackArtist(track);
  return { artist, title: cleanTitle || track.title.trim() };
}

export function isOfficialTrack(track: TrackResult): boolean {
  return /\s-\sTopic$/i.test(track.channelTitle) || /\bVEVO$/i.test(track.channelTitle);
}

function searchHaystack(track: TrackResult): string {
  const display = parseTrackDisplay(track);
  return normalizeSearchText(
    `${display.artist} ${display.title} ${track.title} ${track.channelTitle}`,
  );
}

export function matchesSearchQuery(track: TrackResult, query: string): boolean {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = ` ${searchHaystack(track)} `;
  return tokens.every((token) => haystack.includes(` ${token}`) || haystack.includes(token));
}

export type LocalSearchResult = {
  tracks: TrackResult[];
  playlistIds: string[];
};

export function searchLocalLibrary(
  query: string,
  sources: {
    liked: readonly TrackResult[];
    playlists: readonly Playlist[];
    recentlyPlayed: readonly TrackResult[];
  },
): LocalSearchResult {
  const trimmed = query.trim();
  if (!trimmed) return { tracks: [], playlistIds: [] };
  const seen = new Set<string>();
  const tracks: TrackResult[] = [];
  const add = (track: TrackResult) => {
    if (seen.has(track.id) || !matchesSearchQuery(track, trimmed)) return;
    seen.add(track.id);
    tracks.push(track);
  };
  sources.liked.forEach(add);
  sources.recentlyPlayed.forEach(add);
  sources.playlists.forEach((playlist) => playlist.tracks.forEach(add));

  const playlistIds = sources.playlists
    .filter(
      (playlist) =>
        matchesSearchQuery(
          {
            id: playlist.id,
            title: playlist.name,
            channelTitle: "",
            duration: null,
            thumbnail: null,
            ecosystemQuery: "",
          },
          trimmed,
        ) || playlist.tracks.some((track) => matchesSearchQuery(track, trimmed)),
    )
    .map((playlist) => playlist.id);

  return {
    tracks: tracks.sort(
      (a, b) =>
        scoreForQuery(b, trimmed, {}) - scoreForQuery(a, trimmed, {}),
    ),
    playlistIds,
  };
}

const JUNK_TITLE = /\b(reaction|review|tutorial|how to|karaoke|instrumental|sped up|slowed|8d audio|bass boosted|ringtone|#shorts)\b/i;

function scoreForQuery(track: TrackResult, query: string, options: RankOptions): number {
  const normalizedQuery = normalizeSearchText(query);
  const haystack = searchHaystack(track);
  const display = parseTrackDisplay(track);
  let score = 0;
  if (normalizedQuery) {
    if (haystack.includes(normalizedQuery)) score += 40;
    if (normalizeSearchText(`${display.artist} ${display.title}`).includes(normalizedQuery)) score += 10;
    for (const token of normalizedQuery.split(" ").filter(Boolean)) {
      if (haystack.split(" ").includes(token)) score += 6;
      else if (haystack.includes(token)) score += 2;
    }
  }
  if (isOfficialTrack(track)) score += 12;
  if (/\bofficial\b/i.test(track.title)) score += 6;
  if (options.likedIds?.has(track.id)) score += 15;
  if (options.recentIds?.has(track.id)) score += 8;
  if (track.duration != null) {
    if (track.duration >= 60 && track.duration <= 12 * 60) score += 5;
    if (track.duration > 0 && track.duration < 45) score -= 25;
    if (track.duration > 20 * 60) score -= 8;
  }
  if (JUNK_TITLE.test(track.title)) score -= 30;
  if (/\blive\b/i.test(track.title)) score -= 4;
  return score;
}

export function rankSearchResults(
  tracks: readonly TrackResult[],
  query: string,
  options: RankOptions = {},
): TrackResult[] {
  return [...tracks].sort(
    (a, b) =>
      scoreForQuery(b, query, options) - scoreForQuery(a, query, options) ||
      (b.duration ?? 0) - (a.duration ?? 0),
  );
}

export function filterSearchTracks(
  tracks: readonly TrackResult[],
  filter: SearchFilter,
  options: RankOptions,
): TrackResult[] {
  if (filter === "library") {
    return tracks.filter(
      (track) => options.likedIds?.has(track.id) || options.recentIds?.has(track.id),
    );
  }
  if (filter === "official") return tracks.filter(isOfficialTrack);
  return [...tracks];
}

export function buildSearchSuggestions(
  query: string,
  sources: {
    recentSearches: readonly string[];
    tracks: readonly TrackResult[];
  },
  limit = 6,
): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const normalized = normalizeSearchText(trimmed);
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const suggestion = value.trim().replace(/\s+/g, " ");
    const key = suggestion.toLowerCase();
    if (!suggestion || seen.has(key)) return;
    seen.add(key);
    out.push(suggestion);
  };

  for (const recent of sources.recentSearches) {
    if (normalizeSearchText(recent).includes(normalized)) push(recent);
  }
  const artists = new Map<string, number>();
  for (const track of sources.tracks) {
    const { artist } = parseTrackDisplay(track);
    if (!artist || !normalizeSearchText(artist).includes(normalized)) continue;
    artists.set(artist, (artists.get(artist) ?? 0) + 1);
  }
  for (const [artist] of [...artists.entries()].sort((a, b) => b[1] - a[1])) {
    push(artist);
  }
  if (out.length === 0) {
    push(`${trimmed} songs`);
  }
  return out.slice(0, limit);
}
