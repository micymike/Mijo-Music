"use client";

import { useCallback, useMemo, useState } from "react";
import type { TrackResult } from "../lib/tracks";
import {
  addTrackToPlaylist,
  createLibrary,
  createPlaylist,
  deletePlaylist,
  getPlaylist,
  isLiked,
  loadLibrary,
  removeTrackFromPlaylist,
  renamePlaylist,
  saveLibrary,
  toggleLikedTrack,
  type MusicLibrary,
} from "../utils/library";

export function useLibrary() {
  const [library, setLibrary] = useState<MusicLibrary>(() =>
    typeof window === "undefined"
      ? createLibrary()
      : loadLibrary(window.localStorage),
  );

  const update = useCallback((next: MusicLibrary) => {
    setLibrary(next);
    if (typeof window !== "undefined") {
      saveLibrary(window.localStorage, next);
    }
  }, []);

  const toggleLike = useCallback(
    (track: TrackResult) => {
      update(toggleLikedTrack(library, track));
    },
    [library, update],
  );

  const createNewPlaylist = useCallback(
    (name: string, tracks: TrackResult[] = []): string => {
      const result = createPlaylist(library, name, tracks);
      update(result.library);
      return result.id;
    },
    [library, update],
  );

  const rename = useCallback(
    (id: string, name: string) => {
      update(renamePlaylist(library, id, name));
    },
    [library, update],
  );

  const removePlaylist = useCallback(
    (id: string) => {
      update(deletePlaylist(library, id));
    },
    [library, update],
  );

  const addToPlaylist = useCallback(
    (id: string, track: TrackResult) => {
      update(addTrackToPlaylist(library, id, track));
    },
    [library, update],
  );

  const removeFromPlaylist = useCallback(
    (id: string, trackId: string) => {
      update(removeTrackFromPlaylist(library, id, trackId));
    },
    [library, update],
  );

  return useMemo(
    () => ({
      library,
      likedIds: new Set(library.liked.map((track) => track.id)),
      isLiked: (id: string) => isLiked(library, id),
      toggleLike,
      getPlaylist: (id: string) => getPlaylist(library, id),
      createPlaylist: createNewPlaylist,
      renamePlaylist: rename,
      deletePlaylist: removePlaylist,
      addToPlaylist,
      removeFromPlaylist,
    }),
    [
      library,
      toggleLike,
      createNewPlaylist,
      rename,
      removePlaylist,
      addToPlaylist,
      removeFromPlaylist,
    ],
  );
}
