"use client";

import { useState } from "react";
import {
  Check,
  Download,
  ListMusic,
  ListPlus,
  Play,
  Share2,
  SkipForward,
  Trash2,
} from "lucide-react";
import type { TrackResult } from "../lib/tracks";
import { formatTime } from "../lib/tracks";
import { isOfficialTrack, parseTrackDisplay } from "../lib/search";
import TrackArtwork from "./TrackArtwork";
import LikeButton from "./LikeButton";
import { shareTrack } from "../lib/share";

export default function TrackRow({
  track,
  leading,
  current,
  playing,
  liked,
  loading,
  showArtwork = true,
  onPlay,
  onToggleLike,
  onAddToPlaylist,
  onPlayNext,
  onAddToQueue,
  onDownload,
  onRemove,
  removeLabel = "Remove",
}: {
  track: TrackResult;
  leading?: React.ReactNode;
  current: boolean;
  playing: boolean;
  liked: boolean;
  loading: boolean;
  showArtwork?: boolean;
  onPlay: () => void;
  onToggleLike: () => void;
  onAddToPlaylist?: () => void;
  onPlayNext?: () => void;
  onAddToQueue?: () => void;
  onDownload?: () => void;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const [copied, setCopied] = useState(false);
  const handleShare = async () => {
    if (await shareTrack(track)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <article
      className={`trow ${current ? "current" : ""} ${playing ? "playing" : ""}`}
      onClick={onPlay}
      onKeyDown={(event) => {
        if (event.key === "Enter") onPlay();
      }}
      tabIndex={0}
      role="button"
      aria-label={`Play ${track.title}`}
    >
      {leading ?? <span className="trow-index" aria-hidden="true" />}
      {showArtwork && (
        <span className="trow-art">
          <TrackArtwork
            className="trow-artwork"
            track={track}
            alt=""
            loading="lazy"
          />
          <span className="trow-play" aria-hidden="true">
            <Play size={13} fill="currentColor" />
          </span>
        </span>
      )}
      <span className="trow-meta">
        <b title={track.title}>{parseTrackDisplay(track).title}</b>
        <small>
          {parseTrackDisplay(track).artist || track.channelTitle}
          {isOfficialTrack(track) ? " · Official" : ""}
        </small>
      </span>
      <span className="trow-duration">{formatTime(track.duration ?? 0)}</span>
      <span className="trow-actions" onClick={(event) => event.stopPropagation()}>
        <LikeButton liked={liked} label={track.title} onToggle={onToggleLike} />
        <button
          type="button"
          className={`trow-icon-btn ${copied ? "copied" : ""}`}
          aria-label={`Share ${track.title}`}
          title="Share"
          onClick={handleShare}
        >
          {copied ? <Check size={13} /> : <Share2 size={13} />}
        </button>
        {onPlayNext && (
          <button
            type="button"
            className="trow-icon-btn"
            aria-label={`Play next: ${track.title}`}
            title="Play next"
            onClick={onPlayNext}
          >
            <SkipForward size={13} />
          </button>
        )}
        {onAddToQueue && (
          <button
            type="button"
            className="trow-icon-btn"
            aria-label={`Add ${track.title} to queue`}
            title="Add to queue"
            onClick={onAddToQueue}
          >
            <ListMusic size={13} />
          </button>
        )}
        {onAddToPlaylist && (
          <button
            type="button"
            className="trow-icon-btn"
            aria-label={`Add ${track.title} to playlist`}
            title="Add to playlist"
            onClick={onAddToPlaylist}
          >
            <ListPlus size={13} />
          </button>
        )}
        {onDownload && (
          <button
            type="button"
            className="trow-icon-btn"
            aria-label={`Download MP3: ${track.title}`}
            title="Download MP3"
            onClick={onDownload}
          >
            <Download size={13} />
          </button>
        )}
        {onRemove && (
          <button
            type="button"
            className="trow-icon-btn danger"
            aria-label={`${removeLabel}: ${track.title}`}
            title={removeLabel}
            onClick={onRemove}
          >
            <Trash2 size={13} />
          </button>
        )}
        {loading && <span className="trow-loading" aria-hidden="true" />}
      </span>
    </article>
  );
}
