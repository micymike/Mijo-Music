"use client";

import { useEffect, useState } from "react";
import { ListMusic, Plus, X } from "lucide-react";
import type { TrackResult } from "../lib/tracks";
import type { Playlist } from "../utils/library";
import TrackArtwork from "./TrackArtwork";

export default function PlaylistDialog({
  track,
  playlists,
  onClose,
  onAdd,
  onCreate,
}: {
  track: TrackResult | null;
  playlists: Playlist[];
  onClose: () => void;
  onAdd: (playlistId: string) => void;
  onCreate: (name: string) => void;
}) {
  const [name, setName] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!track) return null;

  const create = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate(trimmed);
    setName("");
  };

  return (
    <div
      className="dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Add to playlist"
      onClick={onClose}
    >
      <div className="dialog-panel" onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <TrackArtwork
            className="dialog-artwork"
            track={track}
            alt=""
            loading="lazy"
          />
          <div>
            <span className="eyebrow">ADD TO PLAYLIST</span>
            <b title={track.title}>{track.title}</b>
          </div>
          <button type="button" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </header>
        <div className="dialog-list">
          {playlists.length === 0 && (
            <p className="dialog-empty">
              No playlists yet — create one below.
            </p>
          )}
          {playlists.map((playlist) => {
            const contains = playlist.tracks.some((item) => item.id === track.id);
            return (
              <button
                key={playlist.id}
                type="button"
                className="dialog-row"
                disabled={contains}
                onClick={() => onAdd(playlist.id)}
              >
                <ListMusic size={14} />
                <span>{playlist.name}</span>
                <small>
                  {contains ? "ADDED" : `${playlist.tracks.length} TRACKS`}
                </small>
              </button>
            );
          })}
        </div>
        <div className="dialog-create">
          <input
            type="text"
            value={name}
            maxLength={80}
            placeholder="New playlist name"
            aria-label="New playlist name"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                create();
              }
            }}
          />
          <button type="button" onClick={create} disabled={!name.trim()}>
            <Plus size={13} /> CREATE
          </button>
        </div>
      </div>
    </div>
  );
}
