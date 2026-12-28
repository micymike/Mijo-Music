"use client";

import { ListMusic } from "lucide-react";
import type { TrackResult } from "../lib/tracks";
import type { EcosystemQueueSnapshot } from "../utils/ecosystemQueue";
import TrackArtwork from "./TrackArtwork";
import TrackRow from "./TrackRow";

export default function QueueView({
  current,
  queue,
  contextLabel,
  currentId,
  isPlaying,
  loadingId,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToPlaylist,
  onRemove,
}: {
  current: TrackResult | null;
  queue: EcosystemQueueSnapshot;
  contextLabel: string;
  currentId: string | null;
  isPlaying: boolean;
  loadingId: string | null;
  likedIds: ReadonlySet<string>;
  onPlayTrack: (track: TrackResult) => void;
  onToggleLike: (track: TrackResult) => void;
  onAddToPlaylist: (track: TrackResult) => void;
  onRemove: (track: TrackResult) => void;
}) {
  return (
    <section className="queue-view" aria-label="Play queue">
      <header className="queue-head">
        <span className="eyebrow">UP NEXT</span>
        <h1>Queue</h1>
        <small>{contextLabel}</small>
      </header>

      {current && (
        <div className="queue-now">
          <span className="eyebrow">NOW PLAYING</span>
          <article className="queue-now-row">
            <TrackArtwork
              className="queue-now-art"
              track={current}
              alt=""
              loading="lazy"
            />
            <span className="trow-meta">
              <b title={current.title}>{current.title}</b>
              <small>{current.channelTitle}</small>
            </span>
          </article>
        </div>
      )}

      {queue.manualQueue.length > 0 && (
        <>
          <span className="eyebrow queue-section-label">ADDED BY YOU</span>
          <div className="queue-list">
            {queue.manualQueue.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                current={track.id === currentId}
                playing={track.id === currentId && isPlaying}
                liked={likedIds.has(track.id)}
                loading={loadingId === track.id}
                onPlay={() => onPlayTrack(track)}
                onToggleLike={() => onToggleLike(track)}
                onAddToPlaylist={() => onAddToPlaylist(track)}
                onRemove={() => onRemove(track)}
                removeLabel="Remove from queue"
              />
            ))}
          </div>
        </>
      )}

      <span className="eyebrow queue-section-label">
        <ListMusic size={11} /> {queue.seed ? "RADIO" : "COMING UP"}
      </span>
      <div className="queue-list">
        {queue.upNextQueue.length === 0 && queue.manualQueue.length === 0 && (
          <p className="queue-empty-full">
            Nothing queued. Play a track and MiJo keeps the music going.
          </p>
        )}
        {queue.upNextQueue.map((track) => (
          <TrackRow
            key={track.id}
            track={track}
            current={track.id === currentId}
            playing={track.id === currentId && isPlaying}
            liked={likedIds.has(track.id)}
            loading={loadingId === track.id}
            onPlay={() => onPlayTrack(track)}
            onToggleLike={() => onToggleLike(track)}
            onAddToPlaylist={() => onAddToPlaylist(track)}
            onRemove={() => onRemove(track)}
            removeLabel="Remove from queue"
          />
        ))}
      </div>
    </section>
  );
}
