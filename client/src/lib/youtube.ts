import type { ImportedPlay } from "./importHistory";

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const API_BASE = "https://www.googleapis.com/youtube/v3";
export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const PKCE_KEY = "mijo:google-pkce";

export function googleClientId(): string {
  return (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "").trim();
}

export function youtubeRedirectUri(): string {
  return `${window.location.origin}/youtube/callback`;
}

function toBase64Url(bytes: ArrayBuffer): string {
  const arr = new Uint8Array(bytes);
  let binary = "";
  arr.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifierBytes = new Uint8Array(48);
  crypto.getRandomValues(verifierBytes);
  const verifier = toBase64Url(verifierBytes.buffer);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return { verifier, challenge: toBase64Url(digest) };
}

export function buildGoogleAuthorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    state: opts.state,
    code_challenge: opts.codeChallenge,
    code_challenge_method: "S256",
    access_type: "online",
    prompt: "select_account",
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

export async function startYouTubeConnect(): Promise<void> {
  const clientId = googleClientId();
  if (!clientId) {
    throw new Error("YouTube connect is not configured on this server yet.");
  }
  const { verifier, challenge } = await createPkcePair();
  const state = toBase64Url(crypto.getRandomValues(new Uint8Array(16)).buffer);
  try {
    window.sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state }));
  } catch {
    throw new Error("Browser storage is unavailable; YouTube connect needs it for the sign-in handshake.");
  }
  window.location.href = buildGoogleAuthorizeUrl({
    clientId,
    redirectUri: youtubeRedirectUri(),
    state,
    codeChallenge: challenge,
  });
}

export function readGooglePkce(): { verifier: string; state: string } | null {
  try {
    const raw = window.sessionStorage.getItem(PKCE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { verifier?: unknown; state?: unknown };
    return typeof parsed.verifier === "string" && typeof parsed.state === "string"
      ? { verifier: parsed.verifier, state: parsed.state }
      : null;
  } catch {
    return null;
  }
}

export function clearGooglePkce(): void {
  try {
    window.sessionStorage.removeItem(PKCE_KEY);
  } catch {
    // Storage may be unavailable; nothing sensitive persists beyond this tab.
  }
}

export function likedPlaylistId(channelId: string): string {
  return channelId.startsWith("UC") ? `UU${channelId.slice(2)}` : channelId;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function playlistItemToImportedPlay(item: unknown): ImportedPlay | null {
  const record = asRecord(item);
  const snippet = asRecord(record?.snippet);
  const title = text(snippet?.title);
  if (!title || title === "Deleted video" || title === "Private video") return null;
  const resourceId = asRecord(snippet?.resourceId);
  const contentDetails = asRecord(record?.contentDetails);
  const videoId =
    text(resourceId?.videoId) || text(contentDetails?.videoId) || undefined;
  return {
    source: "youtube",
    title,
    artist: text(snippet?.videoOwnerChannelTitle),
    videoId,
  };
}

export function subscriptionToImportedPlay(item: unknown): ImportedPlay | null {
  const record = asRecord(item);
  const snippet = asRecord(record?.snippet);
  const channelTitle = text(snippet?.title);
  if (!channelTitle) return null;
  // Subscriptions seed artist affinity only; they are not tracks to resolve.
  return {
    source: "youtube",
    title: channelTitle,
    artist: channelTitle,
    tasteOnly: true,
  };
}

async function youtubeGet(
  accessToken: string,
  path: string,
  fetchImpl: typeof fetch,
): Promise<{ items: Record<string, unknown>[]; nextPageToken: string | null }> {
  const res = await fetchImpl(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    items?: unknown;
    nextPageToken?: unknown;
    error?: { message?: unknown };
  };
  if (!res.ok) {
    throw new Error(
      typeof data.error?.message === "string"
        ? data.error.message
        : `YouTube API ${res.status}`,
    );
  }
  const items = Array.isArray(data.items)
    ? data.items.filter((i): i is Record<string, unknown> => asRecord(i) !== null)
    : [];
  return {
    items,
    nextPageToken: typeof data.nextPageToken === "string" ? data.nextPageToken : null,
  };
}

export async function fetchYouTubeImport(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ImportedPlay[]> {
  const out: ImportedPlay[] = [];

  const channels = await youtubeGet(
    accessToken,
    "/channels?part=id,snippet&mine=true",
    fetchImpl,
  );
  const channelId = text(channels.items[0]?.id);

  if (channelId) {
    const likedId = likedPlaylistId(channelId);
    let pageToken: string | null = null;
    let likedCount = 0;
    while (likedCount < 500) {
      const path =
        `/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(likedId)}&maxResults=50` +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
      const page = await youtubeGet(accessToken, path, fetchImpl);
      for (const item of page.items) {
        const play = playlistItemToImportedPlay(item);
        if (play) out.push(play);
      }
      likedCount += page.items.length;
      pageToken = page.nextPageToken;
      if (!pageToken) break;
    }
  }

  // Subscriptions seed artist affinities (taste-only pseudo plays).
  try {
    let pageToken: string | null = null;
    let subCount = 0;
    while (subCount < 200) {
      const path =
        "/subscriptions?part=snippet&mine=true&maxResults=50" +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
      const page = await youtubeGet(accessToken, path, fetchImpl);
      for (const item of page.items) {
        const play = subscriptionToImportedPlay(item);
        if (play) out.push(play);
      }
      subCount += page.items.length;
      pageToken = page.nextPageToken;
      if (!pageToken) break;
    }
  } catch {
    // Liked videos alone are a perfectly good import.
  }
  return out;
}
