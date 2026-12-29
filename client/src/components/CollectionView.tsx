"use client";

import { useState } from "react";
import {
  ArrowLeft,
  Check,
  Heart,
  ListMusic,
  Pencil,
  Play,
  Share2,
  Shuffle,
  Trash2,
} from "lucide-react";
import { formatTime, type TrackResult } from "../lib/tracks";
import TrackArtwork from "./TrackArtwork";
import TrackRow from "./TrackRow";
import { sharePlaylist } from "../lib/share";

function totalDuration(tracks: TrackResult[]): number {
  return tracks.reduce(
    (sum, track) => sum + (typeof track.duration === "number" ? track.duration : 0),
    0,
  );
}

export default function CollectionView({
  eyebrow,
  name,
  tracks,
  currentId,
  isPlaying,
  loadingId,
  likedIds,
  emptyHint,
  onBack,
  onPlayAll,
  onShufflePlay,
  onPlayTrack,
  onToggleLike,
  onAddToPlaylist,
  onPlayNext,
  onAddToQueue,
  onDownload,
  onRemove,
  onRename,
  onDelete,
}: {
  eyebrow: string;
  name: string;
  tracks: TrackResult[];
  currentId: string | null;
  isPlaying: boolean;
  loadingId: string | null;
  likedIds: ReadonlySet<string>;
  emptyHint: string;
  onBack: () => void;
  onPlayAll: () => void;
  onShufflePlay: () => void;
  onPlayTrack: (track: TrackResult) => void;
  onToggleLike: (track: TrackResult) => void;
  onAddToPlaylist: (track: TrackResult) => void;
  onPlayNext?: (track: TrackResult) => void;
  onAddToQueue?: (track: TrackResult) => void;
  onDownload: (track: TrackResult) => void;
  onRemove?: (track: TrackResult) => void;
  onRename?: (name: string) => void;
  onDelete?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [copied, setCopied] = useState(false);
  const artTracks = tracks.slice(0, 4);

  const commitRename = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== name) onRename?.(trimmed);
    else setDraft(name);
  };

  return (
    <section className="collection-view" aria-label={name}>
      <button type="button" className="view-back" onClick={onBack}>
        <ArrowLeft size={15} /> BACK
      </button>
      <header className="collection-head">
        <span className="collection-art" aria-hidden="true">
          {artTracks.length > 0 ? (
            artTracks.map((track) => (
              <TrackArtwork
                key={track.id}
                className="collection-artwork"
                track={track}
                alt=""
                loading="lazy"
              />
            ))
          ) : eyebrow === "LIKED" ? (
            <Heart size={34} fill="currentColor" />
          ) : (
            <ListMusic size={34} />
          )}
        </span>
        <div className="collection-meta">
          <span className="eyebrow">{eyebrow}</span>
          {editing && onRename ? (
            <input
              className="collection-rename"
              value={draft}
              maxLength={80}
              ref={(input) => {
                input?.focus();
              }}
              aria-label="Playlist name"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commitRename}
              onKeyDown={(event) => {
                if (event.key === "Enter") commitRename();
                if (event.key === "Escape") {
                  setDraft(name);
                  setEditing(false);
                }
              }}
            />
          ) : (
            <h1 title={name}>{name}</h1>
          )}
          <small>
            {tracks.length} TRACK{tracks.length === 1 ? "" : "S"}
            {tracks.length > 0 && ` · ${formatTime(totalDuration(tracks))}`}
          </small>
          <div className="collection-actions">
            <button
              type="button"
              className="collection-play"
              disabled={tracks.length === 0}
              onClick={onPlayAll}
            >
              <Play size={14} fill="currentColor" /> PLAY
            </button>
            <button
              type="button"
              className="collection-secondary"
              disabled={tracks.length === 0}
              onClick={onShufflePlay}
              aria-label="Shuffle play"
              title="Shuffle play"
            >
              <Shuffle size={14} />
            </button>
            <button
              type="button"
              className="collection-secondary"
              disabled={tracks.length === 0}
              onClick={async () => {
                if (await sharePlaylist({ name, tracks })) {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }
              }}
              aria-label="Share playlist"
              title="Share playlist"
            >
              {copied ? <Check size={14} /> : <Share2 size={14} />}
            </button>
            {onRename && !editing && (
              <button
                type="button"
                className="collection-secondary"
                onClick={() => {
                  setDraft(name);
                  setEditing(true);
                }}
                aria-label="Rename playlist"
                title="Rename"
              >
                <Pencil size={14} />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                className="collection-secondary danger"
                onClick={onDelete}
                aria-label="Delete playlist"
                title="Delete playlist"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="collection-list">
        {tracks.length === 0 && <p className="collection-empty">{emptyHint}</p>}
        {tracks.map((track, index) => (
          <TrackRow
            key={track.id}
            track={track}
            leading={<span className="trow-index">{index + 1}</span>}
            current={track.id === currentId}
            playing={track.id === currentId && isPlaying}
            liked={likedIds.has(track.id)}
            loading={loadingId === track.id}
            onPlay={() => onPlayTrack(track)}
            onToggleLike={() => onToggleLike(track)}
            onAddToPlaylist={() => onAddToPlaylist(track)}
            onPlayNext={onPlayNext ? () => onPlayNext(track) : undefined}
            onAddToQueue={onAddToQueue ? () => onAddToQueue(track) : undefined}
            onDownload={() => onDownload(track)}
            onRemove={onRemove ? () => onRemove(track) : undefined}
          />
        ))}
      </div>
    </section>
  );
}
