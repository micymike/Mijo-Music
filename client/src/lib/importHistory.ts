import { normalizeTrack, type TrackResult } from "./tracks.ts";

export type ImportSource = "youtube" | "spotify";

export type ImportedPlay = {
  source: ImportSource;
  title: string;
  artist: string;
  videoId?: string;
  playedAt?: string;
  /** Seeds taste affinities only; not resolved into the import playlist. */
  tasteOnly?: boolean;
};

export type ImportSummary = {
  sourceLabel: string;
  plays: number;
  artists: number;
  playlistName: string | null;
  playlistTracks: number;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function videoIdFromUrl(url: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const id =
      host === "youtu.be"
        ? parsed.pathname.split("/").filter(Boolean)[0]
        : parsed.searchParams.get("v");
    return id && /^[\w-]{11}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

const YOUTUBE_SKIPPED_TITLES = new Set([
  "watched a video you deleted",
  "unknown video",
]);

export function parseYouTubeHistory(value: unknown): ImportedPlay[] {
  if (!Array.isArray(value)) return [];
  const out: ImportedPlay[] = [];
  for (const item of value) {
    const record = asRecord(item);
    const title = text(record?.title);
    if (!title || YOUTUBE_SKIPPED_TITLES.has(title.toLowerCase())) continue;
    const subtitles = Array.isArray(record?.subtitles) ? record.subtitles : [];
    const artist = text(asRecord(subtitles[0])?.name);
    out.push({
      source: "youtube",
      title,
      artist,
      videoId: videoIdFromUrl(text(record?.url)),
      playedAt: text(record?.time) || undefined,
    });
  }
  return out;
}

export function parseSpotifyHistory(value: unknown): ImportedPlay[] {
  if (!Array.isArray(value)) return [];
  const out: ImportedPlay[] = [];
  for (const item of value) {
    const record = asRecord(item);
    const title = text(record?.master_metadata_track_name);
    const artist = text(record?.master_metadata_album_artist_name);
    if (!title) continue;
    const msPlayed = Number(record?.ms_played);
    if (Number.isFinite(msPlayed) && msPlayed < 30_000) continue;
    out.push({
      source: "spotify",
      title,
      artist,
      playedAt: text(record?.ts) || undefined,
    });
  }
  return out;
}

export function parseImportHistory(value: unknown): ImportedPlay[] {
  if (!Array.isArray(value) || value.length === 0) return [];
  const looksSpotify = value
    .slice(0, 5)
    .some((item) => {
      const record = asRecord(item);
      return record !== null && "master_metadata_track_name" in record;
    });
  return looksSpotify ? parseSpotifyHistory(value) : parseYouTubeHistory(value);
}

export function parseSongListText(text: string): ImportedPlay[] {
  const out: ImportedPlay[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf(" - ");
    const artist =
      separator > 0 ? line.slice(0, separator).trim() : "";
    const title = separator > 0 ? line.slice(separator + 3).trim() : line;
    if (!title) continue;
    out.push({ source: "youtube", title, artist });
    if (out.length >= 200) break;
  }
  return out;
}

export function importedPlayToTrack(entry: ImportedPlay): TrackResult {
  return normalizeTrack({
    id:
      entry.videoId ??
      `import-${entry.artist}-${entry.title}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80),
    title: entry.title,
    channelTitle: entry.artist || "Unknown artist",
    duration: null,
    thumbnail: entry.videoId
      ? `https://i.ytimg.com/vi/${entry.videoId}/hqdefault.jpg`
      : null,
    ecosystemQuery: entry.artist ? `${entry.artist} songs` : entry.title,
  });
}
