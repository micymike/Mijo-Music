"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  Download,
  ListPlus,
  LoaderCircle,
  Mic,
  Pause,
  Play,
  Rewind,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from "lucide-react";
import {
  OPTIMIZER_PRESETS,
  type MusicEngine,
  type MusicSnapshot,
  type OptimizerSnapshot,
} from "../lib/audio/AudioEngine";
import { formatTime, type TrackResult } from "../lib/tracks";
import TrackArtwork from "./TrackArtwork";
import LikeButton from "./LikeButton";
import OptimizerPanel from "./OptimizerPanel";
import LyricsPanel from "./LyricsPanel";

function OptimizerVisualizer({
  analyser,
  optimizer,
}: {
  analyser: AnalyserNode | null;
  optimizer: OptimizerSnapshot;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const frequencies = analyser
      ? new Uint8Array(analyser.frequencyBinCount)
      : new Uint8Array(64);
    let frame = 0;
    let width = 0;
    let height = 0;
    let scale = 1;

    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width !== width || bounds.height !== height) {
        width = bounds.width;
        height = bounds.height;
        scale = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        context.setTransform(scale, 0, 0, scale, 0, 0);
      }

      context.clearRect(0, 0, width, height);
      if (analyser) analyser.getByteFrequencyData(frequencies);

      const centerX = width / 2;
      const centerY = height / 2;
      const radius = Math.min(width, height) * 0.3;

      const glow = context.createRadialGradient(
        centerX,
        centerY,
        8,
        centerX,
        centerY,
        radius * 2.2,
      );
      glow.addColorStop(0, "rgba(50, 214, 203, 0.12)");
      glow.addColorStop(1, "rgba(50, 214, 203, 0)");
      context.fillStyle = glow;
      context.fillRect(0, 0, width, height);

      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.strokeStyle = "rgba(164, 190, 202, 0.18)";
      context.lineWidth = 1;
      context.stroke();
      context.beginPath();
      context.arc(centerX, centerY, radius * 1.38, 0, Math.PI * 2);
      context.strokeStyle = "rgba(164, 190, 202, 0.08)";
      context.setLineDash([2, 8]);
      context.stroke();
      context.setLineDash([]);

      const bars = 72;
      for (let index = 0; index < bars; index += 1) {
        const angle = (index / bars) * Math.PI * 2;
        const energy = frequencies[Math.floor((index / bars) * frequencies.length)] / 255;
        const inner = radius * 1.48;
        const outer = inner + 5 + energy * 28;
        context.beginPath();
        context.moveTo(
          centerX + Math.cos(angle) * inner,
          centerY + Math.sin(angle) * inner,
        );
        context.lineTo(
          centerX + Math.cos(angle) * outer,
          centerY + Math.sin(angle) * outer,
        );
        context.strokeStyle = `rgba(50, 214, 203, ${0.18 + energy * 0.7})`;
        context.lineWidth = 2;
        context.stroke();
      }

      const curveY = centerY + radius * 0.1;
      const curveSwing = radius * 0.55;
      context.beginPath();
      for (let x = 0; x <= width; x += 2) {
        const t = width > 0 ? x / width : 0;
        const bassShape = Math.exp(-Math.pow(t / 0.28, 2));
        const vocalShape = optimizer.vocal
          ? Math.exp(-Math.pow((t - 0.52) / 0.12, 2))
          : 0;
        const trebleShape = Math.exp(-Math.pow((1 - t) / 0.3, 2));
        const lift =
          optimizer.bass * bassShape +
          vocalShape +
          optimizer.treble * trebleShape;
        const y = curveY - Math.min(1.2, lift) * curveSwing;
        if (x === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.strokeStyle = "rgba(50, 214, 203, 0.8)";
      context.lineWidth = 2;
      context.shadowColor = "#32d6cb";
      context.shadowBlur = 12;
      context.stroke();
      context.shadowBlur = 0;

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [
    analyser,
    optimizer.bass,
    optimizer.treble,
    optimizer.vocal,
  ]);

  return <canvas className="optimizer-visualizer" ref={canvasRef} aria-hidden="true" />;
}

export default function NowPlayingView({
  engine,
  snapshot,
  track,
  liked,
  loading,
  onClose,
  onTogglePlayback,
  onPrevious,
  onRewind,
  roomActive,
  onLeaveRoom,
  onNext,
  onSeek,
  onToggleLike,
  onAddToPlaylist,
  onDownload,
  onChange,
}: {
  engine: MusicEngine;
  snapshot: MusicSnapshot;
  track: TrackResult | null;
  liked: boolean;
  loading: boolean;
  onClose: () => void;
  onTogglePlayback: () => void;
  onPrevious: () => void;
  onRewind: () => void;
  roomActive: boolean;
  onLeaveRoom: () => void;
  onNext: () => void;
  onSeek: (position: number) => void;
  onToggleLike: () => void;
  onAddToPlaylist: () => void;
  onDownload: () => void;
  onChange: () => void;
}) {
  const [scrubPosition, setScrubPosition] = useState<number | null>(null);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const optimizer = snapshot.optimizer;
  const position = scrubPosition ?? snapshot.position;
  const presetLabel =
    optimizer.preset === "custom"
      ? "CUSTOM"
      : (OPTIMIZER_PRESETS[optimizer.preset]?.shortLabel ?? "FLAT");

  const lyricsTrack: TrackResult | null =
    track ??
    (snapshot.title && snapshot.title !== "No track loaded"
      ? {
          id: "local",
          title: snapshot.title,
          channelTitle: snapshot.channelTitle ?? "",
          duration: snapshot.duration || null,
          thumbnail: null,
          ecosystemQuery: "",
        }
      : null);

  const commitSeek = () => {
    if (scrubPosition === null) return;
    onSeek(scrubPosition);
    setScrubPosition(null);
  };

  return (
    <div className="now-playing" role="dialog" aria-modal="true" aria-label="Now playing">
      <button type="button" className="now-playing-close" onClick={onClose} aria-label="Close now playing">
        <X size={19} />
      </button>
      <div className="now-playing-inner">
        <div className="music-stage now-playing-stage">
          {!track?.thumbnail && (
            <OptimizerVisualizer analyser={engine.analyser} optimizer={optimizer} />
          )}
          {track?.thumbnail && (
            <TrackArtwork
              className="stage-artwork"
              track={track}
              alt={`${snapshot.title} artwork`}
              loading="eager"
            />
          )}
          <div className="stage-caption">
            <span className="eyebrow">
              NOW PLAYING · {presetLabel} OPTIMIZER
            </span>
            <h1>{snapshot.title}</h1>
            <span>{snapshot.channelTitle ?? "MIJO MUSIC PLAYER"}</span>
          </div>
        </div>

        <div className="now-playing-actions" role="group" aria-label="Track actions">
          {track && (
            <>
              <LikeButton liked={liked} label={track.title} size={16} onToggle={onToggleLike} />
              <button
                type="button"
                className="trow-icon-btn"
                aria-label={`Add ${track.title} to playlist`}
                title="Add to playlist"
                onClick={onAddToPlaylist}
              >
                <ListPlus size={16} />
              </button>
              <button
                type="button"
                className="trow-icon-btn"
                aria-label={`Download MP3: ${track.title}`}
                title="Download MP3"
                onClick={onDownload}
              >
                <Download size={16} />
              </button>
            </>
          )}
          {lyricsTrack && (
            <button
              type="button"
              className={`trow-icon-btn ${lyricsOpen ? "active" : ""}`}
              aria-label={lyricsOpen ? "Hide lyrics" : "Show lyrics"}
              aria-pressed={lyricsOpen}
              title="Lyrics"
              onClick={() => setLyricsOpen((open) => !open)}
            >
              <Mic size={16} />
            </button>
          )}
        </div>

        {lyricsOpen && lyricsTrack && (
          <LyricsPanel track={lyricsTrack} position={position} onSeek={onSeek} />
        )}

        <div className="music-transport now-playing-transport">
          <div className="transport-time">
            <span>{formatTime(position)}</span>
            <span>{formatTime(snapshot.duration)}</span>
          </div>
          <input
            className="music-progress seek-slider seek-slider-large"
            style={
              {
                "--play-fill": `${snapshot.duration > 0 ? Math.min(100, (position / snapshot.duration) * 100) : 0}%`,
                "--play-buffered": `${snapshot.duration > 0 ? Math.max(Math.min(100, (position / snapshot.duration) * 100), Math.min(100, ((snapshot.buffered ?? 0) / snapshot.duration) * 100)) : 0}%`,
              } as CSSProperties
            }
            type="range"
            min={0}
            max={Math.max(snapshot.duration, 0.01)}
            step={0.01}
            value={Math.min(position, snapshot.duration || 0)}
            aria-label="Track progress"
            onChange={(event) => setScrubPosition(Number(event.target.value))}
            onPointerUp={commitSeek}
            onKeyUp={commitSeek}
            onBlur={commitSeek}
          />
          <div className="music-transport-buttons">
            <button type="button" aria-label="Previous track" onClick={onPrevious}>
              <SkipBack size={19} />
            </button>
            <button type="button" aria-label="Rewind 10 seconds" title="Rewind 10s" onClick={onRewind}>
              <Rewind size={19} fill="currentColor" />
            </button>
            <button
              className="music-play-button"
              type="button"
              aria-label={loading ? "Loading" : snapshot.isPlaying ? "Pause" : "Play"}
              disabled={loading}
              onClick={onTogglePlayback}
            >
              {loading ? (
                <LoaderCircle className="spinner" size={20} />
              ) : snapshot.isPlaying ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" />
              )}
            </button>
            <button type="button" aria-label="Next track" onClick={onNext}>
              <SkipForward size={19} />
            </button>
            {roomActive && (
              <button
                type="button"
                aria-label="Leave listening room"
                title="Leave room"
                onClick={onLeaveRoom}
              >
                <X size={19} />
              </button>
            )}
            <span className={`music-now-state ${snapshot.isPlaying && !loading ? "active" : ""}`}>
              <Volume2 size={14} />
              {loading ? "LOADING" : snapshot.isPlaying ? "PLAYING" : "PAUSED"}
            </span>
          </div>
        </div>

        <OptimizerPanel engine={engine} snapshot={snapshot} onChange={onChange} />
      </div>
    </div>
  );
}
