import { spawn } from "node:child_process";
import { existsSync, copyFileSync, chmodSync } from "node:fs";
import { writeFile, chmod, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import os from "node:os";
import path from "node:path";
import cors from "cors";
import express from "express";
import {
  audioErrorMiddleware,
  createAudioError,
  isClientAbortError,
} from "./apiErrors.js";
import { registerAiDjRoutes } from "./aiDj.js";
import {
  getResolvedStreamMetadata,
  parseResolvedStreamUrl,
  StreamUrlCache,
} from "./streamUrlCache.js";
import { setAudioCorsHeaders } from "./audioCors.js";
import {
  AUDIO_FALLBACK_FORMAT,
  AUDIO_FIRST_FORMAT,
  runWithAudioFormatFallback,
} from "./ytDlpFormats.js";
import {
  createConcurrencyLimiter,
  createSemaphore,
} from "./ytDlpLimiter.js";
import { createRateLimiter } from "./rateLimiter.js";
import { registerEventsRoutes } from "./events.js";
import { registerYouTubeAuthRoutes } from "./youtubeAuth.js";
import { createTasteStore, registerTasteRoutes } from "./store.js";
import { registerRoomsRoutes } from "./rooms.js";
import { extractPlaylistId, parsePlaylistImport } from "./playlistImport.js";
import { setSecurityHeaders } from "./securityHeaders.js";
import {
  findCachedTrackTitle,
  sanitizeDownloadFilename,
} from "./downloadHelpers.js";

const app = express();
const port = Number(process.env.PORT ?? 5000);
const host =
  process.env.HOST?.trim() ||
  (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const STREAM_FAST_PLAYER_CLIENTS =
  process.env.YT_DLP_STREAM_FAST_CLIENT?.trim() || "tv_embedded";
// Fallback runs when the fast client fails to resolve, and also when the
// resolved URL is rejected on fetch (googlevideo 403). tv_embedded URLs
// currently resolve but are refused on fetch, so "default" goes first.
const STREAM_FALLBACK_PLAYER_CLIENTS =
  process.env.YT_DLP_STREAM_FALLBACK_CLIENTS?.trim() || "default";
const STREAM_FAST_TIMEOUT_MS = 20_000;
// Signed googlevideo URLs are sensitive to the requesting User-Agent:
// arbitrary client UAs (curl, embedded webviews) get HTTP 403. Always fetch
// upstream with one fixed browser UA, regardless of who called our API.
const UPSTREAM_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36";
const runWithYtDlpSlot = createConcurrencyLimiter(2);
const frontendUrl = process.env.FRONTEND_URL?.trim();
const normalizeOrigin = (origin) => origin.trim().replace(/\/+$/, "");
const allowedOrigins = new Set(
  [
    "https://mijo.semestra.co.ke",
    ...(frontendUrl
      ? frontendUrl.split(",").map(normalizeOrigin).filter(Boolean)
      : []),
  ].map(normalizeOrigin),
);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (allowedOrigins.has(normalized)) return true;
  // Dev-only convenience: any local port and any Vercel preview origin.
  // Production trusts only the explicit allowlist above.
  if (process.env.NODE_ENV === "production") return false;
  return (
    /^https?:\/\/(?:localhost|127\.0\.0\.1):\d+$/i.test(normalized) ||
    /^https:\/\/[^/]+\.vercel\.app$/i.test(normalized)
  );
}

app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, isAllowedOrigin(origin));
    },
  }),
);
app.use(express.json({ limit: "32kb" }));

if (process.env.TRUST_PROXY?.trim() === "1") {
  app.set("trust proxy", 1);
}

app.use((_request, response, next) => {
  setSecurityHeaders(response);
  next();
});

// Expensive endpoints get per-IP ceilings. Stream range requests are
// deliberately generous because seeking legitimately bursts.
app.use("/api/search", createRateLimiter({ limit: 30, windowMs: 60_000 }));
app.use("/api/ai-dj", createRateLimiter({ limit: 10, windowMs: 60_000 }));
app.use("/api/events", createRateLimiter({ limit: 120, windowMs: 60_000 }));
app.use("/api/youtube/token", createRateLimiter({ limit: 10, windowMs: 60_000 }));
app.use("/api/import-playlist", createRateLimiter({ limit: 10, windowMs: 60_000 }));
app.use("/api/taste", createRateLimiter({ limit: 120, windowMs: 60_000 }));
app.use("/api/rooms", createRateLimiter({ limit: 60, windowMs: 60_000 }));
app.use("/api/download", createRateLimiter({ limit: 10, windowMs: 60_000 }));
app.use(
  "/api/stream/prefetch",
  createRateLimiter({ limit: 60, windowMs: 60_000 }),
);
app.use("/api/stream", createRateLimiter({ limit: 600, windowMs: 60_000 }));

const activeChildren = new Set();
function trackChild(child) {
  activeChildren.add(child);
  child.once("close", () => activeChildren.delete(child));
  return child;
}

const acquireTranscodeSlot = createSemaphore(2, {
  maxQueue: 10,
  queueTimeoutMs: 30_000,
});

const cookiesTmpPath = (name) =>
  process.platform === "win32" ? path.join(os.tmpdir(), name) : `/tmp/${name}`;
// yt-dlp SAVES ITS COOKIE JAR BACK to the file passed via --cookies and
// prunes session cookies in the process. Verified 2027-01-01: a single run
// shrank the handed file 3180 -> 2124 bytes, dropping SID/SAPISID/LOGIN_INFO,
// after which every subsequent run failed the YouTube bot check until the
// container restarted and rewrote the file. So the master copy below is
// NEVER passed to yt-dlp; each run gets a fresh disposable copy instead
// (see refreshCookiesRunCopy, called from getYtDlpBaseArgs).
const cookiesMasterFile = cookiesTmpPath("yt-cookies-master.txt");
const cookiesRunCopyPath = cookiesTmpPath("yt-cookies-run.txt");
let cookiesMasterPath = null;

function refreshCookiesRunCopy() {
  if (!cookiesMasterPath || !existsSync(cookiesMasterPath)) return null;
  try {
    copyFileSync(cookiesMasterPath, cookiesRunCopyPath);
    chmodSync(cookiesRunCopyPath, 0o600);
    return cookiesRunCopyPath;
  } catch (error) {
    console.error(
      `[cookies] failed to refresh run copy: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    return null;
  }
}

function decodeBase64Cookies(encoded) {
  const compact = encoded.replace(/\s+/g, "");
  const unpadded = compact.replace(/=+$/, "");
  const padding = compact.length - unpadded.length;
  const expectedPadding = (4 - (unpadded.length % 4)) % 4;

  if (
    !unpadded ||
    !/^[A-Za-z0-9+/]+$/.test(unpadded) ||
    padding > 2 ||
    (padding > 0 && compact.length % 4 !== 0) ||
    (padding > 0 && padding !== expectedPadding) ||
    unpadded.length % 4 === 1
  ) {
    throw new Error("YOUTUBE_COOKIES_BASE64 is not valid Base64.");
  }

  const contents = Buffer.from(compact, "base64");
  if (
    contents.length === 0 ||
    contents.toString("base64").replace(/=+$/, "") !== unpadded
  ) {
    throw new Error("YOUTUBE_COOKIES_BASE64 is not valid Base64.");
  }
  return contents;
}

async function ensureCookiesFile() {
  const encoded = process.env.YOUTUBE_COOKIES_BASE64;
  if (encoded !== undefined) {
    try {
      const contents = decodeBase64Cookies(encoded);
      await writeFile(cookiesMasterFile, contents, { mode: 0o600 });
      await chmod(cookiesMasterFile, 0o600);
      cookiesMasterPath = cookiesMasterFile;
      console.info(
        `[startup] YouTube cookies loaded from YOUTUBE_COOKIES_BASE64 to ${cookiesMasterFile} (mode 0600).`,
      );
    } catch (error) {
      cookiesMasterPath = null;
      console.error(
        `[startup] YouTube cookies failed to load from YOUTUBE_COOKIES_BASE64: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
    }
    return;
  }

  const configuredFile = process.env.YT_DLP_COOKIES_FILE?.trim();
  if (configuredFile) {
    try {
      const metadata = await stat(configuredFile);
      if (!metadata.isFile()) throw new Error("Configured cookie path is not a file.");
      cookiesMasterPath = configuredFile;
      console.info("[startup] YouTube cookies loaded from YT_DLP_COOKIES_FILE.");
    } catch (error) {
      cookiesMasterPath = null;
      console.error(
        `[startup] YouTube cookies failed to load from YT_DLP_COOKIES_FILE: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
    }
    return;
  }

  const inline = process.env.YT_DLP_COOKIES?.trim();
  if (!inline) {
    console.info(
      "[startup] YouTube cookies are not configured; yt-dlp will run without --cookies.",
    );
    return;
  }

  let content = inline;
  const looksLikeCookies = (value) =>
    /^#\s*HTTP Cookie File/im.test(value) || /^\S+\t\S*\t/m.test(value);
  if (!looksLikeCookies(content)) {
    try {
      const decoded = Buffer.from(inline, "base64").toString("utf8");
      if (looksLikeCookies(decoded)) content = decoded;
    } catch {
      // Not base64; use the raw value below.
    }
  }

  const file = path.join(os.tmpdir(), "alhan-yt-cookies.txt");
  try {
    await writeFile(file, content, { mode: 0o600 });
    await chmod(file, 0o600);
    cookiesMasterPath = file;
    console.info("[startup] YouTube cookies loaded from YT_DLP_COOKIES.");
  } catch (error) {
    cookiesMasterPath = null;
    console.error(
      `[startup] YouTube cookies failed to load from YT_DLP_COOKIES: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }
}

function getYtDlpBaseArgs({ includeSleepRequests = true } = {}) {
  const args = ["--no-warnings"];
  if (includeSleepRequests) args.push("--sleep-requests", "1");
  // Hand yt-dlp a disposable copy, never the master (see note at the
  // cookiesMasterFile declaration: yt-dlp rewrites the file it is given).
  const runCopy = refreshCookiesRunCopy();
  if (runCopy) {
    args.push("--cookies", runCopy);
  }
  return args;
}

function getYtDlpCommonArgs() {
  const args = [
    "--no-playlist",
    "--socket-timeout",
    "20",
    "--extractor-retries",
    "1",
    "--retries",
    "1",
    "--force-ipv4",
  ];
  const runtime = process.env.YT_DLP_JS_RUNTIME?.trim();
  if (runtime) args.push("--js-runtimes", runtime);
  return args;
}

function logYtDlpAttempt(operation, args) {
  const extractorArgsIndex = args.indexOf("--extractor-args");
  const clientSetting =
    extractorArgsIndex >= 0 ? args[extractorArgsIndex + 1] : null;
  const client = clientSetting?.match(/player_client=([^&]+)/)?.[1] ?? "default";
  const formatIndex = args.findIndex(
    (argument) => argument === "-f" || argument === "--format",
  );
  const format = formatIndex >= 0 ? args[formatIndex + 1] : "default";
  console.info(
    `[yt-dlp] ${operation} attempt; --cookies ${
      args.includes("--cookies") ? "passed" : "not passed"
    }; player_client=${client}; format=${format}.`,
  );
}

function logYtDlpFailure(operation, stderr) {
  console.error(
    `[yt-dlp] ${operation} failed; exact stderr follows:\n${
      stderr || "(empty stderr)"
    }`,
  );
}

function spawnYtDlp(args) {
  const configuredPath = process.env.YT_DLP_PATH?.trim();
  const candidates = configuredPath
    ? [{ command: configuredPath, args }]
    : [
        { command: "yt-dlp", args },
        ...(process.platform === "win32"
          ? [{ command: "py", args: ["-m", "yt_dlp", ...args] }]
          : [
              { command: "python3", args: ["-m", "yt_dlp", ...args] },
              { command: "python", args: ["-m", "yt_dlp", ...args] },
            ]),
      ];

  return new Promise((resolve, reject) => {
    let candidateIndex = 0;
    let lastError;
    const launch = () => {
      const candidate = candidates[candidateIndex++];
      if (!candidate) {
        reject(
          lastError instanceof Error
            ? lastError
            : new Error(
                "yt-dlp is not installed. Install it with `py -m pip install --upgrade yt-dlp` on Windows.",
              ),
        );
        return;
      }
      const child = spawn(candidate.command, candidate.args, {
        windowsHide: true,
      });
      const handleError = (error) => {
        lastError = error;
        if (candidateIndex < candidates.length) {
          launch();
          return;
        }
        reject(
          error.code === "ENOENT"
            ? new Error(
                "yt-dlp is not installed. Install it with `py -m pip install --upgrade yt-dlp` on Windows, or set YT_DLP_PATH to its executable.",
              )
            : error,
        );
      };
      child.once("spawn", () => {
        child.removeListener("error", handleError);
        resolve(trackChild(child));
      });
      child.once("error", handleError);
    };
    launch();
  });
}

function formatYtDlpError(message) {
  if (/No module named ['"]?yt_dlp|ModuleNotFoundError.*yt_dlp/i.test(message)) {
    return "yt-dlp is not installed. Install it with `py -m pip install --upgrade yt-dlp` on Windows, or set YT_DLP_PATH to its executable.";
  }
  return message;
}

function runYtDlpProcess(args, timeoutMs = 50_000, operation = "command") {
  logYtDlpAttempt(operation, args);
  return new Promise((resolve, reject) => {
    let child;
    let timedOut = false;
    let settled = false;
    const stdout = [];
    const stderr = [];
    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      settled = true;
      child?.kill();
      const stderrText = Buffer.concat(stderr).toString("utf8");
      logYtDlpFailure(operation, stderrText);
      const error = new Error("yt-dlp request timed out.");
      error.stderr = stderrText;
      reject(error);
    }, timeoutMs);

    spawnYtDlp(args).then((spawned) => {
      child = spawned;
      if (timedOut) {
        child.kill();
        return;
      }
      child.stdout.on("data", (chunk) => stdout.push(chunk));
      child.stderr.on("data", (chunk) => stderr.push(chunk));
      child.on("error", (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        logYtDlpFailure(operation, "");
        reject(error);
      });
      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          const stderrText = Buffer.concat(stderr).toString("utf8");
          logYtDlpFailure(operation, stderrText);
          const error = new Error(
            formatYtDlpError(
              stderrText.trim() || `yt-dlp exited with status ${code}.`,
            ),
          );
          error.stderr = stderrText;
          reject(error);
          return;
        }
        resolve(Buffer.concat(stdout).toString("utf8"));
      });
    }).catch((error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      logYtDlpFailure(operation, "");
      reject(error);
    });
  });
}

const YT_DLP_PRIORITY = {
  stream: 10,
  background: 0,
};

function runYtDlp(
  args,
  timeoutMs = 50_000,
  operation = "command",
  priority = YT_DLP_PRIORITY.background,
) {
  return runWithYtDlpSlot(
    () => runYtDlpProcess(args, timeoutMs, operation),
    { priority },
  );
}

let ytDlpVersion = null;

async function probeYtDlpVersion() {
  try {
    const output = await runYtDlp(["--version"], 10_000, "startup-probe");
    ytDlpVersion = output.trim().split(/\r?\n/)[0] || null;
    console.info(
      `[startup] yt-dlp ${ytDlpVersion ?? "available (unknown version)"}.`,
    );
  } catch (error) {
    ytDlpVersion = null;
    console.warn(
      `[startup] yt-dlp probe failed; search/stream will fail until it is available: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }
}

function getYouTubeVideoId(value) {
  if (/^[\w-]{11}$/.test(value)) return value;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    }
    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com"
    ) {
      const pathId = url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/);
      const id = url.searchParams.get("v") ?? pathId?.[1];
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    }
  } catch {
    return null;
  }
  return null;
}

function getBestThumbnail(entry) {
  const thumbnails = Array.isArray(entry.thumbnails)
    ? [...entry.thumbnails]
    : [];
  if (
    thumbnails.length === 0 &&
    typeof entry.thumbnail === "string" &&
    /maxresdefault/i.test(entry.thumbnail)
  ) {
    return entry.thumbnail;
  }

  const usable = thumbnails
    .filter((thumbnail) => typeof thumbnail.url === "string")
    .sort((left, right) => {
      const score = (thumbnail) => {
        const url = thumbnail.url.toLowerCase();
        const quality = url.includes("maxres")
          ? 5
          : url.includes("sddefault")
            ? 4
            : url.includes("hqdefault")
              ? 3
              : url.includes("mqdefault")
                ? 2
                : 1;
        return quality * 1_000_000 + (thumbnail.width ?? 0) * (thumbnail.height ?? 0);
      };
      return score(right) - score(left);
    });

  return (
    usable[0]?.url ??
    `https://i.ytimg.com/vi/${entry.id}/maxresdefault.jpg`
  );
}

function getTrackTitle(title) {
  return title
    .replace(/\s*[\[(](?:official\s*)?(?:music\s*)?(?:video|audio|lyrics?|visuali[sz]er|4k|hd)[^\])]*[\])]/gi, "")
    .replace(/\s*[-|]\s*(?:official\s*)?(?:music\s*)?(?:video|audio|lyrics?)(?:\s|$).*$/i, "")
    .trim();
}

function getTrackArtist(entry, cleanTitle) {
  const channelTitle = String(entry.channel ?? entry.channelTitle ?? entry.uploader ?? "")
    .replace(/\s+-\s+Topic$/i, "")
    .replace(/\s+(?:official|VEVO)$/i, "")
    .trim();
  if (channelTitle && !/^(?:youtube|unknown)$/i.test(channelTitle)) {
    return channelTitle;
  }

  const separator = cleanTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return separator ? separator[1].trim() : "";
}

function normalizeTrack(entry) {
  const title = String(entry.title ?? "").trim();
  const cleanTitle = getTrackTitle(title);
  const channelTitle =
    String(entry.channel ?? entry.channelTitle ?? entry.uploader ?? "").trim() ||
    getTrackArtist(entry, cleanTitle) ||
    "YouTube";
  const artist = channelTitle
    .replace(/\s+-\s+Topic$/i, "")
    .replace(/\s+(?:official|VEVO)$/i, "")
    .trim();
  return {
    id: String(entry.id),
    title,
    channelTitle,
    duration: Number.isFinite(entry.duration) ? entry.duration : null,
    thumbnail: getBestThumbnail(entry),
    ecosystemQuery:
      artist === "YouTube"
        ? `${cleanTitle} similar songs`
        : `${artist} songs`,
  };
}

app.get("/api/health", (_request, response) => {
  // Liveness always answers 200 so Docker does not restart-loop the API
  // when an upstream tool is broken; readiness consumers (uptime alerts)
  // should check status === "ok".
  response.json({
    status: ytDlpVersion ? "ok" : "degraded",
    ytDlpVersion,
    cookiesConfigured: Boolean(cookiesMasterPath),
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

app.get("/api/status", (_request, response) => {
  if (!ytDlpVersion) {
    response.status(503).json({
      status: "degraded",
      ytDlp: "unavailable",
      version: null,
      cookiesConfigured: Boolean(cookiesMasterPath),
    });
    return;
  }
  response.json({
    status: "ok",
    ytDlp: "available",
    version: ytDlpVersion,
    cookiesConfigured: Boolean(cookiesMasterPath),
  });
});

const searchCache = new Map();
const searchResolutions = new Map();
const SEARCH_CACHE_TTL_MS = 30 * 60 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 200;

app.get("/api/search", async (request, response) => {
  const query = String(request.query.q ?? "").trim();
  if (!query || query.length > 200) {
    throw createAudioError("INVALID_REQUEST");
  }

  const videoId = getYouTubeVideoId(query);
  const isUrl = /^https?:\/\//i.test(query);
  if (isUrl && !videoId) {
    throw createAudioError("INVALID_REQUEST");
  }

  const cacheKey = query.replace(/\s+/g, " ").toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < SEARCH_CACHE_TTL_MS) {
    response.setHeader("Cache-Control", "public, max-age=300");
    response.setHeader("X-Search-Cache", "hit");
    response.json(cached.value);
    return;
  }
  if (cached) searchCache.delete(cacheKey);

  let pending = searchResolutions.get(cacheKey);
  const deduped = Boolean(pending);
  if (!pending) {
    pending = (async () => {
      const ytArgs = [
        ...getYtDlpBaseArgs(),
        ...getYtDlpCommonArgs(),
        "--dump-single-json",
        ...(videoId ? [] : ["--flat-playlist"]),
        videoId
          ? `https://www.youtube.com/watch?v=${videoId}`
          : `ytsearch10:${query}`,
      ];
      let result;
      try {
        result = await runYtDlp(ytArgs, 50_000, "search");
      } catch (firstError) {
        if (!/timed out/i.test(
          firstError instanceof Error ? firstError.message : "",
        )) throw firstError;
        result = await runYtDlp([
          ...getYtDlpBaseArgs(),
          ...getYtDlpCommonArgs(),
          "--dump-single-json",
          "--extractor-retries",
          "1",
          "--flat-playlist",
          `ytsearch10:${query}`,
        ], 50_000, "search-timeout-retry");
      }
      const data = JSON.parse(result);
      const entries = Array.isArray(data.entries) ? data.entries : [data];
      const tracks = entries
        .filter((entry) => entry.id && entry.title)
        .map(normalizeTrack);
      const value = { tracks };
      searchCache.set(cacheKey, { createdAt: Date.now(), value });
      while (searchCache.size > SEARCH_CACHE_MAX_ENTRIES) {
        const oldestKey = searchCache.keys().next().value;
        if (oldestKey === undefined) break;
        searchCache.delete(oldestKey);
      }
      return value;
    })();

    searchResolutions.set(cacheKey, pending);
    void pending
      .catch(() => {})
      .finally(() => {
        if (searchResolutions.get(cacheKey) === pending) {
          searchResolutions.delete(cacheKey);
        }
      });
  }

  const value = await pending;
  response.setHeader("Cache-Control", "public, max-age=300");
  response.setHeader("X-Search-Cache", deduped ? "deduped" : "miss");
  response.json(value);
});

const streamUrlCache = new StreamUrlCache();
const streamUrlResolutions = new Map();

async function resolveStreamUrl(videoId, forcePlayerClients = null) {
  const startedAt = Date.now();
  const cached = streamUrlCache.get(videoId);
  if (cached) {
    const resolveMs = Date.now() - startedAt;
    console.info(
      `[stream] resolve ${videoId}; cacheHit=true; resolveMs=${resolveMs}.`,
    );
    return { ...cached, cacheHit: true, resolveMs };
  }

  const pending = streamUrlResolutions.get(videoId);
  if (pending) {
    try {
      const resolved = await pending;
      const resolveMs = Date.now() - startedAt;
      console.info(
        `[stream] resolve ${videoId}; cacheHit=false; deduped=true; resolveMs=${resolveMs}.`,
      );
      return { ...resolved, cacheHit: false, resolveMs };
    } catch (error) {
      console.error(
        `[stream] resolve ${videoId} failed; cacheHit=false; deduped=true; resolveMs=${
          Date.now() - startedAt
        }; error=${error instanceof Error ? error.message : "unknown error"}.`,
      );
      throw error;
    }
  }

  const resolution = (async () => {
    const buildArgs = (playerClients) => [
      ...getYtDlpBaseArgs({ includeSleepRequests: false }),
      "--no-playlist",
      "--no-check-certificates",
      "-f",
      AUDIO_FIRST_FORMAT,
      "--extractor-args",
      `youtube:player_client=${playerClients}`,
      "--get-url",
      `https://www.youtube.com/watch?v=${videoId}`,
    ];
    let formatFallbackUsed = false;
    const resolveWithClients = async (
      playerClients,
      operation,
      timeoutMs = 50_000,
    ) => {
      formatFallbackUsed = false;
      return runWithAudioFormatFallback(
        buildArgs(playerClients),
        (attemptArgs, isFallback) =>
          runYtDlp(
            attemptArgs,
            timeoutMs,
            isFallback ? `${operation}-format-fallback` : operation,
            YT_DLP_PRIORITY.stream,
          ),
        () => {
          formatFallbackUsed = true;
          console.warn(
            `[yt-dlp] stream-resolve format unavailable for ${videoId}; retry=1/1; player_client=${playerClients}; selector=${AUDIO_FALLBACK_FORMAT}; --no-check-formats enabled.`,
          );
        },
      );
    };

    const attempts = forcePlayerClients
      ? [{ playerClients: forcePlayerClients, timeoutMs: 50_000, label: "forced" }]
      : [
          {
            playerClients: STREAM_FAST_PLAYER_CLIENTS,
            timeoutMs: STREAM_FAST_TIMEOUT_MS,
            label: "fast",
          },
          {
            playerClients: STREAM_FALLBACK_PLAYER_CLIENTS,
            timeoutMs: 50_000,
            label: "fallback",
          },
        ];
    let usedPlayerClients = attempts[0].playerClients;
    let output;
    let lastResolveError = null;
    for (let index = 0; index < attempts.length; index += 1) {
      const attempt = attempts[index];
      usedPlayerClients = attempt.playerClients;
      try {
        output = await resolveWithClients(
          attempt.playerClients,
          `stream-resolve-${attempt.label}`,
          attempt.timeoutMs,
        );
        lastResolveError = null;
        break;
      } catch (error) {
        lastResolveError = error;
        const nextAttempt = attempts[index + 1];
        if (nextAttempt) {
          console.warn(
            `[yt-dlp] stream-resolve ${attempt.label} client failed for ${videoId}; player_client=${attempt.playerClients}; elapsedMs=${
              Date.now() - startedAt
            }; retrying with player_client=${nextAttempt.playerClients}; error=${
              error instanceof Error ? error.message : "unknown error"
            }.`,
          );
        }
      }
    }
    if (lastResolveError) throw lastResolveError;

    const streamUrl = parseResolvedStreamUrl(output);
    const metadata = getResolvedStreamMetadata(streamUrl);
    const resolvedUrlHost = new URL(streamUrl).hostname;
    const extension =
      metadata.mimeType === "audio/webm"
        ? "webm"
        : metadata.mimeType === "audio/mp4"
          ? "m4a"
          : metadata.mimeType === "audio/mpeg"
            ? "mp3"
            : "unknown";
    console.info(
      `[yt-dlp] stream-resolve succeeded; player_client=${usedPlayerClients}; resolved_url_host=${resolvedUrlHost}; format=${
        formatFallbackUsed ? AUDIO_FALLBACK_FORMAT : AUDIO_FIRST_FORMAT
      }; extension=${extension}; mime=${metadata.mimeType}; retry=${formatFallbackUsed ? "fallback" : "none"}.`,
    );
    const entry = streamUrlCache.set(videoId, {
      streamUrl,
      ...metadata,
    });
    const resolveMs = Date.now() - startedAt;
    console.info(
      `[stream] resolve ${videoId}; cacheHit=false; player_client=${usedPlayerClients}; resolveMs=${resolveMs}.`,
    );
    return { ...entry, cacheHit: false, resolveMs };
  })();

  streamUrlResolutions.set(videoId, resolution);
  try {
    return await resolution;
  } catch (error) {
    console.error(
      `[stream] resolve ${videoId} failed; cacheHit=false; resolveMs=${
        Date.now() - startedAt
      }; error=${error instanceof Error ? error.message : "unknown error"}.`,
    );
    throw error;
  } finally {
    streamUrlResolutions.delete(videoId);
  }
}

function updateStreamMetadata(videoId, streamUrl, upstream) {
  const rangeTotal = upstream.headers
    .get("content-range")
    ?.match(/\/(\d+)$/)?.[1];
  const rawContentLength =
    rangeTotal ??
    (upstream.status === 206 ? null : upstream.headers.get("content-length"));
  const contentLength =
    rawContentLength === null ? null : Number(rawContentLength);
  streamUrlCache.updateMetadata(videoId, streamUrl, {
    mimeType: upstream.headers.get("content-type")?.split(";")[0] ?? null,
    contentLength:
      Number.isSafeInteger(contentLength) && contentLength >= 0
        ? contentLength
        : null,
  });
}

async function proxyStreamRequest(
  request,
  response,
  videoId,
  retryExpiredUrl = true,
  playerClients = undefined,
) {
  const resolved = await resolveStreamUrl(videoId, playerClients);
  const controller = new AbortController();
  const abortOnDisconnect = () => {
    if (!response.writableEnded) controller.abort();
  };
  response.once("close", abortOnDisconnect);

  let upstream;
  try {
    const headers = {
      "User-Agent": UPSTREAM_USER_AGENT,
      "Accept-Encoding": "identity",
      Referer: "https://www.youtube.com/",
    };
    if (request.headers.range) headers.Range = request.headers.range;
    upstream = await fetch(resolved.streamUrl, {
      headers,
      redirect: "follow",
      signal: controller.signal,
    });
  } catch (error) {
    response.removeListener("close", abortOnDisconnect);
    if (isClientAbortError(error, request, response) || controller.signal.aborted) {
      return;
    }
    throw error;
  }

  if (
    retryExpiredUrl &&
    (upstream.status === 403 || upstream.status === 410)
  ) {
    await upstream.body?.cancel();
    response.removeListener("close", abortOnDisconnect);
    streamUrlCache.delete(videoId);
    // A 403 here usually means the resolved URL's player client is being
    // refused on fetch (resolution itself succeeded). Re-resolve with the
    // fallback client instead of repeating the same one.
    return proxyStreamRequest(
      request,
      response,
      videoId,
      false,
      STREAM_FALLBACK_PLAYER_CLIENTS,
    );
  }

  if (!upstream.ok && upstream.status !== 206 && upstream.status !== 416) {
    await upstream.body?.cancel();
    response.removeListener("close", abortOnDisconnect);
    const error = new Error(
      `The upstream audio request failed with HTTP ${upstream.status}.`,
    );
    error.videoId = videoId;
    if (upstream.status >= 500) error.code = "DOWNLOAD_FAILED";
    throw error;
  }

  updateStreamMetadata(videoId, resolved.streamUrl, upstream);
  response.status(upstream.status);
  response.setHeader("Accept-Ranges", "bytes");
  response.setHeader("Cache-Control", "no-store");
  for (const header of ["content-range", "etag", "last-modified"]) {
    const value = upstream.headers.get(header);
    if (value) response.setHeader(header, value);
  }
  const contentType = upstream.headers.get("content-type") ?? resolved.mimeType;
  if (contentType) response.setHeader("content-type", contentType);
  const contentRange = upstream.headers.get("content-range");
  const rangeBounds = contentRange?.match(/^bytes (\d+)-(\d+)\/(?:\d+|\*)$/);
  const rangeLength = rangeBounds
    ? Number(rangeBounds[2]) - Number(rangeBounds[1]) + 1
    : null;
  const contentLength =
    upstream.headers.get("content-length") ??
    (rangeLength !== null
      ? String(rangeLength)
      : upstream.status === 200 && resolved.contentLength !== null
        ? String(resolved.contentLength)
        : null);
  if (contentLength) response.setHeader("content-length", contentLength);

  try {
    if (upstream.body) {
      await pipeline(Readable.fromWeb(upstream.body), response);
    } else {
      response.end();
    }
  } catch (error) {
    if (isClientAbortError(error, request, response) || controller.signal.aborted) {
      try {
        await upstream.body?.cancel();
      } catch {
        // The pipeline may already have closed the upstream body.
      }
      if (!response.destroyed && !response.writableEnded) response.destroy();
      return;
    }
    throw error;
  } finally {
    response.removeListener("close", abortOnDisconnect);
  }
}

app.post("/api/import-playlist", async (request, response) => {
  const playlistId = extractPlaylistId(
    request.body?.url ?? request.body?.playlistId ?? "",
  );
  if (!playlistId) {
    throw createAudioError("INVALID_REQUEST");
  }
  // Server constructs the URL from the validated id — never fetch arbitrary
  // user-supplied URLs (SSRF guard).
  const args = [
    ...getYtDlpBaseArgs(),
    "--flat-playlist",
    "--playlist-end",
    "50",
    "--socket-timeout",
    "20",
    "--retries",
    "1",
    "--force-ipv4",
    "--dump-single-json",
    `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
  ];
  const result = await runYtDlp(args, 50_000, "playlist-import");
  const { title, tracks } = parsePlaylistImport(JSON.parse(result));
  response.setHeader("Cache-Control", "public, max-age=300");
  response.json({ title, tracks });
});

app.post("/api/stream/prefetch", async (request, response) => {
  const videoId = String(request.body?.videoId ?? request.body?.id ?? "");
  if (!/^[\w-]{11}$/.test(videoId)) {
    throw createAudioError("INVALID_REQUEST");
  }

  const cached = streamUrlCache.get(videoId);
  console.info(
    `[stream] prefetch attempt for ${videoId}; URL cache ${
      cached ? "hit" : "miss"
    }; --cookies ${
      cached
        ? "not needed (cached URL)"
        : cookiesMasterPath && existsSync(cookiesMasterPath)
          ? "will be passed"
          : "not configured"
    }.`,
  );
  const { mimeType, expiresAt } = await resolveStreamUrl(videoId);
  response.setHeader("Cache-Control", "no-store");
  response.json({ status: "cached", videoId, mimeType, expiresAt });
});

app.get("/api/stream/:videoId", async (request, response) => {
  const { videoId } = request.params;
  if (!/^[\w-]{11}$/.test(videoId)) {
    throw createAudioError("INVALID_REQUEST");
  }

  const cached = streamUrlCache.get(videoId);
  console.info(
    `[stream] request for ${videoId}; URL cache ${
      cached ? "hit" : "miss"
    }; --cookies ${
      cached
        ? "not needed (cached URL)"
        : cookiesMasterPath && existsSync(cookiesMasterPath)
          ? "will be passed"
          : "not configured"
    }.`,
  );
  setAudioCorsHeaders(response);
  response.setHeader("Accept-Ranges", "bytes");
  await proxyStreamRequest(request, response, videoId);
});

// sanitizeDownloadFilename and findCachedTrackTitle live in
// downloadHelpers.js (unit-tested there).

app.get("/api/download", (request, response, next) => {
  const videoId = String(request.query.id ?? "");
  if (!/^[\w-]{11}$/.test(videoId)) {
    next(createAudioError("INVALID_REQUEST"));
    return;
  }

  const title = findCachedTrackTitle(searchCache, videoId) ?? request.query.title;
  const filename = sanitizeDownloadFilename(title, videoId);
  setAudioCorsHeaders(response);

  void (async () => {
    let child;
    let settled = false;
    let stderr = "";
    let releaseTranscodeSlot = null;
    let upstreamController = null;

    const cleanup = () => {
      upstreamController?.abort();
      releaseTranscodeSlot?.();
      response.removeListener("close", onResponseClose);
      if (child && !child.killed && child.exitCode === null) {
        try {
          child.kill("SIGTERM");
        } catch {
          // The process may already have exited.
        }
      }
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      const failure =
        error instanceof Error ? error : new Error("MP3 download failed.");
      failure.videoId = videoId;
      failure.code =
        failure.code === "QUEUE_FULL" || failure.code === "QUEUE_TIMEOUT"
          ? failure.code
          : "DOWNLOAD_FAILED";
      if (stderr) failure.stderr = stderr;
      if (!response.headersSent) {
        next(failure);
      } else {
        console.error("[download] Stream failed after headers were sent.", {
          videoId,
          error: failure,
          stderr,
        });
        if (!response.destroyed) response.destroy(failure);
      }
    };

    const onResponseClose = () => {
      if (response.writableEnded) {
        cleanup();
        return;
      }
      settled = true;
      cleanup();
    };

    response.once("close", onResponseClose);

    try {
      await resolveStreamUrl(videoId);
      if (settled || response.destroyed) return;

      releaseTranscodeSlot = await acquireTranscodeSlot();
      if (settled || response.destroyed) {
        releaseTranscodeSlot();
        return;
      }

      // Fetch through node fetch (the same fixed-UA path as streaming —
      // ffmpeg's own HTTP client gets 403 from googlevideo) and pipe the
      // response body into ffmpeg's stdin.
      upstreamController = new AbortController();
      const fetchAudio = async (playerClients = undefined) => {
        const resolved = await resolveStreamUrl(videoId, playerClients);
        return fetch(resolved.streamUrl, {
          headers: {
            "User-Agent": UPSTREAM_USER_AGENT,
            "Accept-Encoding": "identity",
            Referer: "https://www.youtube.com/",
          },
          redirect: "follow",
          signal: upstreamController.signal,
        });
      };
      let upstream = await fetchAudio();
      if (upstream.status === 403 || upstream.status === 410) {
        try {
          await upstream.body?.cancel();
        } catch {
          // The body may already be closed.
        }
        streamUrlCache.delete(videoId);
        upstream = await fetchAudio(STREAM_FALLBACK_PLAYER_CLIENTS);
      }
      if (!upstream.ok || !upstream.body) {
        try {
          await upstream.body?.cancel();
        } catch {
          // The body may already be closed.
        }
        throw new Error(
          `The upstream audio request failed with HTTP ${upstream.status}.`,
        );
      }
      if (settled || response.destroyed) {
        upstreamController.abort();
        return;
      }

      child = spawn(
        process.env.FFMPEG_PATH?.trim() || "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-nostdin",
          "-i",
          "pipe:0",
          "-vn",
          "-acodec",
          "libmp3lame",
          "-b:a",
          "128k",
          "-f",
          "mp3",
          "pipe:1",
        ],
        { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
      );
      trackChild(child);
      void pipeline(Readable.fromWeb(upstream.body), child.stdin).catch(
        (error) => {
          if (!settled && !response.destroyed) fail(error);
        },
      );

      const started = new Promise((resolve, reject) => {
        child.once("spawn", resolve);
        child.once("error", reject);
      });
      const closed = new Promise((resolve) => {
        child.once("close", (code, signal) => resolve({ code, signal }));
      });
      child.stderr?.on("data", (chunk) => {
        stderr += chunk.toString();
        if (stderr.length > 8_000) stderr = stderr.slice(-8_000);
      });

      await started;
      if (settled || response.destroyed) return;

      const stdoutEnded = new Promise((resolve, reject) => {
        child.stdout.once("end", resolve);
        child.stdout.once("error", reject);
      });
      // Headers go out only after ffmpeg produces its first bytes. Flushing
      // them earlier turned upstream failures into 200 responses with an
      // empty body; delaying lets fail() return a proper JSON error.
      let downloadHeadersSent = false;
      const sendDownloadHeaders = () => {
        if (downloadHeadersSent) return;
        downloadHeadersSent = true;
        response.status(200);
        response.setHeader("Content-Type", "audio/mpeg");
        response.setHeader("Cache-Control", "no-store");
        response.setHeader(
          "Content-Disposition",
          `attachment; filename="${filename}"`,
        );
        if (typeof response.flushHeaders === "function") response.flushHeaders();
      };
      const firstChunk = new Promise((resolve) => {
        child.stdout.once("data", (chunk) => {
          sendDownloadHeaders();
          response.write(chunk);
          child.stdout.pipe(response, { end: false });
          resolve(true);
        });
        child.stdout.once("end", () => resolve(false));
      });

      const gotFirstChunk = await Promise.race([
        firstChunk,
        closed.then(() => false),
      ]);
      if (!gotFirstChunk) {
        const { code, signal } = await closed;
        if (response.destroyed) return;
        throw new Error(
          stderr.trim() ||
            `ffmpeg exited with status ${code ?? signal ?? "unknown"} before producing audio.`,
        );
      }

      await stdoutEnded;
      const { code, signal } = await closed;
      if (response.destroyed) return;
      if (code !== 0) {
        throw new Error(
          stderr.trim() || `ffmpeg exited with status ${code ?? signal ?? "unknown"}.`,
        );
      }
      settled = true;
      cleanup();
      response.end();
    } catch (error) {
      fail(error);
    } finally {
      if (response.writableEnded || response.destroyed) cleanup();
    }
  })();
});

registerAiDjRoutes(app);
registerEventsRoutes(app);
registerYouTubeAuthRoutes(app);
const tasteStore = createTasteStore();
registerTasteRoutes(app, { store: tasteStore });
registerRoomsRoutes(app);
app.use("/api", (_request, _response, next) => {
  next(createAudioError("INVALID_REQUEST"));
});
app.use(audioErrorMiddleware);

void ensureCookiesFile()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "yt-dlp bootstrap failed.",
    );
  })
  .finally(async () => {
    await probeYtDlpVersion();

    const server = app.listen(port, host, () => {
      console.info(`MiJo audio API listening on http://${host}:${port}`);
    });

    let shuttingDown = false;
    const shutdown = (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.info(`[shutdown] ${signal} received; closing HTTP server.`);
      for (const child of activeChildren) {
        try {
          child.kill("SIGTERM");
        } catch {
          // The child may already have exited.
        }
      }
      server.close(() => {
        console.info("[shutdown] HTTP server closed.");
        process.exit(0);
      });
      setTimeout(() => {
        console.warn("[shutdown] forced exit after 10s drain timeout.");
        process.exit(1);
      }, 10_000).unref();
    };

    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));
  });
