"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TrackResult } from "../lib/tracks";
import {
  loadTasteDraft,
  loadTasteProfile,
  MINIMUM_SELECTED_GENRES,
  recordTastePlay,
  recordTasteSearch,
  normalizeTasteProfile,
  saveTasteProfile,
  type GenreId,
  type TasteProfile,
} from "../utils/tasteProfile";
import {
  importedPlayToTrack,
  type ImportedPlay,
} from "../lib/importHistory";
import { getClientId } from "../lib/analytics";
import { fetchServerTaste, pushServerTaste } from "../lib/tasteSync";

const RECENTLY_PLAYED_KEY = "alhan-dj:recently-played:v1";

export type TasteProfileWithHistory = TasteProfile & {
  recentlyPlayed: TrackResult[];
};

function loadRecentlyPlayed(): TrackResult[] {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(
      window.localStorage.getItem(RECENTLY_PLAYED_KEY) ?? "[]",
    ) as unknown;
    return Array.isArray(value) ? (value as TrackResult[]) : [];
  } catch {
    return [];
  }
}

const emptyProfile = (): TasteProfile => ({
  selectedGenres: [],
  genreAffinities: {},
  artistAffinities: {},
  recentSearches: [],
});

export function useTasteProfile(initialProfile?: TasteProfile | null) {
  const [profile, setProfile] = useState<TasteProfileWithHistory>(() => {
    return {
      ...(initialProfile ?? emptyProfile()),
      recentlyPlayed: [],
    };
  });
  const profileRef = useRef(profile);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored =
        loadTasteDraft(window.localStorage) ??
        loadTasteProfile(window.localStorage);
      let next = {
        ...(stored ?? profileRef.current),
        recentlyPlayed: loadRecentlyPlayed(),
      };
      // Fresh device/browser (no local profile): adopt the server-side
      // taste synced under this browser's anonymous client id, if any.
      if (!stored) {
        const remote = await fetchServerTaste(getClientId());
        const normalized = remote ? normalizeTasteProfile(remote) : null;
        if (normalized && !cancelled) {
          next = { ...normalized, recentlyPlayed: next.recentlyPlayed };
        }
      }
      if (cancelled) return;
      profileRef.current = next;
      setProfile(next);
      setIsLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persist = useCallback((next: TasteProfileWithHistory) => {
    profileRef.current = next;
    setProfile(next);
    if (typeof window === "undefined") return;
    const coreProfile: TasteProfile = {
      selectedGenres: next.selectedGenres,
      genreAffinities: next.genreAffinities,
      artistAffinities: next.artistAffinities,
      recentSearches: next.recentSearches,
    };
    saveTasteProfile(window.localStorage, coreProfile);
    // Debounced server sync (cross-device continuity; local stays primary).
    pushServerTaste(coreProfile);
    window.localStorage.setItem(
      RECENTLY_PLAYED_KEY,
      JSON.stringify(next.recentlyPlayed.slice(0, 20)),
    );
  }, []);

  const updateProfile = useCallback(
    (next: TasteProfile) => {
      persist({ ...next, recentlyPlayed: profileRef.current.recentlyPlayed });
    },
    [persist],
  );

  const setSelectedGenres = useCallback(
    (genres: GenreId[]) => {
      const current = profileRef.current;
      persist({ ...current, selectedGenres: [...new Set(genres)] });
    },
    [persist],
  );

  const toggleGenre = useCallback(
    (genre: GenreId) => {
      const current = profileRef.current;
      const selectedGenres = current.selectedGenres.includes(genre)
        ? current.selectedGenres.filter((item) => item !== genre)
        : [...current.selectedGenres, genre];
      persist({ ...current, selectedGenres });
    },
    [persist],
  );

  const recordSearch = useCallback(
    (query: string) => {
      const current = profileRef.current;
      const nextProfile = recordTasteSearch(current, query);
      persist({ ...nextProfile, recentlyPlayed: current.recentlyPlayed });
    },
    [persist],
  );

  const recordPlayed = useCallback(
    (track: TrackResult) => {
      const current = profileRef.current;
      const nextProfile = recordTastePlay(current, track);
      persist({
        ...nextProfile,
        recentlyPlayed: [
          track,
          ...current.recentlyPlayed.filter((item) => item.id !== track.id),
        ].slice(0, 20),
      });
    },
    [persist],
  );

  // Batch-ingest imported listening history (YouTube/Spotify exports) into
  // genre + artist affinities without touching recently-played.
  const importTaste = useCallback(
    (entries: ImportedPlay[]) => {
      const current = profileRef.current;
      let next: TasteProfile = current;
      for (const entry of entries) {
        next = recordTastePlay(next, importedPlayToTrack(entry));
      }
      persist({ ...next, recentlyPlayed: current.recentlyPlayed });
    },
    [persist],
  );

  const clearRecentlyPlayed = useCallback(() => {
    const current = profileRef.current;
    persist({ ...current, recentlyPlayed: [] });
  }, [persist]);

  const clearRecentSearches = useCallback(() => {
    const current = profileRef.current;
    persist({ ...current, recentSearches: [] });
  }, [persist]);

  const hasCompletedTaste =
    profile.selectedGenres.length >= MINIMUM_SELECTED_GENRES;

  return useMemo(
    () => ({
      profile,
      isLoaded,
      hasCompletedTaste,
      updateProfile,
      setSelectedGenres,
      toggleGenre,
      recordSearch,
      recordPlayed,
      importTaste,
      clearRecentlyPlayed,
      clearRecentSearches,
    }),
    [
      profile,
      isLoaded,
      hasCompletedTaste,
      updateProfile,
      setSelectedGenres,
      toggleGenre,
      recordSearch,
      recordPlayed,
      importTaste,
      clearRecentlyPlayed,
      clearRecentSearches,
    ],
  );
}
