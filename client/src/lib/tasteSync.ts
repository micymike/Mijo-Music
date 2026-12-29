import { apiUrl } from "./api.ts";
import { getClientId } from "./analytics.ts";
import type { TasteProfile } from "../utils/tasteProfile";

/**
 * Taste-profile sync against POST/GET /api/taste/:clientId.
 * The server copy is continuity insurance for a new device/browser: a
 * fresh client with no local profile adopts the server one; afterwards
 * the local profile is authoritative and pushes overwrite the server.
 */
export async function fetchServerTaste(
  clientId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TasteProfile | null> {
  try {
    const res = await fetchImpl(
      apiUrl(`/api/taste/${encodeURIComponent(clientId)}`),
      { headers: { Accept: "application/json" } },
    );
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { profile?: unknown };
    return (data.profile as TasteProfile) ?? null;
  } catch {
    return null;
  }
}

export async function pushTasteNow(
  clientId: string,
  profile: TasteProfile,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(apiUrl(`/api/taste/${encodeURIComponent(clientId)}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;

export function pushServerTaste(profile: TasteProfile): void {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushTasteNow(getClientId(), profile);
  }, 800);
}
