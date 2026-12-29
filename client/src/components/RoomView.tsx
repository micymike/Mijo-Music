"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Check,
  LoaderCircle,
  Music2,
  Pause,
  Play,
  Rewind,
  Search,
  Users,
  X,
} from "lucide-react";
import type { MusicSnapshot } from "../lib/audio/AudioEngine";
import { formatTime, type TrackResult } from "../lib/tracks";
import { getClientId } from "../lib/analytics";
import {
  buildRoomShareUrl,
  type RoomMember,
  type RoomState,
} from "../lib/room";
import TrackArtwork from "./TrackArtwork";

const AVATAR_COLORS = [
  "#32d6cb",
  "#f2b1a9",
  "#ffd166",
  "#8ecae6",
  "#c77dff",
  "#90e0a8",
  "#f4a261",
  "#7ae7c4",
];

function avatarColor(clientId: string): string {
  let hash = 0;
  for (const ch of clientId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function avatarInitial(clientId: string): string {
  const ch = clientId.replace(/[^a-zA-Z0-9]/g, "")[0];
  return ch ? ch.toUpperCase() : "?";
}

export default function RoomView({
  code,
  isHost,
  members,
  state,
  snapshot,
  track,
  onSearchLocal,
  onSearchRemote,
  onPlayInRoom,
  onTogglePlayback,
  onRewind,
  onLeaveRoom,
  onBack,
}: {
  code: string;
  isHost: boolean;
  members: RoomMember[];
  state: RoomState | null;
  snapshot: MusicSnapshot | null;
  track: TrackResult | null;
  onSearchLocal: (query: string) => Promise<TrackResult[]>;
  onSearchRemote: (query: string) => Promise<TrackResult[]>;
  onPlayInRoom: (track: TrackResult) => Promise<void>;
  onTogglePlayback: () => void;
  onRewind: () => void;
  onLeaveRoom: () => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TrackResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [copied, setCopied] = useState(false);
  const handledSearchAtRef = useRef<number | null>(null);
  const ownId = getClientId();

  // Shared search: when another member searches, mirror it here.
  const lastSearch = state?.lastSearch ?? null;
  useEffect(() => {
    if (!lastSearch || lastSearch.byClientId === ownId) return;
    if (handledSearchAtRef.current === lastSearch.at) return;
    handledSearchAtRef.current = lastSearch.at;
    setQuery(lastSearch.query);
    setSearching(true);
    void onSearchRemote(lastSearch.query)
      .then((tracks) => setResults(tracks))
      .catch(() => setResults([]))
      .finally(() => setSearching(false));
  }, [lastSearch, onSearchRemote, ownId]);

  const submitSearch = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || searching) return;
    setSearching(true);
    try {
      const tracks = await onSearchLocal(trimmed);
      setResults(tracks);
      handledSearchAtRef.current = Date.now();
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(buildRoomShareUrl(code));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable; the link text is visible below to copy manually.
    }
  };

  const playing = snapshot?.isPlaying ?? false;
  const buffering = snapshot?.isBuffering ?? false;
  const duration = snapshot?.duration ?? track?.duration ?? 0;
  const progressPercent =
    duration > 0 ? Math.min(100, (((snapshot?.position ?? 0) / duration) * 100)) : 0;

  return (
    <section className="app-info-page room-page" aria-label="Listening room">
      <header className="app-info-head">
        <span className="eyebrow">LISTENING ROOM {code}</span>
        <h1>{track ? track.title : "Listening Together"}</h1>
        <p>
          {isHost
            ? "You are hosting. Anyone who plays, pauses or searches here syncs to everyone in the room."
            : "You joined this room. Pick a song together — playback stays in sync for everyone."}
        </p>
      </header>

      <section className="room-card" aria-label="People in this room">
        <div className="room-section-head">
          <b>In this room</b>
          <small>{members.length} listening</small>
        </div>
        <div className="room-members">
          {members.map((member) => (
            <span key={member.clientId} className="room-member" title={member.clientId}>
              <span
                className={`room-avatar${member.clientId === ownId ? " room-avatar-self" : ""}`}
                style={{ background: avatarColor(member.clientId) }}
              >
                {avatarInitial(member.clientId)}
              </span>
              <small>
                {member.clientId === ownId
                  ? "You"
                  : member.isHost
                    ? "Host"
                    : member.clientId.slice(0, 8)}
              </small>
              {member.isHost && <span className="room-host-pill">HOST</span>}
            </span>
          ))}
        </div>
      </section>

      <section className="room-card room-invite" aria-label="Invite friends">
        <div className="room-invite-head">
          <b>Invite friends</b>
          <small>Anyone with this link joins this room instantly — no account needed.</small>
        </div>
        <div className="room-invite-row">
          <code title={buildRoomShareUrl(code)}>{buildRoomShareUrl(code)}</code>
          <button type="button" className="app-info-button primary" onClick={() => void copyInvite()}>
            {copied ? <Check size={14} /> : <Users size={14} />}{" "}
            {copied ? "Link copied!" : "Click here to copy the invite link"}
          </button>
        </div>
      </section>

      {track ? (
        <div className="room-card room-now">
          <TrackArtwork className="room-now-art" track={track} alt="" loading="lazy" />
          <div className="room-now-meta">
            <b title={track.title}>{track.title}</b>
            <small>{track.channelTitle}</small>
          </div>
          <div className="room-now-controls">
            <button type="button" aria-label="Rewind 10 seconds" title="Rewind 10s" onClick={onRewind}>
              <Rewind size={19} fill="currentColor" />
            </button>
            <button
              type="button"
              className="music-play-button"
              aria-label={buffering ? "Loading" : playing ? "Pause" : "Play"}
              disabled={buffering}
              onClick={onTogglePlayback}
            >
              {buffering ? (
                <LoaderCircle className="spinner" size={20} />
              ) : playing ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" />
              )}
            </button>
          </div>
          <div className="room-progress" aria-hidden="true">
            <span>{formatTime(snapshot?.position ?? null)}</span>
            <div className="room-progress-bar">
              <span style={{ width: `${progressPercent}%` }} />
            </div>
            <span>{formatTime(duration || null)}</span>
          </div>
        </div>
      ) : (
        <div className="room-empty">
          <Music2 size={26} aria-hidden="true" />
          <b>No track yet</b>
          <span>Search together below and pick a song — it plays for everyone.</span>
        </div>
      )}

      <form className="room-search" onSubmit={(e) => void submitSearch(e)}>
        <div className="room-search-field">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search together — results sync for everyone…"
            aria-label="Search music together"
          />
        </div>
        <button type="submit" className="app-info-button primary" disabled={searching || !query.trim()}>
          {searching ? "Searching…" : "Search"}
        </button>
      </form>

      {results && (
        <div className="room-results">
          {results.length === 0 ? (
            <p className="room-empty">No results for that search.</p>
          ) : (
            results.map((result) => (
              <button
                key={result.id}
                type="button"
                className="room-result-row"
                onClick={() => void onPlayInRoom(result)}
              >
                <TrackArtwork className="room-result-art" track={result} alt="" loading="lazy" />
                <span className="room-result-meta">
                  <b title={result.title}>{result.title}</b>
                  <small>{result.channelTitle}</small>
                </span>
                <span className="room-result-duration">{formatTime(result.duration ?? 0)}</span>
                <Play size={15} fill="currentColor" aria-hidden="true" />
              </button>
            ))
          )}
        </div>
      )}

      <div className="room-actions">
        <button type="button" className="app-info-button" onClick={onBack}>
          <ArrowLeft size={13} /> Back
        </button>
        <button type="button" className="app-info-button danger" onClick={onLeaveRoom}>
          <X size={13} /> {isHost ? "Close room" : "Leave room"}
        </button>
      </div>
    </section>
  );
}
