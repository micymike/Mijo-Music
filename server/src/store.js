import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Small persistent store for per-browser taste profiles.
// Primary backend: SQLite via Node's built-in node:sqlite (no native deps).
// Fallback: in-memory Map (non-persistent) if node:sqlite is unavailable —
// the API must never crash because the DB layer is missing.

let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import("node:sqlite"));
} catch {
  DatabaseSync = null;
}

const CLIENT_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

export function isValidClientId(value) {
  return typeof value === "string" && CLIENT_ID_PATTERN.test(value);
}

function clampScore(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

export function sanitizeTasteProfile(input) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return null;
  const selectedGenres = Array.isArray(input.selectedGenres)
    ? input.selectedGenres
        .filter((g) => typeof g === "string")
        .map((g) => g.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 12)
    : [];
  const genreAffinities = {};
  if (input.genreAffinities && typeof input.genreAffinities === "object") {
    for (const [k, v] of Object.entries(input.genreAffinities).slice(0, 64)) {
      const key = String(k).trim().slice(0, 40);
      if (key) genreAffinities[key] = clampScore(v);
    }
  }
  const artistAffinities = {};
  if (input.artistAffinities && typeof input.artistAffinities === "object") {
    const entries = Object.entries(input.artistAffinities).slice(0, 40);
    for (const [k, v] of entries) {
      const key = String(k).trim().slice(0, 120);
      const rec = v !== null && typeof v === "object" ? v : {};
      const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 80) : "";
      if (key && name) {
        artistAffinities[key] = { name, score: clampScore(rec.score) };
      }
    }
  }
  const recentSearches = Array.isArray(input.recentSearches)
    ? input.recentSearches
        .filter((s) => typeof s === "string")
        .map((s) => s.trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 10)
    : [];
  return { selectedGenres, genreAffinities, artistAffinities, recentSearches };
}

export class TasteStore {
  constructor(dbPath) {
    this.memory = new Map();
    this.db = null;
    this.persistent = false;
    if (DatabaseSync) {
      try {
        mkdirSync(dirname(dbPath), { recursive: true });
        this.db = new DatabaseSync(dbPath);
        this.db.exec(
          "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; " +
            "CREATE TABLE IF NOT EXISTS taste_profiles (" +
            "client_id TEXT PRIMARY KEY, profile_json TEXT NOT NULL, updated_at INTEGER NOT NULL);",
        );
        this.persistent = true;
      } catch (error) {
        console.warn(
          `[store] SQLite unavailable (${error instanceof Error ? error.message : "unknown error"}); taste profiles will be memory-only`,
        );
        this.db = null;
        this.persistent = false;
      }
    }
  }

  get(clientId) {
    if (this.db) {
      const row = this.db
        .prepare("SELECT profile_json FROM taste_profiles WHERE client_id = ?")
        .get(clientId);
      if (!row) return null;
      try {
        return sanitizeTasteProfile(JSON.parse(row.profile_json));
      } catch {
        return null;
      }
    }
    return this.memory.get(clientId) ?? null;
  }

  upsert(clientId, profile) {
    const clean = sanitizeTasteProfile(profile);
    if (!clean) return null;
    if (this.db) {
      this.db
        .prepare(
          "INSERT INTO taste_profiles (client_id, profile_json, updated_at) VALUES (?, ?, ?) " +
            "ON CONFLICT(client_id) DO UPDATE SET profile_json = excluded.profile_json, updated_at = excluded.updated_at",
        )
        .run(clientId, JSON.stringify(clean), Date.now());
    } else {
      this.memory.set(clientId, clean);
    }
    return clean;
  }

  close() {
    try {
      this.db?.close();
    } catch {
      // Already closed.
    }
  }
}

export function createTasteStore(dbPath) {
  const envPath = process.env.TASTE_DB_FILE?.trim();
  // Prefer the persistent volume when /data exists (Docker deploys), even if
  // TASTE_DB_FILE was never set in .env — the container layer is ephemeral.
  const resolved =
    dbPath ||
    envPath ||
    (existsSync("/data")
      ? "/data/mijo.db"
      : join(dirname(fileURLToPath(import.meta.url)), "..", "data", "mijo.db"));
  return new TasteStore(resolved);
}

export function registerTasteRoutes(app, { store }) {
  app.get("/api/taste/:clientId", (request, response) => {
    const { clientId } = request.params;
    if (!isValidClientId(clientId)) {
      response.status(400).json({
        ok: false,
        error: { code: "INVALID_REQUEST", message: "Invalid client id.", retryable: false },
      });
      return;
    }
    const profile = store.get(clientId);
    if (!profile) {
      response.status(404).json({
        ok: false,
        error: { code: "NOT_FOUND", message: "No taste profile stored for this client.", retryable: false },
      });
      return;
    }
    response.json({ profile });
  });

  app.post("/api/taste/:clientId", (request, response) => {
    const { clientId } = request.params;
    if (!isValidClientId(clientId)) {
      response.status(400).json({
        ok: false,
        error: { code: "INVALID_REQUEST", message: "Invalid client id.", retryable: false },
      });
      return;
    }
    const clean = store.upsert(clientId, request.body?.profile ?? request.body);
    if (!clean) {
      response.status(400).json({
        ok: false,
        error: { code: "INVALID_REQUEST", message: "Invalid taste profile.", retryable: false },
      });
      return;
    }
    response.json({ ok: true });
  });
}
