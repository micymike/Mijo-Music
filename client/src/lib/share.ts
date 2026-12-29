import type { TrackResult } from "./tracks";

const VIDEO_ID_PATTERN = /^[\w-]{11}$/;

export function buildTrackShareUrl(
  trackId: string,
  origin: string = window.location.origin,
): string {
  return `${origin}/?track=${encodeURIComponent(trackId)}`;
}

async function shareOrCopy(payload: {
  title: string;
  text: string;
  url: string;
}): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && "share" in navigator) {
      await navigator.share(payload);
      return true;
    }
  } catch (error) {
    // User dismissed the share sheet — not a failure, don't fall through.
    if (error instanceof DOMException && error.name === "AbortError") return false;
  }
  try {
    await navigator.clipboard.writeText(payload.url);
    return true;
  } catch {
    return false;
  }
}

export async function shareTrack(track: TrackResult): Promise<boolean> {
  return shareOrCopy({
    title: track.title,
    text: `${track.title} — ${track.channelTitle}`,
    url: buildTrackShareUrl(track.id),
  });
}

export function buildPlaylistShareUrl(
  playlist: { name: string; tracks: TrackResult[] },
  origin: string = window.location.origin,
): string {
  const payload = JSON.stringify({
    name: playlist.name,
    ids: playlist.tracks
      .map((track) => track.id)
      .filter((id) => VIDEO_ID_PATTERN.test(id))
      .slice(0, 50),
  });
  const encoded = btoa(unescape(encodeURIComponent(payload)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${origin}/#playlist=${encoded}`;
}

export function decodePlaylistShareHash(
  hash: string,
): { name: string; ids: string[] } | null {
  try {
    if (!hash.startsWith("#playlist=")) return null;
    const encoded = hash
      .slice("#playlist=".length)
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const json = decodeURIComponent(escape(atob(encoded)));
    const parsed = JSON.parse(json) as { name?: unknown; ids?: unknown };
    if (!parsed || typeof parsed !== "object") return null;
    const ids = Array.isArray(parsed.ids)
      ? parsed.ids.filter(
          (id): id is string => typeof id === "string" && VIDEO_ID_PATTERN.test(id),
        ).slice(0, 50)
      : [];
    if (!ids.length) return null;
    return {
      name:
        typeof parsed.name === "string" && parsed.name.trim()
          ? parsed.name.trim().slice(0, 80)
          : "Shared playlist",
      ids,
    };
  } catch {
    return null;
  }
}

export async function sharePlaylist(playlist: {
  name: string;
  tracks: TrackResult[];
}): Promise<boolean> {
  return shareOrCopy({
    title: playlist.name,
    text: `${playlist.name} — ${playlist.tracks.length} tracks on MiJo Music`,
    url: buildPlaylistShareUrl(playlist),
  });
}
