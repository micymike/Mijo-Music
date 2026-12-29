# MiJo Music

A personal Spotify-style streaming app: Home with Daily Mixes and recommendations, Search, playlists, Liked Songs, queue, and a persistent player bar with shuffle, repeat, and a full-screen Now Playing view. Audio comes from local files and YouTube search/streaming, tuned by a bass-to-treble optimizer. An integrated AI DJ assistant plays requested songs, applies optimizer presets, and turns prompts or ordered lists into staged sets you can play or save as playlists.

## Setup

Use Node.js 22 or newer (the test runner uses `--experimental-strip-types`, and the Docker images pin Node 22). This repository already contains the `client` and `server` workspaces; run commands from the repository root rather than scaffolding another nested folder.

The audio API uses the `yt-dlp` command-line executable. On Windows, install it with:

```powershell
py -m pip install --upgrade yt-dlp
py -m yt_dlp --version
```

The server can run yt-dlp through Python even when its executable folder is not on `PATH`. If you installed a standalone executable, set `YT_DLP_PATH` to its full path. MP3 extraction also requires `ffmpeg` on `PATH`. Audio files are fetched only in response to a user search or load action; follow the source platform's terms and applicable copyright rules.

## Run

```bash
# Run from the repository root.
npm ci
npm run dev
```

The Next.js app runs at `http://localhost:3000`; the Express API runs at `http://localhost:5000`. Set `FRONTEND_URL` for a non-localhost client origin and `PORT` if needed; update `NEXT_PUBLIC_API_URL` in the client if the API host or port changes.

### AI DJ (Gemini)

`POST /api/ai-dj` uses Gemini structured outputs when `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) is set. Export it in the shell that starts the server:

```powershell
$env:GEMINI_API_KEY = "your-api-key"
$env:GEMINI_MODEL = "gemini-2.5-flash" # optional
npm run dev
```

Without a key, the route automatically falls back to a deterministic local planner so the UI still works.

If no Gemini key is set but Azure OpenAI is configured (`AZURE_OPENAI_API_KEY` + `AZURE_OPENAI_BASE_URL` + `AZURE_OPENAI_DEPLOYMENT`, with `AZURE_API_KEY` / `AZURE_BASE_URL` / `AZURE_MODEL` accepted as aliases — the naming the kids-semestra backend uses), the AI DJ calls that deployment instead (chat completions, JSON-object response mode, same normalization and local-planner fallback). Production currently borrows the kids-semestra Azure values (sasapay-ai resource, `DeepSeek-V4-Flash` deployment) via the VPS `.env` only — never committed. Note the shared-key caveats: rotating the Semestra Azure key requires updating MiJo's `.env` too, and MiJo's per-IP rate limit (10/min on `/api/ai-dj`) is what protects that shared quota from abuse. The endpoint accepts:

```json
{
  "message": "play Alone by Alan Walker with the club optimizer",
  "orderedTracks": ["Alone - Alan Walker", "Levels - Avicii"],
  "includeBridges": true,
  "workflow": "vibe"
}
```

`workflow` is optional (`"vibe"` or `"setlist"`); supplying `orderedTracks` forces the `high_vibe_set` workflow. The response is a structured action:

- `{ "action": { "type": "play_request", "query", "optimizer" }, "reply": "..." }`
- `{ "action": { "type": "high_vibe_set", "title", "vibe", "steps": [{ "order", "track", "stage", "energy", "vibe", "tip", "transition", "optimizer", "bridge", "followUp" }] }, "reply": "..." }`

`optimizer` is one of `flat`, `warm`, `club`, `vocal`, or `bright`, matching the client's optimizer presets.

When an ordered list is supplied, the server enforces the exact input order and one step per track even if the model returns something different. MiJo starts listening for its wake word when the app loads; allow microphone access in the browser. Wake-word listening works while this app is open, not as a system-wide assistant when the tab is closed or in the background.

To check the project:

```bash
npm run lint   # client ESLint
npm test       # client + server unit suites
NEXT_PUBLIC_API_URL=https://mijo.semestra.co.ke npm run build
# Production builds fail fast when NEXT_PUBLIC_API_URL is missing.
# `build` also syntax-checks every server module.
```

## Deployment: YouTube playback on cloud hosts

The client plays YouTube audio through `GET /api/stream/:videoId`. The server resolves a direct audio URL with `yt-dlp`, caches it in memory for up to 25 minutes (maximum 200 tracks), and proxies the native audio with HTTP byte ranges for progressive playback and seeking. Remote tracks play progressively through a reusable cross-origin `<audio preload="auto">` source; local files play through object URLs on the same element.

`POST /api/stream/prefetch` accepts `{ "videoId": "<YouTube ID>" }` and warms the URL cache without downloading audio bytes. The client pings `GET /api/health` on startup and prefetches the next ecosystem-queue track once playback passes halfway or has about 20 seconds remaining. Expired upstream URLs are evicted and resolved once more after a `403` or `410`.

On cloud/datacenter hosts (Render, Railway, VPS, etc.) YouTube may answer `yt-dlp` with `Sign in to confirm you're not a bot`. The backend logs whether cookies were passed and the exact `yt-dlp` stderr on extraction failures; bot-check failures are not retried in a tight loop.

## Deploying to the VPS (nginx + Docker + auto-deploy)

Deployment follows the Semestra backend pattern exactly: nginx terminates TLS on the host, `server/` runs as Docker Compose services (`web` + `api` bound to loopback only), and a systemd timer pulls `main` and rebuilds every 3 minutes.

Live target: `https://mijo.semestra.co.ke` on VPS `173.249.6.219`.

Layout: `server/docker-compose.yml` (web + api), `server/nginx/mijo.semestra.co.ke.conf` (HTTP vhost; certbot adds the TLS block), `server/deploy/` (`setup-vps.sh` one-time bootstrap, `deploy-pull.sh` auto-deploy, `publish-web.sh` client-only republish, `mijo-deploy-pull.service` / `.timer` systemd units, `.env.example`).

One-time setup (as root on the VPS):

1. Point the `mijo.semestra.co.ke` DNS A record at `173.249.6.219`.
2. Push `main` to `micymike/Mijo-Music` (this repo's root is the app root — `client/`, `server/`, `desktop/` live at the top level). On the VPS, generate a repo-scoped read-only deploy key (`ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519_mijo_ro -N ""`), add the **public** key under the repo's Settings → Deploy keys with write access **unchecked**, then `git clone git@github.com:micymike/Mijo-Music.git /root/mijo`. Never put an account-wide SSH key on the server.
3. `cd /root/mijo/server`, `cp deploy/.env.example .env`, and fill it in: `APP_URL` (`https://mijo.semestra.co.ke`), `FRONTEND_URL` (same origin, for API CORS), `GEMINI_API_KEY` (recommended; the AI DJ falls back to the local planner without it), and `YOUTUBE_COOKIES_BASE64` (required on datacenter IPs — export cookies from a dedicated burner YouTube account, never your main account, in Netscape format, base64-encode the file, paste the single line).
4. `bash deploy/setup-vps.sh` — installs Docker/nginx/certbot, configures nginx, builds and starts the services, requests the TLS certificate, and enables the auto-deploy timer. If `.env` is missing it copies the template and stops so you can fill it in; re-run after editing.

Then every push to `main` deploys itself within ~3 minutes. Manual runs: `bash /root/mijo/server/deploy/publish-web.sh` (client only) or `systemctl start mijo-deploy-pull.service` (full redeploy). Logs: `docker compose logs -f` in `/root/mijo/server`, deploy log via `journalctl -u mijo-deploy-pull.service -f`, timer via `systemctl status mijo-deploy-pull.timer`.

Notes:

- `APP_URL` bakes into the web image at build time (`NEXT_PUBLIC_API_URL`), so changing it later requires rebuilding `web`.
- The installed nginx vhost is edited in place by certbot (TLS block). `publish-web.sh` deliberately never overwrites it on deploy — it only syncs the upstream port — because a wholesale copy would delete the 443 block on every auto-deploy. Re-run `setup-vps.sh` after structural nginx changes in the repo.
- `/api/*` proxies to the API container and everything else to the Next.js server. Expensive endpoints (`/api/search`, `/api/ai-dj`, `/api/download`, `/api/stream/prefetch`) are rate-limited per IP at both nginx (`limit_req` zones) and the API (`server/src/rateLimiter.js`). Stream range requests keep a generous ceiling because seeking legitimately bursts. The yt-dlp queue is bounded (50 waiting, 15s queue timeout) and MP3 transcodes are capped at 2 concurrent `ffmpeg` processes.
- `.gitattributes` forces LF endings on the scripts and units; `setup-vps.sh` also re-applies the exec bit in case git did not preserve it.

Audio resolution prefers `ba[ext=m4a]/ba[ext=webm]/ba/b/best`. If googlevideo rejects a resolved URL on fetch (403/410 — some player-client URLs resolve but are refused on fetch), the server re-resolves once with the fallback player client (`default`, overridable via `YT_DLP_STREAM_FALLBACK_CLIENTS`) and retries, for both streaming and MP3 downloads. Upstream fetches always use one fixed browser User-Agent, because signed URLs are rejected for arbitrary client UAs. If yt-dlp reports `Requested format is not available`, the server retries that request once with `ba/b/best` and `--no-check-formats`; logs include the selector, resulting extension, and retry status.

If songs still fail on your host, the IP is being challenged. In order of reliability:

1. Provide signed-in YouTube cookies from a dedicated burner account. Export a Netscape-format `cookies.txt` from a browser where that account is logged in, Base64-encode it, and set `YOUTUBE_COOKIES_BASE64`. The server writes it to `/tmp/yt-cookies.txt` with mode `0600` at startup. Existing deployments can also use `YT_DLP_COOKIES_FILE` or `YT_DLP_COOKIES`.
2. Keep `yt-dlp` current **deliberately**: the Docker image pins an exact version (`YT_DLP_VERSION` build arg in `server/Dockerfile`) so deploys are reproducible. Bump it on purpose and run the live smoke test.
3. Make sure a JavaScript runtime is available — the Docker image installs a pinned Deno binary and sets `YT_DLP_JS_RUNTIME=deno`.
4. If the whole IP range is blocked, move the API to a host with a residential/clean IP or route `yt-dlp` through a proxy.

For production, set `NEXT_PUBLIC_API_URL` to the public origin (for example `https://mijo.semestra.co.ke`). Browser API and audio-stream requests use that origin directly so installed PWAs do not depend on frontend rewrite routing. The backend must allow the frontend origin through `FRONTEND_URL` (Vercel origins are also allowed); trailing slashes are normalized automatically.

## Production checklist & operations

Before announcing prod, all of these must be green (CI runs the first three):

- [ ] `npm ci && npm run lint && npm test && NEXT_PUBLIC_API_URL=https://mijo.semestra.co.ke npm run build` from a clean tree
- [ ] Both Docker images build (CI builds them)
- [ ] Live smoke test on the VPS: homepage loads, a real search succeeds, playback starts **and seeking works** (range requests), an MP3 download completes, AI DJ answers with and without `GEMINI_API_KEY`, and the PWA installs on mobile Chrome/Safari

Operations:

- **Health vs readiness:** `GET /api/health` always returns 200 (liveness for Docker) with `status: "ok" | "degraded"`, `ytDlpVersion`, `cookiesConfigured`, and `uptimeSeconds`. `GET /api/status` answers from a cached startup probe and returns 503 when yt-dlp is unavailable. Point uptime alerting at the health `status` field, not just the HTTP code.
- **Usage analytics:** the client beacons first-party events (`app_open`, `search`, `play`, `download`, `ai_dj`) with a random per-browser client id from `localStorage` — no third-party analytics, no tracking cookies, no IP addresses stored. The API rate-limits the ingest (120/min/IP) and appends to a JSONL log (`EVENTS_FILE`; in Docker that's the `mijo-data` volume at `/data/events.jsonl` — archive/rotate it manually as it grows). With `ADMIN_TOKEN` set on the server, usage is one command:
  `curl -H "Authorization: Bearer <ADMIN_TOKEN>" https://mijo.semestra.co.ke/api/admin/stats`
  which returns totals, unique listeners, per-day breakdown (30 days), top tracks, and top searches. Without a token the endpoint stays disabled (503).
- **Taste sync (small database):** taste profiles are also stored server-side in SQLite (`TASTE_DB_FILE`, default `/data/mijo.db` in the `mijo-data` volume; in-memory fallback if `node:sqlite` is unavailable). Identity is the same anonymous per-browser client id as analytics — no accounts. A fresh browser with no local profile adopts the server copy; afterwards the local profile is authoritative and syncs debounced on every change (`GET/POST /api/taste/:clientId`, rate-limited).
- **Listen together:** open a track, tap the people button in the player bar to create a room, and share the invite link (`/?room=CODE`). Guests land in sync (host commands play/pause/seek/track broadcast over SSE, position derived from server timestamps, drift corrected every 5s). Only the host controls playback; the host leaving closes the room. Rooms are ephemeral (in-memory, 4h idle expiry) — the *taste* database above is the persistent part.
- **Cookies expire.** When extraction starts failing with bot-check errors, export fresh cookies from the burner account, update `YOUTUBE_COOKIES_BASE64` in `server/.env`, and restart the API (`docker compose up -d api` in `/root/mijo/server`).
- **Pinned CLIs:** `yt-dlp` and Deno versions are pinned in `server/Dockerfile`. Bump them deliberately, one at a time, with the live smoke test above. Do not reintroduce `--no-cache` deploys.
- **Rollback:** stop the timer (`systemctl stop mijo-deploy.timer`), `git -C /root/mijo reset --hard <previous-sha>`, then `systemctl start mijo-deploy-pull.service`. The VPS checkout is disposable — never edit tracked files on the server.
- **Data:** libraries, playlists, and the taste profile live in browser `localStorage` only — there are no accounts and no sync, by design. Clearing site data loses them.
- **Usage scope:** MiJo is built for personal use. YouTube extraction and MP3 downloading implicate the platform's terms and rights holders' copyrights; do not launch this as a public/commercial service without a licensed catalog and legal review.

## Audio engine

`client/src/lib/audio/MusicEngine.ts` owns the single player: a reusable cross-origin `<audio preload="auto">` source for remote URLs, object URLs for local files, an optimizer stage, analyser, master gain, and limiter. `OptimizerEngine.ts` owns the mastering chain: 3-band multiband loudness compression (Linkwitz-Riley crossovers at 250Hz/4kHz, per-band glue plus makeup gain) first so compression never fights tone, then bass shelf plus sub-harmonic enhancement, a 60Hz kick-thump peak that follows the bass knob, treble shelf, and vocal presence peak, followed by a 3-band parametric trim (300Hz/1.2kHz/5kHz) and a mid/side stereo width stage. One-tap presets set the whole chain: flat, warm, club, vocal, and bright; any manual tweak marks the preset custom. `AudioEngine.ts` is the public export surface. React controls call these classes directly; transport UI state is sampled separately from the audio graph.

## Playback

The player bar stays mounted across every view, so playback continues while browsing. At natural track end the player advances by context: radio continues from the ranked ecosystem queue (manual queue first), playlists and Liked Songs advance by index with shuffle and repeat honored, and AI-ordered sets finish in order before radio resumes. Repeat-one replays the current track; Previous restarts the track when past three seconds. Recommendations favor the seed artist, filter duplicate and played tracks, and refill as needed. The Now Playing optimizer strip offers one-tap presets plus bass, treble, vocal, and loudness controls; manual tweaks mark the preset as custom. Search runs through `GET /api/search?q=...`, and tracks link to `GET /api/download?id=<videoId>` for an MP3 attachment. MP3 extraction requires both `yt-dlp` and `ffmpeg` on the server `PATH`.

## Recommendations (MiJo algorithm)

Every play updates a local taste vector: genre affinities plus per-artist scores capped at the 40 strongest (`client/src/utils/tasteProfile.ts`). `client/src/utils/mijoAlgorithm.ts` scores candidates from genre taste, artist affinity, liked artists, and an optional seed-genre boost, penalizes reaction-style titles, then picks diversely with a cap on repeats per artist. Home serves the results as Daily Mixes (one per top genre), a Recommended For You shelf that excludes played tracks, and a Top Artists row. Liked Songs persist in `localStorage` through `client/src/utils/library.ts` and feed both the algorithm and the AI DJ prompt's top-artist list.

## Importing your taste (YouTube / Spotify)

Settings → **Import music taste** accepts YouTube Takeout JSON
(`watch-history.json`, `liked-videos.json`) and Spotify Extended Streaming
History (`Streaming_History_Audio_*.json`). Files are parsed in the browser;
the import seeds genre/artist affinities (up to 2,000 most recent plays) and
builds an "Import — …" playlist with up to 50 resolved tracks.

**Connect Spotify** (one-click login) uses OAuth PKCE with a public client
(no secret stored): create an app at developer.spotify.com, register the
redirect URI `https://mijo.semestra.co.ke/spotify/callback`, set
`SPOTIFY_CLIENT_ID` in `server/.env`, and rebuild `web`. The access token is
used once to fetch liked + top + recently-played tracks, then discarded —
nothing long-lived is stored. **Connect YouTube** uses Google OAuth (PKCE in
the browser, code exchange server-side via `POST /api/youtube/token` so the
client secret never ships to the browser; the access token is used once and
discarded). The YouTube Data API has **no watch-history endpoint**, so login
imports what the API exposes: **Liked videos** (the `UU…` playlist, 1 quota
unit per 50 items) and **subscriptions** (seeded as artist affinities).
Setup: Google Cloud project → enable YouTube Data API v3 → OAuth consent
screen (External; add yourself as a test user while unverified — apps over
100 users need Google verification) → OAuth web client with redirect URI
`https://mijo.semestra.co.ke/youtube/callback` → set `GOOGLE_CLIENT_ID` +
`GOOGLE_CLIENT_SECRET` in `server/.env` and rebuild `web`. Full watch
history still comes from the Takeout file import above.

## Sound settings

Settings → Music playback mirrors Spotify-style output controls: volume normalization across tracks (off, quiet, normal, loud loudness levels in the optimizer) and smooth transitions (a 3-second fade-out plus a short fade-in on the music engine). Choices persist in `localStorage` and apply on boot and immediately.
