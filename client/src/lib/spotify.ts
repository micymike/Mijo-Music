import type { ImportedPlay } from "./importHistory";

const AUTHORIZE_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API_BASE = "https://api.spotify.com/v1";
export const SPOTIFY_SCOPES =
  "user-library-read user-top-read user-read-recently-played";
const PKCE_KEY = "mijo:spotify-pkce";

export function spotifyClientId(): string {
  return (process.env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID || "").trim();
}

export function spotifyRedirectUri(): string {
  return `${window.location.origin}/spotify/callback`;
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

export function buildSpotifyAuthorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    response_type: "code",
    redirect_uri: opts.redirectUri,
    scope: SPOTIFY_SCOPES,
    state: opts.state,
    code_challenge: opts.codeChallenge,
    code_challenge_method: "S256",
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

export async function startSpotifyConnect(): Promise<void> {
  const clientId = spotifyClientId();
  if (!clientId) {
    throw new Error("Spotify connect is not configured on this server yet.");
  }
  const { verifier, challenge } = await createPkcePair();
  const state = toBase64Url(crypto.getRandomValues(new Uint8Array(16)).buffer);
  try {
    window.sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state }));
  } catch {
    throw new Error("Browser storage is unavailable; Spotify connect needs it for the sign-in handshake.");
  }
  window.location.href = buildSpotifyAuthorizeUrl({
    clientId,
    redirectUri: spotifyRedirectUri(),
    state,
    codeChallenge: challenge,
  });
}

export function readSpotifyPkce(): { verifier: string; state: string } | null {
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

export function clearSpotifyPkce(): void {
  try {
    window.sessionStorage.removeItem(PKCE_KEY);
  } catch {
    // Storage may be unavailable; nothing sensitive persists beyond this tab.
  }
}

export async function exchangeSpotifyCode(opts: {
  clientId: string;
  code: string;
  redirectUri: string;
  verifier: string;
}): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: opts.code,
      redirect_uri: opts.redirectUri,
      client_id: opts.clientId,
      code_verifier: opts.verifier,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: unknown;
    error_description?: unknown;
    error?: unknown;
  };
  if (!res.ok) {
    throw new Error(
      typeof data.error_description === "string"
        ? data.error_description
        : typeof data.error === "string"
          ? data.error
          : `Spotify token exchange failed (${res.status})`,
    );
  }
  if (typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("Spotify did not return an access token.");
  }
  return data.access_token;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function spotifyTrackToImportedPlay(item: unknown): ImportedPlay | null {
  const outer = asRecord(item);
  if (!outer) return null;
  const track = asRecord(outer.track) ?? outer;
  const title = typeof track.name === "string" ? track.name.trim() : "";
  if (!title) return null;
  const artists = Array.isArray(track.artists) ? track.artists : [];
  const artistNames = artists
    .map((a) => {
      const rec = asRecord(a);
      return typeof rec?.name === "string" ? rec.name.trim() : "";
    })
    .filter(Boolean);
  return {
    source: "spotify",
    title,
    artist: artistNames[0] || "",
    playedAt: typeof outer.played_at === "string" ? outer.played_at : undefined,
  };
}

async function spotifyGetPage(
  accessToken: string,
  path: string,
  fetchImpl: typeof fetch,
): Promise<{ items: unknown[]; next: string | null }> {
  const res = await fetchImpl(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    items?: unknown;
    next?: unknown;
    error?: { message?: unknown };
  };
  if (!res.ok) {
    throw new Error(
      typeof data.error?.message === "string"
        ? data.error.message
        : `Spotify API ${res.status}`,
    );
  }
  return {
    items: Array.isArray(data.items) ? data.items : [],
    next: typeof data.next === "string" ? data.next : null,
  };
}

export async function fetchSpotifyImport(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ImportedPlay[]> {
  const out: ImportedPlay[] = [];
  const collect = (items: unknown[]) => {
    for (const item of items) {
      const play = spotifyTrackToImportedPlay(item);
      if (play) out.push(play);
    }
  };

  // Liked songs (paginated, cap 500)
  let path: string | null = "/me/tracks?limit=50&offset=0";
  let likedCount = 0;
  while (path && likedCount < 500) {
    const page = await spotifyGetPage(accessToken, path, fetchImpl);
    collect(page.items);
    likedCount += page.items.length;
    path = page.next ? page.next.replace(API_BASE, "") : null;
  }

  // Top tracks (long-term taste core) and recently played — best-effort.
  try {
    const top = await spotifyGetPage(
      accessToken,
      "/me/top/tracks?limit=50&time_range=long_term",
      fetchImpl,
    );
    collect(top.items);
  } catch {
    // Liked songs alone are a perfectly good import.
  }
  try {
    const recent = await spotifyGetPage(
      accessToken,
      "/me/player/recently-played?limit=50",
      fetchImpl,
    );
    collect(recent.items);
  } catch {
    // As above.
  }
  return out;
}
