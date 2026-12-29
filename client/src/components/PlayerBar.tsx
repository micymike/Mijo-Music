"use client";

import { useState, type CSSProperties } from "react";
import {
  Expand,
  ListMusic,
  MoonStar,
  LoaderCircle,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Rewind,
  Check,
  Share2,
  Shuffle,
  Users,
  X,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { MusicSnapshot } from "../lib/audio/AudioEngine";
import { formatTime, type TrackResult } from "../lib/tracks";
import type { RepeatMode } from "../utils/playbackSettings";
import TrackArtwork from "./TrackArtwork";
import { shareTrack } from "../lib/share";
import LikeButton from "./LikeButton";

export default function PlayerBar({
  snapshot,
  track,
  liked,
  loading,
  shuffle,
  repeat,
  volume,
  queueActive,
  ready,
  sleepTimerMinutes,
  onCycleSleepTimer,
  onTogglePlayback,
  onNext,
  onPrevious,
  onRewind,
  roomCode,
  roomMembers,
  onRoomButton,
  onLeaveRoom,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onVolume,
  onToggleLike,
  onOpenQueue,
  onExpand,
}: {
  snapshot: MusicSnapshot | null;
  track: TrackResult | null;
  liked: boolean;
  loading: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  queueActive: boolean;
  ready: boolean;
  sleepTimerMinutes?: number;
  onCycleSleepTimer?: () => void;
  onTogglePlayback: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onRewind: () => void;
  roomCode: string | null;
  roomMembers: number;
  onRoomButton: () => void;
  onLeaveRoom: () => void;
  onSeek: (position: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onVolume: (value: number) => void;
  onToggleLike: () => void;
  onOpenQueue: () => void;
  onExpand: () => void;
}) {
  const hasTrack = snapshot !== null && snapshot.trackId !== null;
  const position = snapshot?.position ?? 0;
  const duration = snapshot?.duration ?? 0;
  const playing = snapshot?.isPlaying ?? false;
  const progressPercent = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  const bufferedPercent =
    duration > 0
      ? Math.max(progressPercent, Math.min(100, ((snapshot?.buffered ?? 0) / duration) * 100))
      : 0;
  const progressStyle = {
    "--play-fill": `${progressPercent}%`,
    "--play-buffered": `${bufferedPercent}%`,
  } as CSSProperties;
  const volumeStyle = {
    "--play-fill": `${Math.round(volume * 100)}%`,
    "--play-buffered": `${Math.round(volume * 100)}%`,
  } as CSSProperties;
  const [copied, setCopied] = useState(false);

  return (
    <footer className="player-bar" aria-label="Now playing bar">
      <div className="player-left">
        {track ? (
          <button
            type="button"
            className="player-art-btn"
            onClick={onExpand}
            aria-label="Open now playing"
          >
            <TrackArtwork
              className="player-artwork"
              track={track}
              alt=""
              loading="lazy"
            />
          </button>
        ) : (
          <span className="player-artwork player-artwork-empty" aria-hidden="true" />
        )}
        <div className="player-meta">
          <b title={snapshot?.title ?? "Nothing playing"}>
            {snapshot?.title ?? "Nothing playing"}
          </b>
          <small>
            {roomCode
              ? `Listening together · ${roomMembers} in room`
              : (snapshot?.channelTitle ?? "Pick a track to start")}
          </small>
        </div>
        {track && (
          <LikeButton liked={liked} label={track.title} onToggle={onToggleLike} />
        )}
        {track && (
          <button
            type="button"
            className="player-btn"
            aria-label={`Share ${track.title}`}
            title="Share"
            disabled={!ready}
            onClick={async () => {
              if (await shareTrack(track)) {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }
            }}
          >
            {copied ? <Check size={15} /> : <Share2 size={15} />}
          </button>
        )}
      </div>

      <div className="player-center">
        <div className="player-controls">
          <button
            type="button"
            className={`player-btn ${shuffle ? "active" : ""}`}
            aria-pressed={shuffle}
            aria-label="Toggle shuffle"
            title="Shuffle"
            disabled={!ready}
            onClick={onToggleShuffle}
          >
            <Shuffle size={15} />
          </button>
          <button
            type="button"
            className="player-btn"
            aria-label="Previous track"
            title="Previous"
            disabled={!ready}
            onClick={onPrevious}
          >
            <SkipBack size={17} fill="currentColor" />
          </button>
          <button
            type="button"
            className="player-btn"
            aria-label="Rewind 10 seconds"
            title="Rewind 10s"
            disabled={!ready || !hasTrack}
            onClick={onRewind}
          >
            <Rewind size={17} fill="currentColor" />
          </button>
          <button
            type="button"
            className="player-play"
            aria-label={loading ? "Loading" : playing ? "Pause" : "Play"}
            disabled={!ready || loading}
            onClick={onTogglePlayback}
          >
            {loading ? (
              <LoaderCircle className="spinner" size={19} />
            ) : playing ? (
              <Pause size={19} fill="currentColor" />
            ) : (
              <Play size={19} fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            className="player-btn"
            aria-label="Next track"
            title="Next"
            disabled={!ready}
            onClick={onNext}
          >
            <SkipForward size={17} fill="currentColor" />
          </button>
          <button
            type="button"
            className={`player-btn ${roomCode ? "active" : ""}`}
            aria-label={
              roomCode ? "Copy listening room invite link" : "Listen together"
            }
            title={roomCode ? "Copy invite link" : "Listen together — play a track first"}
            disabled={!ready || !track}
            onClick={onRoomButton}
          >
            <Users size={16} />
          </button>
          {roomCode && (
            <button
              type="button"
              className="player-btn"
              aria-label="Leave listening room"
              title="Leave room"
              onClick={onLeaveRoom}
            >
              <X size={15} />
            </button>
          )}
          <button
            type="button"
            className={`player-btn ${repeat !== "off" ? "active" : ""}`}
            aria-label={`Repeat: ${repeat}. Activate to change.`}
            title={`Repeat: ${repeat}`}
            disabled={!ready}
            onClick={onCycleRepeat}
          >
            {repeat === "one" ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>
        </div>
        <div className="player-progress">
          <span>{formatTime(hasTrack ? position : null)}</span>
          <input
            type="range"
            className="seek-slider"
            style={progressStyle}
            min={0}
            max={Math.max(duration, 0.01)}
            step={0.1}
            value={Math.min(position, duration || 0)}
            disabled={!hasTrack}
            aria-label="Seek"
            onChange={(event) => onSeek(Number(event.target.value))}
          />
          <span>{formatTime(hasTrack ? duration : null)}</span>
        </div>
      </div>

      <div className="player-right">
        {onCycleSleepTimer && (
          <button
            type="button"
            className={`player-btn ${sleepTimerMinutes ? "active" : ""}`}
            aria-label={
              sleepTimerMinutes
                ? `Sleep timer: stops in ${sleepTimerMinutes} minutes. Activate to change.`
                : "Sleep timer off. Activate to set a sleep timer."
            }
            title={sleepTimerMinutes ? `Sleep: ${sleepTimerMinutes}m` : "Sleep timer"}
            disabled={!ready}
            onClick={onCycleSleepTimer}
          >
            <MoonStar size={16} />
            {sleepTimerMinutes ? <span className="sleep-timer-label">{sleepTimerMinutes}m</span> : null}
          </button>
        )}
        <button
          type="button"
          className={`player-btn ${queueActive ? "active" : ""}`}
          aria-label="Open queue"
          title="Queue"
          disabled={!ready}
          onClick={onOpenQueue}
        >
          <ListMusic size={16} />
        </button>
        <span className="player-volume">
          <button
            type="button"
            className="player-btn"
            aria-label={volume === 0 ? "Unmute" : "Mute"}
            title={volume === 0 ? "Unmute" : "Mute"}
            disabled={!ready}
            onClick={() => onVolume(volume === 0 ? 1 : 0)}
          >
            {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            className="seek-slider volume-slider"
            style={volumeStyle}
            min={0}
            max={1}
            step={0.01}
            value={volume}
            disabled={!ready}
            aria-label="Volume"
            onChange={(event) => onVolume(Number(event.target.value))}
          />
        </span>
        <button
          type="button"
          className="player-btn"
          aria-label="Expand now playing"
          title="Now playing"
          disabled={!ready}
          onClick={onExpand}
        >
          <Expand size={16} />
        </button>
      </div>
    </footer>
  );
}
