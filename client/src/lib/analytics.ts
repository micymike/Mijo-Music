import { apiUrl } from "./api.ts";

export type AnalyticsEventType = "app_open" | "search" | "play" | "download" | "ai_dj";

const CLIENT_ID_KEY = "mijo:anon-id";
const CLIENT_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

export function getClientId(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_KEY);
    if (existing && CLIENT_ID_PATTERN.test(existing)) return existing;
    const generated =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `anon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(CLIENT_ID_KEY, generated);
    return generated;
  } catch {
    return "unknown";
  }
}

/**
 * First-party usage events (no third-party analytics, no cookies, no IP
 * storage). Fire-and-forget: failures are swallowed so analytics can never
 * break playback or browsing.
 */
export function trackEvent(
  type: AnalyticsEventType,
  meta: { trackId?: string; title?: string; query?: string } = {},
): void {
  try {
    const payload = JSON.stringify({
      type,
      clientId: getClientId(),
      trackId: meta.trackId,
      title: meta.title,
      query: meta.query,
    });
    const url = apiUrl("/api/events");
    if (typeof navigator !== "undefined" && "sendBeacon" in navigator) {
      const sent = navigator.sendBeacon(
        url,
        new Blob([payload], { type: "application/json" }),
      );
      if (sent) return;
    }
    void fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Analytics must never break the app.
  }
}
