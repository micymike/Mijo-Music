const PLAYLIST_ID_PATTERN = /^[\w-]{10,64}$/;
const VIDEO_ID_PATTERN = /^[\w-]{11}$/;

function asRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function extractPlaylistId(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw) return null;
  if (PLAYLIST_ID_PATTERN.test(raw) && !raw.includes("/") && !raw.includes("?")) {
    return raw;
  }
  try {
    const url = new URL(raw);
    const host = url.hostname
      .toLowerCase()
      .replace(/^www\./, "")
      .replace(/^(m|music)\./, "");
    if (host !== "youtube.com" && host !== "youtu.be") return null;
    const list = url.searchParams.get("list") || "";
    return PLAYLIST_ID_PATTERN.test(list) ? list : null;
  } catch {
    return null;
  }
}

function bestThumbnail(entry) {
  if (typeof entry.thumbnail === "string" && entry.thumbnail.trim()) {
    return entry.thumbnail.trim();
  }
  const thumbs = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
  for (const thumb of thumbs) {
    const url = text(asRecord(thumb)?.url);
    if (url) return url;
  }
  return entry.id ? `https://i.ytimg.com/vi/${entry.id}/hqdefault.jpg` : null;
}

export function normalizePlaylistEntry(entry) {
  const record = asRecord(entry);
  const id = text(record?.id);
  const title = text(record?.title);
  if (!VIDEO_ID_PATTERN.test(id) || !title) return null;
  if (title === "Deleted video" || title === "Private video") return null;
  const channelTitle =
    text(record?.channelTitle) || text(record?.channel) || text(record?.uploader) || "YouTube";
  return {
    id,
    title,
    channelTitle,
    duration:
      typeof record?.duration === "number" && Number.isFinite(record.duration)
        ? record.duration
        : null,
    thumbnail: bestThumbnail({ ...record, id }),
    ecosystemQuery: `${channelTitle} songs`,
  };
}

export function parsePlaylistImport(data) {
  const root = asRecord(data);
  const entries = Array.isArray(root?.entries) ? root.entries : [];
  const tracks = entries
    .map((entry) => normalizePlaylistEntry(entry))
    .filter((track) => track !== null)
    .slice(0, 50);
  return {
    title: text(root?.title) || null,
    tracks,
  };
}
