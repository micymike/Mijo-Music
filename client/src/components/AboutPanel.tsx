"use client";

import {
  ArrowRight,
  AudioLines,
  Bot,
  Download,
  Headphones,
  House,
  ListMusic,
  Radio,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

export default function AboutPanel({
  onOpenHome,
  onOpenBot,
}: {
  onOpenHome: () => void;
  onOpenBot: () => void;
}) {
  return (
    <section className="app-info-page" aria-label="About MiJo Music">
      <header className="app-info-head">
        <span className="eyebrow">ABOUT</span>
        <h1>MiJo Music</h1>
        <p>
          A personal music streaming app with a live YouTube catalog,
          smart recommendations, and a bass-to-treble audio optimizer.
        </p>
      </header>

      <div className="app-info-hero">
        <span className="app-info-hero-mark">
          <AudioLines size={38} />
        </span>
        <div>
          <b>Feel the Beat</b>
          <span>Mix · Play · Enjoy</span>
        </div>
        <span className="app-info-version">v1.0</span>
      </div>

      <div className="app-info-grid">
        <article className="app-info-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <Headphones size={20} />
            </span>
            <div>
              <b>Audio optimizer</b>
              <small>BASS · TREBLE · VOICE · NORMALIZE</small>
            </div>
          </div>
          <p>
            One-tap presets plus bass shape, treble, vocal, and
            Spotify-style loudness normalization controls for a tuned
            listening room.
          </p>
        </article>

        <article className="app-info-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <Bot size={20} />
            </span>
            <div>
              <b>MiJo</b>
              <small>VOICE + SETLIST DIRECTOR</small>
            </div>
          </div>
          <p>
            Ask for songs by voice or text, tune the vibe, or turn an ordered
            song list into a staged high-energy set.
          </p>
        </article>

        <article className="app-info-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <Radio size={20} />
            </span>
            <div>
              <b>Live catalog</b>
              <small>YOUTUBE + YT-DLP</small>
            </div>
          </div>
          <p>
            Search, stream, and download tracks through the local API. Genre
            shelves and Trending Now stay fresh from live results.
          </p>
        </article>

        <article className="app-info-card">
          <div className="app-info-card-head">
            <span className="app-info-icon">
              <ListMusic size={20} />
            </span>
            <div>
              <b>Ecosystem queue</b>
              <small>TASTE-AWARE AUTOPLAY</small>
            </div>
          </div>
          <p>
            Queue tracks manually or let MiJo build an artist ecosystem that
            keeps playing after the current track ends.
          </p>
        </article>
      </div>

      <div className="app-info-footer">
        <span>
          <ShieldCheck size={13} /> Your library and taste profile stay in
          this browser. Audio, lyrics, and AI DJ requests go to the MiJo API.
        </span>
        <div className="app-info-actions">
          <button
            type="button"
            className="app-info-button"
            onClick={onOpenHome}
          >
            <House size={13} /> Back to Home
          </button>
          <button
            type="button"
            className="app-info-button primary"
            onClick={onOpenBot}
          >
            <Sparkles size={13} /> Open MiJo <ArrowRight size={13} />
          </button>
        </div>
      </div>

      <p className="app-info-legal">
        <Download size={11} /> Downloads are provided by the MiJo audio API.
        Respect the rights of the original artists. When voice control is on,
        your browser&apos;s speech service processes microphone audio to
        recognize requests.
      </p>
      <div className="app-info-actions desktop-download-action">
        <a
          className="app-info-button primary"
          href="https://github.com/micymike/Mijo-Music/releases"
          target="_blank"
          rel="noreferrer"
        >
          <Download size={13} /> Download Desktop App
        </a>
      </div>
    </section>
  );
}
