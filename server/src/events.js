import { timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { createInterface } from "node:readline";

export const EVENT_TYPES = ["app_open", "search", "play", "download", "ai_dj"];

const CLIENT_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

function cleanString(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function sanitizeEvent(body) {
  const type = typeof body?.type === "string" ? body.type : "";
  if (!EVENT_TYPES.includes(type)) return null;
  const clientId = cleanString(body?.clientId, 64);
  return {
    type,
    clientId: CLIENT_ID_PATTERN.test(clientId) ? clientId : "unknown",
    trackId: cleanString(body?.trackId, 64) || undefined,
    title: cleanString(body?.title, 200) || undefined,
    query: cleanString(body?.query, 200) || undefined,
  };
}

export function isAdminAuthorized(request, token) {
  if (!token) return false;
  const header = request?.headers?.authorization ?? "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!supplied || supplied.length !== token.length) return false;
  try {
    return timingSafeEqual(Buffer.from(supplied), Buffer.from(token));
  } catch {
    return false;
  }
}

export async function appendEvent(filePath, event) {
  await mkdir(dirname(filePath), { recursive: true });
  await appendFile(filePath, `${JSON.stringify(event)}\n`, "utf8");
}

function emptyStats() {
  return {
    totalEvents: 0,
    uniqueClients: 0,
    firstEventAt: null,
    lastEventAt: null,
    skippedLines: 0,
    byType: Object.fromEntries(EVENT_TYPES.map((type) => [type, 0])),
    byDay: [],
    topTracks: [],
    topSearches: [],
  };
}

export async function aggregateEvents(filePath) {
  const stats = emptyStats();
  const clients = new Set();
  const days = new Map();
  const tracks = new Map();
  const searches = new Map();

  let stream;
  try {
    stream = createReadStream(filePath, { encoding: "utf8" });
  } catch {
    return stats;
  }

  try {
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        stats.skippedLines += 1;
        continue;
      }
      if (!event || !EVENT_TYPES.includes(event.type)) {
        stats.skippedLines += 1;
        continue;
      }
      stats.totalEvents += 1;
      stats.byType[event.type] += 1;
      if (typeof event.clientId === "string" && event.clientId) {
        clients.add(event.clientId);
      }
      const at = typeof event.at === "string" ? event.at : null;
      if (at) {
        if (!stats.firstEventAt || at < stats.firstEventAt) stats.firstEventAt = at;
        if (!stats.lastEventAt || at > stats.lastEventAt) stats.lastEventAt = at;
      }
      const day = at ? at.slice(0, 10) : "unknown";
      let dayRow = days.get(day);
      if (!dayRow) {
        dayRow = { day, total: 0, ...Object.fromEntries(EVENT_TYPES.map((t) => [t, 0])) };
        days.set(day, dayRow);
      }
      dayRow.total += 1;
      dayRow[event.type] += 1;

      if (event.type === "play" && (event.trackId || event.title)) {
        const key = event.trackId || event.title;
        const existing = tracks.get(key);
        if (existing) existing.count += 1;
        else tracks.set(key, { trackId: event.trackId ?? null, title: event.title ?? null, count: 1 });
      }
      if (event.type === "search" && event.query) {
        searches.set(event.query, (searches.get(event.query) ?? 0) + 1);
      }
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  stats.uniqueClients = clients.size;
  stats.byDay = [...days.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-30);
  stats.topTracks = [...tracks.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  stats.topSearches = [...searches.entries()]
    .map(([query, count]) => ({ query, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  return stats;
}

export function registerEventsRoutes(app, { filePath, adminToken } = {}) {
  const eventsFile =
    filePath || process.env.EVENTS_FILE?.trim() || "/tmp/mijo-events.jsonl";
  const token = adminToken ?? process.env.ADMIN_TOKEN?.trim() ?? "";

  app.post("/api/events", async (request, response) => {
    const event = sanitizeEvent(request.body);
    if (!event) {
      response.status(400).json({
        ok: false,
        error: { code: "INVALID_REQUEST", message: "Invalid event.", retryable: false },
      });
      return;
    }
    try {
      await appendEvent(eventsFile, { ...event, at: new Date().toISOString() });
    } catch (error) {
      // Analytics must never break playback or browsing.
      console.warn(
        `[events] append failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    }
    response.status(204).end();
  });

  app.get("/api/admin/stats", async (request, response) => {
    if (!token) {
      response.status(503).json({
        ok: false,
        error: {
          code: "STATS_DISABLED",
          message: "Set ADMIN_TOKEN on the server to enable stats.",
          retryable: false,
        },
      });
      return;
    }
    if (!isAdminAuthorized(request, token)) {
      response.status(401).json({
        ok: false,
        error: { code: "UNAUTHORIZED", message: "Missing or invalid admin token.", retryable: false },
      });
      return;
    }
    try {
      response.json(await aggregateEvents(eventsFile));
    } catch (error) {
      console.error(
        `[events] stats failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
      response.status(500).json({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "Could not read usage stats.", retryable: true },
      });
    }
  });
}
