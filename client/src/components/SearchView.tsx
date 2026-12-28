"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { TrackResult } from "../lib/tracks";
import type { Playlist } from "../utils/library";
import {
  buildSearchSuggestions,
  filterSearchTracks,
  rankSearchResults,
  searchLocalLibrary,
  type SearchFilter,
} from "../lib/search";
import SongsLoading from "./SongsLoading";
import TrackRow from "./TrackRow";

const FILTERS: { id: SearchFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "library", label: "Your library" },
  { id: "official", label: "Official" },
];

export default function SearchView({
  query,
  onQueryChange,
  currentId,
  isPlaying,
  loadingId,
  likedIds,
  recentSearches,
  likedTracks,
  recentlyPlayed,
  playlists,
  trendingChips,
  onSearch,
  onPlayTrack,
  onToggleLike,
  onAddToPlaylist,
  onPlayNext,
  onAddToQueue,
  onDownload,
  onOpenPlaylist,
  onClearRecentSearches,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  currentId: string | null;
  isPlaying: boolean;
  loadingId: string | null;
  likedIds: ReadonlySet<string>;
  recentSearches: string[];
  likedTracks: readonly TrackResult[];
  recentlyPlayed: readonly TrackResult[];
  playlists: readonly Playlist[];
  trendingChips: string[];
  onSearch: (query: string) => Promise<TrackResult[]>;
  onPlayTrack: (track: TrackResult) => void;
  onToggleLike: (track: TrackResult) => void;
  onAddToPlaylist: (track: TrackResult) => void;
  onPlayNext?: (track: TrackResult) => void;
  onAddToQueue?: (track: TrackResult) => void;
  onDownload: (track: TrackResult) => void;
  onOpenPlaylist: (id: string) => void;
  onClearRecentSearches?: () => void;
}) {
  const [remoteState, setRemoteState] = useState<{
    key: string;
    tracks: TrackResult[];
    error: string;
  }>({ key: "", tracks: [], error: "" });
  const [filter, setFilter] = useState<SearchFilter>("all");
  const [retryCount, setRetryCount] = useState(0);
  const requestRef = useRef(0);

  const trimmed = query.trim();
  const local = useMemo(
    () =>
      searchLocalLibrary(trimmed, {
        liked: likedTracks,
        playlists: [...playlists],
        recentlyPlayed,
      }),
    [trimmed, likedTracks, playlists, recentlyPlayed],
  );

  const searchKey = `${trimmed}#${retryCount}`;
  const remoteSettled = remoteState.key === searchKey;
  const remoteTracks = useMemo(
    () => (remoteSettled ? remoteState.tracks : []),
    [remoteSettled, remoteState.tracks],
  );
  const error = remoteSettled ? remoteState.error : "";
  const searching = trimmed.length >= 2 && !remoteSettled;

  useEffect(() => {
    if (trimmed.length < 2) {
      requestRef.current += 1;
      return;
    }
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    const timer = window.setTimeout(() => {
      void onSearch(trimmed)
        .then((tracks) => {
          if (requestRef.current !== requestId) return;
          setRemoteState({ key: searchKey, tracks, error: "" });
        })
        .catch((reason: unknown) => {
          if (requestRef.current !== requestId) return;
          setRemoteState({
            key: searchKey,
            tracks: [],
            error: reason instanceof Error ? reason.message : "Search failed.",
          });
        });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [trimmed, onSearch, searchKey]);

  const recentIds = useMemo(
    () => new Set(recentlyPlayed.map((track) => track.id)),
    [recentlyPlayed],
  );
  const rankOptions = useMemo(
    () => ({ likedIds, recentIds }),
    [likedIds, recentIds],
  );

  const suggestions = useMemo(
    () =>
      buildSearchSuggestions(trimmed, {
        recentSearches,
        tracks: local.tracks,
      }),
    [trimmed, recentSearches, local.tracks],
  );

  const merged = useMemo(() => {
    const localIds = new Set(local.tracks.map((track) => track.id));
    const remote = rankSearchResults(
      remoteTracks.filter((track) => !localIds.has(track.id)),
      trimmed,
      rankOptions,
    );
    return [...local.tracks, ...remote];
  }, [local.tracks, remoteTracks, trimmed, rankOptions]);

  const visible = useMemo(
    () => filterSearchTracks(merged, filter, rankOptions),
    [merged, filter, rankOptions],
  );

  const matchedPlaylists = playlists.filter((playlist) =>
    local.playlistIds.includes(playlist.id),
  );

  const rowProps = (track: TrackResult) => ({
    current: track.id === currentId,
    playing: track.id === currentId && isPlaying,
    liked: likedIds.has(track.id),
    loading: loadingId === track.id,
    onPlay: () => onPlayTrack(track),
    onToggleLike: () => onToggleLike(track),
    onAddToPlaylist: () => onAddToPlaylist(track),
    onPlayNext: onPlayNext ? () => onPlayNext(track) : undefined,
    onAddToQueue: onAddToQueue ? () => onAddToQueue(track) : undefined,
    onDownload: () => onDownload(track),
  });

  return (
    <section className="search-view" aria-label="Search">
      {!trimmed && (
        <div className="search-start">
          <p className="search-start-hint">
            <Search size={16} aria-hidden="true" />
            Search songs, artists or genres — results from your library appear
            instantly. Press <kbd>/</kbd> anywhere to search.
          </p>
          {recentSearches.length > 0 && (
            <div className="search-recents" aria-label="Recent searches">
              <span className="eyebrow">RECENT SEARCHES</span>
              {onClearRecentSearches && (
                <button
                  type="button"
                  className="search-clear-recents"
                  onClick={onClearRecentSearches}
                >
                  <X size={12} aria-hidden="true" /> Clear
                </button>
              )}
              <div>
                {recentSearches.map((recent) => (
                  <button
                    key={recent}
                    type="button"
                    onClick={() => onQueryChange(recent)}
                  >
                    {recent}
                  </button>
                ))}
              </div>
            </div>
          )}
          {trendingChips.length > 0 && (
            <div className="search-recents" aria-label="Trending">
              <span className="eyebrow">TRENDING FOR YOU</span>
              <div>
                {trendingChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => onQueryChange(chip)}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {trimmed && (
        <>
          <div className="search-filter-row" role="group" aria-label="Filter results">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={filter === item.id ? "active" : ""}
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
            <span className="search-status" aria-live="polite">
              {searching
                ? "Searching…"
                : error
                  ? ""
                  : `${visible.length} result${visible.length === 1 ? "" : "s"}`}
            </span>
          </div>

          {suggestions.length > 0 && (
            <div className="search-suggestions" aria-label="Suggestions">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onQueryChange(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}

          {matchedPlaylists.length > 0 && filter === "all" && (
            <div className="search-playlist-hits">
              <span className="eyebrow">PLAYLISTS</span>
              {matchedPlaylists.map((playlist) => (
                <button
                  key={playlist.id}
                  type="button"
                  onClick={() => onOpenPlaylist(playlist.id)}
                >
                  {playlist.name}
                  <small>{playlist.tracks.length} tracks</small>
                </button>
              ))}
            </div>
          )}

          {error && local.tracks.length === 0 && (
            <div className="search-error-box" role="alert">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => setRetryCount((count) => count + 1)}
              >
                Try again
              </button>
            </div>
          )}
          {error && local.tracks.length > 0 && (
            <p className="search-error" role="alert">
              {error} Showing your library matches meanwhile.
            </p>
          )}

          <div className="search-results">
            {visible.map((track) => {
              const inLibrary = local.tracks.some((item) => item.id === track.id);
              return (
                <div key={track.id}>
                  {inLibrary && (
                    <span className="search-library-tag">In your library</span>
                  )}
                  <TrackRow track={track} {...rowProps(track)} />
                </div>
              );
            })}
            {searching && visible.length === 0 && (
              <SongsLoading variant="list" count={4} />
            )}
            {!searching && !error && trimmed.length >= 2 && visible.length === 0 && (
              <div className="search-empty-box">
                <p>No matches for “{trimmed}” yet.</p>
                <p>Try just the artist name, or a genre like “amapiano”.</p>
                {trendingChips.length > 0 && (
                  <div>
                    {trendingChips.slice(0, 4).map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => onQueryChange(chip)}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {trimmed.length === 1 && visible.length === 0 && (
              <p className="search-empty">Keep typing to search YouTube…</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
