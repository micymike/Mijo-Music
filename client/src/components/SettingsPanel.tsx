"use client";

import { useRef, useState, type ChangeEvent } from "react";

import {
  ArrowRight,
  Bot,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  LogIn,
  Trash2,
  Upload,
} from "lucide-react";
import { LOUDNESS_LEVEL_ORDER } from "../lib/audio/AudioEngine";
import type { ImportSummary } from "../lib/importHistory";
import { spotifyClientId, startSpotifyConnect } from "../lib/spotify";
import { googleClientId, startYouTubeConnect } from "../lib/youtube";
import type { PlaybackSettings } from "../utils/playbackSettings";

export default function SettingsPanel({
  botActivated,
  onActivateBot,
  onDeactivateBot,
  onOpenBot,
  selectedGenres,
  onEditTaste,
  historyCount,
  onClearHistory,
  theme,
  onThemeChange,
  playback,
  onPlaybackChange,
  onImportFiles,
  importStatus,
  onImportPlaylistUrl,
  onImportSongList,
}: {
  botActivated: boolean;
  onActivateBot: () => void;
  onDeactivateBot: () => void;
  onOpenBot: () => void;
  selectedGenres: number;
  onEditTaste: () => void;
  historyCount: number;
  onClearHistory: () => void;
  theme: "light" | "dark";
  onThemeChange: (theme: "light" | "dark") => void;
  playback: PlaybackSettings;
  onPlaybackChange: (settings: PlaybackSettings) => void;
  onImportFiles: (files: File[]) => Promise<ImportSummary>;
  importStatus: string;
  onImportPlaylistUrl: (url: string) => Promise<ImportSummary>;
  onImportSongList: (text: string) => Promise<ImportSummary>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const spotifyEnabled = Boolean(spotifyClientId());
  const googleEnabled = Boolean(googleClientId());
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [songListText, setSongListText] = useState("");
  const runImport = async (run: () => Promise<ImportSummary>) => {
    setBusy(true);
    setError("");
    setSummary("");
    try {
      const result = await run();
      setSummary(
        `Imported ${result.plays} plays (${result.artists} artists) from ${result.sourceLabel}.${result.playlistName ? ` Playlist "${result.playlistName}" created with ${result.playlistTracks} tracks.` : ""}`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Import failed. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  const handleImportFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    await runImport(() => onImportFiles(files));
  };
  return (
    <section className="app-info-page" aria-label="Settings">
      <header className="app-info-head">
        <span className="eyebrow">SYSTEM CONTROL</span>
        <h1>Settings</h1>
        <p>
          Manage MiJo activation, your taste profile, and listening data.
        </p>
      </header>

      <div className="app-info-grid">
        <article className="app-info-card theme-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              {theme === "light" ? <Sun size={20} /> : <Moon size={20} />}
            </span>
            <div>
              <b>Appearance</b>
              <small>{theme.toUpperCase()} THEME</small>
            </div>
          </div>
          <p>Choose the interface theme. Your preference is saved on this device.</p>
          <div className="theme-options" role="group" aria-label="App theme">
            <button
              type="button"
              className={theme === "light" ? "selected" : ""}
              aria-pressed={theme === "light"}
              onClick={() => onThemeChange("light")}
            >
              <Sun size={14} /> Light
            </button>
            <button
              type="button"
              className={theme === "dark" ? "selected" : ""}
              aria-pressed={theme === "dark"}
              onClick={() => onThemeChange("dark")}
            >
              <Moon size={14} /> Dark
            </button>
          </div>
        </article>

        <article className="app-info-card app-info-card-accent">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <Bot size={20} />
            </span>
            <div>
              <b>MiJo</b>
              <small className={botActivated ? "status-on" : "status-off"}>
                {botActivated ? "ACTIVATED" : "NOT ACTIVATED"}
              </small>
            </div>
          </div>
          <p>
            MiJo plays requested songs, tunes optimizer presets and vibes, and turns an
            ordered DJ list into a high-vibe set. Deactivating locks the chat
            and setlist builder until you activate again.
          </p>
          <div className="app-info-actions">
            {botActivated ? (
              <button
                type="button"
                className="app-info-button danger"
                onClick={onDeactivateBot}
              >
                <RotateCcw size={13} /> Reset &amp; Deactivate
              </button>
            ) : (
              <button
                type="button"
                className="app-info-button primary"
                onClick={onActivateBot}
              >
                <Sparkles size={13} /> Activate MiJo
              </button>
            )}
            <button
              type="button"
              className="app-info-button"
              onClick={onOpenBot}
            >
              Open Bot <ArrowRight size={13} />
            </button>
          </div>
        </article>

        <article className="app-info-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <SlidersHorizontal size={20} />
            </span>
            <div>
              <b>Taste profile</b>
              <small>{selectedGenres} GENRES TUNED</small>
            </div>
          </div>
          <p>
            Your selected genres and repeat plays shape Trending Now and the
            ecosystem queue. You need at least three genres for a personalised
            mix.
          </p>
          <div className="app-info-actions">
            <button
              type="button"
              className="app-info-button"
              onClick={onEditTaste}
            >
              Edit taste profile <ArrowRight size={13} />
            </button>
          </div>
        </article>

        <article className="app-info-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <Upload size={20} />
            </span>
            <div>
              <b>Import music taste</b>
              <small>YOUTUBE · SPOTIFY</small>
            </div>
          </div>
          <p>
            Seed your taste profile from your YouTube or Spotify listening
            history and get an import playlist. Files are parsed in your
            browser — nothing is uploaded except track searches to resolve
            the playlist.
          </p>
          <p>
            <b>YouTube:</b> takeout.google.com → YouTube and YouTube Music →
            watch-history / liked-videos JSON. <b>Spotify:</b> Settings →
            Privacy → Download your data → Extended streaming history, then
            choose the Streaming_History_Audio_*.json files.
          </p>
          <div className="app-info-actions">
            <button
              type="button"
              className="app-info-button primary"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <Upload size={13} /> {busy ? "Importing…" : "Choose history files"}
            </button>
            {spotifyEnabled ? (
              <button
                type="button"
                className="app-info-button"
                disabled={busy}
                onClick={() =>
                  void startSpotifyConnect().catch((reason) =>
                    setError(
                      reason instanceof Error
                        ? reason.message
                        : "Could not start Spotify connect.",
                    ),
                  )
                }
              >
                <LogIn size={13} /> Connect Spotify
              </button>
            ) : (
              <p>
                One-click Spotify connect activates once the server owner adds
                a Spotify / YouTube client ID on the server.
              </p>
            )}
            {googleEnabled && (
              <button
                type="button"
                className="app-info-button"
                disabled={busy}
                onClick={() =>
                  void startYouTubeConnect().catch((reason) =>
                    setError(
                      reason instanceof Error
                        ? reason.message
                        : "Could not start YouTube connect.",
                    ),
                  )
                }
              >
                <LogIn size={13} /> Connect YouTube
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            multiple
            hidden
            onChange={handleImportFiles}
          />
          <div className="import-link-row">
            <input
              className="import-link-input"
              type="url"
              inputMode="url"
              placeholder="Paste a public YouTube playlist link…"
              value={playlistUrl}
              onChange={(event) => setPlaylistUrl(event.target.value)}
              aria-label="YouTube playlist URL"
            />
            <button
              type="button"
              className="app-info-button"
              disabled={busy || !playlistUrl.trim()}
              onClick={() =>
                void runImport(() => onImportPlaylistUrl(playlistUrl.trim()))
              }
            >
              Import playlist link
            </button>
          </div>
          <textarea
            className="import-list-input"
            placeholder={"One song per line, e.g.:\nAlan Walker - Alone\nWizkid - Essence"}
            value={songListText}
            onChange={(event) => setSongListText(event.target.value)}
            aria-label="Song list, one per line"
          />
          <div className="app-info-actions">
            <button
              type="button"
              className="app-info-button"
              disabled={busy || !songListText.trim()}
              onClick={() => void runImport(() => onImportSongList(songListText))}
            >
              Create playlist from list
            </button>
          </div>
          {importStatus && <p>{importStatus}</p>}
          {summary && <p>{summary}</p>}
          {error && <p role="alert">{error}</p>}
        </article>

        <article className="app-info-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <Trash2 size={20} />
            </span>
            <div>
              <b>Recently played</b>
              <small>{historyCount} TRACKS SAVED</small>
            </div>
          </div>
          <p>
            Clear the local listening history used by the Home panel. This does
            not delete your taste profile.
          </p>
          <div className="app-info-actions">
            <button
              type="button"
              className="app-info-button danger"
              onClick={onClearHistory}
              disabled={historyCount === 0}
            >
              <Trash2 size={13} /> Clear history
            </button>
          </div>
        </article>

        <article className="app-info-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <SlidersHorizontal size={20} />
            </span>
            <div>
              <b>Music playback</b>
              <small>LOUDNESS · TRANSITIONS</small>
            </div>
          </div>
          <p>
            Normalize volume across tracks and fade smoothly between them.
            Applies on boot and immediately.
          </p>
          <div className="theme-options" role="group" aria-label="Normalize volume level">
            {LOUDNESS_LEVEL_ORDER.map((level) => (
              <button
                key={level}
                type="button"
                className={playback.normalize === level ? "selected" : ""}
                aria-pressed={playback.normalize === level}
                onClick={() => onPlaybackChange({ ...playback, normalize: level })}
              >
                {level.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="app-info-actions">
            <button
              type="button"
              className={`app-info-button ${playback.smoothTransitions ? "primary" : ""}`}
              aria-pressed={playback.smoothTransitions}
              onClick={() =>
                onPlaybackChange({
                  ...playback,
                  smoothTransitions: !playback.smoothTransitions,
                })
              }
            >
              Smooth transitions: {playback.smoothTransitions ? "ON" : "OFF"}
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}
