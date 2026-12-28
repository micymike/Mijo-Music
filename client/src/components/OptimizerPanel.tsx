"use client";

import { Radio, SlidersHorizontal } from "lucide-react";
import {
  LOUDNESS_LEVEL_ORDER,
  OPTIMIZER_PRESET_ORDER,
  OPTIMIZER_PRESETS,
  type MusicEngine,
  type MusicSnapshot,
  type OptimizerEqBand,
} from "../lib/audio/AudioEngine";

export default function OptimizerPanel({
  engine,
  snapshot,
  onChange,
}: {
  engine: MusicEngine;
  snapshot: MusicSnapshot;
  onChange: () => void;
}) {
  const optimizer = snapshot.optimizer;
  const presetLabel =
    optimizer.preset === "custom"
      ? "CUSTOM"
      : (OPTIMIZER_PRESETS[optimizer.preset]?.shortLabel ?? "FLAT");

  const setOptimizerLevel = (update: "bass" | "treble", value: number) => {
    if (update === "bass") engine.setOptimizerBass(value);
    else engine.setOptimizerTreble(value);
    onChange();
  };

  const setOptimizerPreset = (preset: (typeof OPTIMIZER_PRESET_ORDER)[number]) => {
    engine.setOptimizerPreset(preset);
    onChange();
  };

  const toggleOptimizerVocal = () => {
    engine.setOptimizerVocal(!optimizer.vocal);
    onChange();
  };

  const cycleLoudnessLevel = () => {
    const order = LOUDNESS_LEVEL_ORDER;
    const next = order[(order.indexOf(optimizer.loudness) + 1) % order.length] ?? "off";
    engine.setOptimizerLoudnessLevel(next);
    onChange();
  };

  const setEqBand = (band: OptimizerEqBand, db: number) => {
    engine.setOptimizerEqBand(band, db);
    onChange();
  };

  const setWidth = (value: number) => {
    engine.setOptimizerWidth(value);
    onChange();
  };

  const formatDb = (db: number) =>
    `${db > 0 ? "+" : ""}${db.toFixed(1)} dB`;

  return (
    <>
      <div className="optimizer-control-strip">
        <div className="optimizer-control-title">
          <Radio size={18} />
          <div><b>AUDIO OPTIMIZER</b><small>BASS · TREBLE · VOICE · LOUD</small></div>
        </div>
        <div className="optimizer-preset-group" role="group" aria-label="Optimizer preset">
          <span>PRESET <b>{presetLabel}</b></span>
          <div>
            {OPTIMIZER_PRESET_ORDER.map((preset) => (
              <button
                key={preset}
                type="button"
                className={optimizer.preset === preset ? "active" : ""}
                aria-pressed={optimizer.preset === preset}
                onClick={() => setOptimizerPreset(preset)}
              >
                {OPTIMIZER_PRESETS[preset].label}
              </button>
            ))}
          </div>
        </div>
        <label className="music-range">
          <span>BASS OPTIMIZER <b>{Math.round(optimizer.bass * 100)}%</b></span>
          <input
            aria-label="Bass optimizer"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={optimizer.bass}
            onChange={(event) =>
              setOptimizerLevel("bass", Number(event.target.value))
            }
          />
        </label>
        <label className="music-range">
          <span>TREBLE CLARITY <b>{Math.round(optimizer.treble * 100)}%</b></span>
          <input
            aria-label="Treble clarity"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={optimizer.treble}
            onChange={(event) =>
              setOptimizerLevel("treble", Number(event.target.value))
            }
          />
        </label>
        <label className="music-fx-switch">
          <span>VOCAL</span>
          <button
            type="button"
            role="switch"
            aria-checked={optimizer.vocal}
            aria-label="Toggle vocal presence boost"
            className={optimizer.vocal ? "enabled" : ""}
            onClick={toggleOptimizerVocal}
          >
            <i />
          </button>
        </label>
        <div className="optimizer-preset-group" role="group" aria-label="Loudness normalize level">
          <span>LOUDNESS <b>{optimizer.loudness.toUpperCase()}</b></span>
          <div>
            <button
              type="button"
              className={optimizer.loudness !== "off" ? "active" : ""}
              aria-label={`Loudness normalize level: ${optimizer.loudness}. Activate to change it.`}
              onClick={cycleLoudnessLevel}
              title="Cycle loudness level: off, quiet, normal, loud"
            >
              {optimizer.loudness.toUpperCase()}
            </button>
          </div>
        </div>
      </div>

      <div className="optimizer-advanced-strip">
        <div className="optimizer-control-title">
          <SlidersHorizontal size={18} />
          <div><b>ADVANCED EQ + SPACE</b><small>PARAMETRIC · STEREO WIDTH</small></div>
        </div>
        {(
          [
            ["lowMid", "LOW-MID · 300HZ"],
            ["mid", "MID · 1.2KHZ"],
            ["highMid", "HIGH-MID · 5KHZ"],
          ] as [OptimizerEqBand, string][]
        ).map(([band, label]) => (
          <label className="music-range" key={band}>
            <span>{label} <b>{formatDb(optimizer.eq[band])}</b></span>
            <input
              aria-label={`${label} EQ`}
              type="range"
              min={-6}
              max={6}
              step={0.5}
              value={optimizer.eq[band]}
              onChange={(event) =>
                setEqBand(band, Number(event.target.value))
              }
            />
          </label>
        ))}
        <label className="music-range">
          <span>STEREO WIDTH <b>{Math.round(optimizer.width * 100)}%</b></span>
          <input
            aria-label="Stereo width"
            type="range"
            min={0}
            max={1.5}
            step={0.05}
            value={optimizer.width}
            onChange={(event) => setWidth(Number(event.target.value))}
          />
        </label>
      </div>
    </>
  );
}
