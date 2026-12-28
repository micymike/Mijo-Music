# MiJo Music

A personal Spotify-style streaming app: Home with Daily Mixes and recommendations, Search, playlists, Liked Songs, queue, and a persistent player bar with shuffle, repeat, and a full-screen Now Playing view. Audio comes from local files and YouTube search/streaming, tuned by a bass-to-treble optimizer. An integrated AI DJ assistant plays requested songs, applies optimizer presets, and turns prompts or ordered lists into staged sets you can play or save as playlists.

## Setup

Use Node.js 20.9 or newer. This repository already contains the `client` and `server` workspaces; run commands from the repository root rather than scaffolding another nested folder.

The audio API uses the `yt-dlp` command-line executable. On Windows, install it with:

```powershell
py -m pip install --upgrade yt-dlp
py -m yt_dlp --version
```

The server can run yt-dlp through Python even when its executable folder is not on `PATH`. If you installed a standalone executable, set `YT_DLP_PATH` to its full path. MP3 extraction also requires `ffmpeg` on `PATH`. Audio files are fetched only in response to a user search or load action; follow the source platform's terms and applicable copyright rules.

## Run

```powershell
# Run from the repository root.
npm install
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

Without a key, the route automatically falls back to a deterministic local planner so the UI still works. The endpoint accepts:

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

```powershell
npm run lint
npm run build
npm test
```

## Deployment: YouTube playback on cloud hosts

The client plays YouTube audio through `GET /api/stream/:videoId`. The server resolves a direct audio URL with `yt-dlp`, caches it in memory for up to 25 minutes (maximum 200 tracks), and proxies the native audio with HTTP byte ranges for progressive playback and seeking. Remote tracks play progressively through a reusable cross-origin `<audio preload="auto">` source; local files play through object URLs on the same element.

`POST /api/stream/prefetch` accepts `{ "videoId": "<YouTube ID>" }` and warms the URL cache without downloading audio bytes. The client pings `GET /api/health` on startup and prefetches the next ecosystem-queue track once playback passes halfway or has about 20 seconds remaining. Expired upstream URLs are evicted and resolved once more after a `403` or `410`.

On cloud/datacenter hosts (Render, Railway, VPS, etc.) YouTube may answer `yt-dlp` with `Sign in to confirm you're not a bot`. The backend logs whether cookies were passed and the exact `yt-dlp` stderr on extraction failures; bot-check failures are not retried in a tight loop.

## Deploying to the VPS (nginx + Docker + auto-deploy)

Deployment follows the Semestra backend pattern exactly: nginx terminates TLS on the host, `server/` runs as Docker Compose services (`web` + `api` bound to loopback only), and a systemd timer pulls `main` and rebuilds every 3 minutes.

Live target: `https://mijo.semestra.co.ke` on VPS `169.58.230.71`.

Layout: `server/docker-compose.yml` (web + api), `server/nginx/mijo.semestra.co.ke.conf` (HTTP vhost; certbot adds the TLS block), `server/deploy/` (`setup-vps.sh` one-time bootstrap, `deploy-pull.sh` auto-deploy, `publish-web.sh` client-only republish, `mijo-deploy-pull.service` / `.timer` systemd units, `.env.example`).

One-time setup (as root on the VPS):

1. Point the `mijo.semestra.co.ke` DNS A record at `169.58.230.71`.
2. Create the `micymike/mijo-music` repo on GitHub, push this tree, then `git clone https://github.com/micymike/mijo-music.git /root/mijo` on the VPS.
3. `cd /root/mijo/server`, `cp deploy/.env.example .env`, and fill it in: `APP_URL` (`https://mijo.semestra.co.ke`), `FRONTEND_URL` (same origin, for API CORS), `GEMINI_API_KEY` (recommended; the AI DJ falls back to the local planner without it), and `YOUTUBE_COOKIES_BASE64` (required on datacenter IPs — export your signed-in YouTube cookies in Netscape format, base64-encode the file, paste the single line).
4. `bash deploy/setup-vps.sh` — installs Docker/nginx/certbot, configures nginx, builds and starts the services, requests the TLS certificate, and enables the auto-deploy timer. If `.env` is missing it copies the template and stops so you can fill it in; re-run after editing.

Then every push to `main` deploys itself within ~3 minutes. Manual runs: `bash /root/mijo/server/deploy/publish-web.sh` (client only) or `systemctl start mijo-deploy-pull.service` (full redeploy). Logs: `docker compose logs -f` in `/root/mijo/server`, deploy log via `journalctl -u mijo-deploy-pull.service -f`, timer via `systemctl status mijo-deploy-pull.timer`.

Notes:

- `APP_URL` bakes into the web image at build time (`NEXT_PUBLIC_API_URL`), so changing it later requires rebuilding `web`.
- `/api/*` proxies to the API container and everything else to the Next.js server. There is deliberately no rate limiting on `/api/` — audio streams use HTTP range requests and a `429` mid-stream would surface as a playback pause.
- `.gitattributes` forces LF endings on the scripts and units; `setup-vps.sh` also re-applies the exec bit in case git did not preserve it.

Audio resolution prefers `ba[ext=m4a]/ba[ext=webm]/ba/b/best`. If yt-dlp reports `Requested format is not available`, the server retries that request once with `ba/b/best` and `--no-check-formats`; logs include the selector, resulting extension, and retry status.

If songs still fail on your host, the IP is being challenged. In order of reliability:

1. Provide signed-in YouTube cookies. Export a Netscape-format `cookies.txt` from a browser where you are logged in, Base64-encode it, and set `YOUTUBE_COOKIES_BASE64`. The server writes it to `/tmp/yt-cookies.txt` with mode `0600` at startup. Existing deployments can also use `YT_DLP_COOKIES_FILE` or `YT_DLP_COOKIES`.
2. Keep `yt-dlp` current. The server downloads the latest release at boot and the Docker image installs it at build time.
3. Make sure a JavaScript runtime is available. The Docker image uses Node 22 and sets `YT_DLP_JS_RUNTIME=node`.
4. If the whole IP range is blocked, move the API to a host with a residential/clean IP or route `yt-dlp` through a proxy.

For production, set `NEXT_PUBLIC_API_URL` to the public origin (for example `https://mijo.semestra.co.ke`). Browser API and audio-stream requests use that origin directly so installed PWAs do not depend on frontend rewrite routing. The backend must allow the frontend origin through `FRONTEND_URL` (Vercel origins are also allowed); trailing slashes are normalized automatically.

## Audio engine

`client/src/lib/audio/MusicEngine.ts` owns the single player: a reusable cross-origin `<audio preload="auto">` source for remote URLs, object URLs for local files, an optimizer stage, analyser, master gain, and limiter. `OptimizerEngine.ts` owns the mastering chain: 3-band multiband loudness compression (Linkwitz-Riley crossovers at 250Hz/4kHz, per-band glue plus makeup gain) first so compression never fights tone, then bass shelf plus sub-harmonic enhancement, a 60Hz kick-thump peak that follows the bass knob, treble shelf, and vocal presence peak, followed by a 3-band parametric trim (300Hz/1.2kHz/5kHz) and a mid/side stereo width stage. One-tap presets set the whole chain: flat, warm, club, vocal, and bright; any manual tweak marks the preset custom. `AudioEngine.ts` is the public export surface. React controls call these classes directly; transport UI state is sampled separately from the audio graph.

## Playback

The player bar stays mounted across every view, so playback continues while browsing. At natural track end the player advances by context: radio continues from the ranked ecosystem queue (manual queue first), playlists and Liked Songs advance by index with shuffle and repeat honored, and AI-ordered sets finish in order before radio resumes. Repeat-one replays the current track; Previous restarts the track when past three seconds. Recommendations favor the seed artist, filter duplicate and played tracks, and refill as needed. The Now Playing optimizer strip offers one-tap presets plus bass, treble, vocal, and loudness controls; manual tweaks mark the preset as custom. Search runs through `GET /api/search?q=...`, and tracks link to `GET /api/download?id=<videoId>` for an MP3 attachment. MP3 extraction requires both `yt-dlp` and `ffmpeg` on the server `PATH`.

## Recommendations (MiJo algorithm)

Every play updates a local taste vector: genre affinities plus per-artist scores capped at the 40 strongest (`client/src/utils/tasteProfile.ts`). `client/src/utils/mijoAlgorithm.ts` scores candidates from genre taste, artist affinity, liked artists, and an optional seed-genre boost, penalizes reaction-style titles, then picks diversely with a cap on repeats per artist. Home serves the results as Daily Mixes (one per top genre), a Recommended For You shelf that excludes played tracks, and a Top Artists row. Liked Songs persist in `localStorage` through `client/src/utils/library.ts` and feed both the algorithm and the AI DJ prompt's top-artist list.

## Sound settings

Settings → Music playback mirrors Spotify-style output controls: volume normalization across tracks (off, quiet, normal, loud loudness levels in the optimizer) and smooth transitions (a 3-second fade-out plus a short fade-in on the music engine). Choices persist in `localStorage` and apply on boot and immediately.
