"use client";

import type { MusicEngine, MusicSnapshot } from "../lib/audio/AudioEngine";
import OptimizerPanel from "./OptimizerPanel";

export default function SoundView({
  engine,
  snapshot,
  onChange,
}: {
  engine: MusicEngine | null;
  snapshot: MusicSnapshot | null;
  onChange: () => void;
}) {
  if (!engine || !snapshot) {
    return (
      <section className="sound-view" aria-label="Sound settings">
        <p className="sound-empty">Starting audio engine…</p>
      </section>
    );
  }
  return (
    <section className="sound-view" aria-label="Sound settings">
      <header className="sound-head">
        <span className="eyebrow">TUNE YOUR SOUND</span>
        <h1>Sound</h1>
        <small>
          Presets, bass, treble, vocal, loudness, parametric EQ, and stereo
          width — applied live to everything playing.
        </small>
      </header>
      <OptimizerPanel engine={engine} snapshot={snapshot} onChange={onChange} />
    </section>
  );
}
