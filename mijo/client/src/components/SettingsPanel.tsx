"use client";

import {
  ArrowRight,
  Bot,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { LOUDNESS_LEVEL_ORDER } from "../lib/audio/AudioEngine";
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
}) {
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
