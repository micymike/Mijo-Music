export function sanitizeDownloadFilename(title, videoId) {
  const fallback = `mijo-${videoId}`;
  const cleaned = String(title ?? "")
    .normalize("NFKD")
    .replace(/[^\w\s.-]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 120);
  return `${cleaned || fallback}.mp3`;
}

export function findCachedTrackTitle(searchCache, videoId) {
  for (const entry of searchCache.values()) {
    const tracks = entry?.value?.tracks;
    if (!Array.isArray(tracks)) continue;
    const track = tracks.find((item) => item.id === videoId);
    if (track?.title) return track.title;
  }
  return null;
}
