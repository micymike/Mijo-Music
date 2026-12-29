"use client";

import {
  Bot,
  Check,
  ChevronRight,
  Download,
  Heart,
  LoaderCircle,
  Menu,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  MusicEngine,
  type MusicSnapshot,
} from "../lib/audio/AudioEngine";
import { getEcosystemArtist, EcosystemQueueManager } from "../utils/ecosystemQueue";
import { buildGenreMix, rankFreshTracks } from "../utils/mijoAlgorithm";
import {
  getTrackArtist,
  normalizeArtistName,
  normalizeTrack,
} from "../lib/tracks";
import type { AiSetQueueItem, TrackFx } from "../lib/aiDj";
import {
  importedPlayToTrack,
  parseImportHistory,
  parseSongListText,
  type ImportedPlay,
  type ImportSummary,
} from "../lib/importHistory";
import { decodePlaylistShareHash } from "../lib/share";
import {
  buildRoomShareUrl,
  createRoom,
  fetchRoomState,
  joinRoom,
  leaveRoom,
  parseRoomCode,
  sendRoomCommand,
  subscribeRoom,
  type RoomMember,
  type RoomState,
} from "../lib/room";
import RoomView from "./RoomView";
import { trackEvent } from "../lib/analytics";
import AiDjPanel from "./AiDjPanel";
import AboutPanel from "./AboutPanel";
import CollectionView from "./CollectionView";
import GenreIcon, { genreAccent } from "./GenreIcon";
import NowPlayingView from "./NowPlayingView";
import PlayerBar from "./PlayerBar";
import PlaylistDialog from "./PlaylistDialog";
import QueueView from "./QueueView";
import SearchView from "./SearchView";
import SettingsPanel from "./SettingsPanel";
import SoundView from "./SoundView";
import Sidebar from "./Sidebar";
import TrackArtwork from "./TrackArtwork";
import GenreOnboarding from "./GenreOnboarding";
import SongsLoading from "./SongsLoading";
import type { TrackResult } from "../lib/tracks";
import {
  GENRES,
  genreLabel,
  genreQuery,
  getTrendingGenreIds,
  MINIMUM_SELECTED_GENRES,
  prioritizedSelectedGenres,
  scoreTrackTaste,
  inferTrackGenres,
  topArtists,
  type GenreId,
  type TasteProfile,
} from "../utils/tasteProfile";
import {
  createPlaybackSettings,
  loadPlaybackSettings,
  savePlaybackSettings,
  type PlaybackSettings,
} from "../utils/playbackSettings";
import {
  loadOptimizerSettings,
  saveOptimizerSettings,
} from "../utils/optimizerSettings";
import { useLibrary } from "../hooks/useLibrary";
import { useTasteProfile } from "../hooks/useTasteProfile";
import {
  apiUrl,
  apiRequest,
  ApiRequestError,
} from "../lib/api";
import {
  clearPlaybackSession,
  isResumable,
  loadPlaybackSession,
  savePlaybackSession,
  type PlaybackSession,
} from "../utils/playbackSession";
import { parseTrackDisplay } from "../lib/search";

const TASTE_PROMPTED_KEY = "alhan-dj:taste-prompted:v1";
const BOT_ACTIVATED_KEY = "alhanBotActivated";
const APP_THEME_KEY = "alhan-dj:theme:v1";
const APP_THEME_EVENT = "alhan-dj:theme-change";
const SEARCH_SESSION_CACHE_PREFIX = "alhan-dj:search-cache:v1:";
const SEARCH_SESSION_CACHE_TTL_MS = 15 * 60 * 1000;

function getAppThemeSnapshot(): AppTheme {
  try {
    return window.localStorage.getItem(APP_THEME_KEY) === "light"
      ? "light"
      : "dark";
  } catch {
    return document.documentElement.dataset.theme === "light" ? "light" : "dark";
  }
}

function subscribeToAppTheme(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(APP_THEME_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(APP_THEME_EVENT, onChange);
  };
}

function getGreetingSnapshot(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "GOOD MORNING";
  if (hour < 18) return "GOOD AFTERNOON";
  return "GOOD EVENING";
}

function subscribeToGreeting(): () => void {
  return () => {};
}

function readSessionSearchCache(cacheKey: string): TrackResult[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(
      SEARCH_SESSION_CACHE_PREFIX + cacheKey,
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      createdAt?: number;
      tracks?: TrackResult[];
    };
    if (
      typeof parsed.createdAt !== "number" ||
      Date.now() - parsed.createdAt >= SEARCH_SESSION_CACHE_TTL_MS ||
      !Array.isArray(parsed.tracks)
    ) {
      window.sessionStorage.removeItem(SEARCH_SESSION_CACHE_PREFIX + cacheKey);
      return null;
    }
    return parsed.tracks;
  } catch {
    return null;
  }
}

function writeSessionSearchCache(cacheKey: string, tracks: TrackResult[]) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      SEARCH_SESSION_CACHE_PREFIX + cacheKey,
      JSON.stringify({ createdAt: Date.now(), tracks }),
    );
  } catch {
    // sessionStorage may be unavailable or full; in-memory caching still works.
  }
}

type AppTheme = "light" | "dark";

export type AppView =
  | { name: "home" }
  | { name: "search" }
  | { name: "playlist"; id: string }
  | { name: "liked" }
  | { name: "queue" }
  | { name: "sound" }
  | { name: "settings" }
  | { name: "room" }
  | { name: "about" };

type PlayContext =
  | { type: "radio" }
  | { type: "playlist"; id: string }
  | { type: "liked" }
  | { type: "aiset" };


export default function AppShell() {
  const voiceDuckVolumeRef = useRef<number | null>(null);
  const [musicEngine, setMusicEngine] = useState<MusicEngine | null>(null);
  const musicEngineRef = useRef<MusicEngine | null>(null);
  const [musicSnapshot, setMusicSnapshot] = useState<MusicSnapshot | null>(null);
  const [queueManager] = useState(() => new EcosystemQueueManager());
  const [ecosystemQueue, setEcosystemQueue] = useState(() =>
    queueManager.getSnapshot(),
  );
  const [view, setView] = useState<AppView>({ name: "home" });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [playlistDialogTrack, setPlaylistDialogTrack] =
    useState<TrackResult | null>(null);
  const [playContext, setPlayContext] = useState<PlayContext>({ type: "radio" });
  const localFileInputRef = useRef<HTMLInputElement>(null);
  const theme = useSyncExternalStore(
    subscribeToAppTheme,
    getAppThemeSnapshot,
    (): AppTheme => "dark",
  );
  const taste = useTasteProfile();
  const library = useLibrary();
  const tasteProfile =
    taste.profile.selectedGenres.length >= MINIMUM_SELECTED_GENRES
      ? taste.profile
      : null;
  const tasteProfileRef = useRef(tasteProfile);
  const recordTasteSearch = taste.recordSearch;
  const recordTastePlay = taste.recordPlayed;
  const [genreOnboardingOpen, setGenreOnboardingOpen] = useState(false);
  const [selectingGenres, setSelectingGenres] = useState(false);
  const [genreShelf, setGenreShelf] = useState<GenreId | null>(null);
  const [genreShelfTracks, setGenreShelfTracks] = useState<TrackResult[]>([]);
  const [genreShelfLoading, setGenreShelfLoading] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState("");
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [roomIsHost, setRoomIsHost] = useState(false);
  const [roomMembers, setRoomMembers] = useState(0);
  const [roomMembersList, setRoomMembersList] = useState<RoomMember[]>([]);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const roomRef = useRef<{ code: string | null; isHost: boolean }>({
    code: null,
    isHost: false,
  });
  useEffect(() => {
    roomRef.current = { code: roomCode, isHost: roomIsHost };
  }, [roomCode, roomIsHost]);
  const [trendingTracks, setTrendingTracks] = useState<TrackResult[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [mixes, setMixes] = useState<
    { genre: GenreId; tracks: TrackResult[] }[]
  >([]);
  const [mixesLoading, setMixesLoading] = useState(false);
  const [playback, setPlayback] = useState<PlaybackSettings>(() =>
    typeof window === "undefined"
      ? createPlaybackSettings()
      : loadPlaybackSettings(window.localStorage),
  );
  const [homeSearchTracks, setHomeSearchTracks] = useState<TrackResult[]>([]);
  const [homeSearchLoading, setHomeSearchLoading] = useState(false);
  const [homeSearchText, setHomeSearchText] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState(0);
  const sleepTimerRef = useRef<number | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [resumeCandidate, setResumeCandidate] = useState<PlaybackSession | null>(null);
  const resumeCheckedRef = useRef(false);
  const [genrePreviewTracks, setGenrePreviewTracks] = useState<
    Partial<Record<GenreId, TrackResult>>
  >({});
  const [error, setError] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [botActivated, setBotActivated] = useState(false);
  const [aiQueue, setAiQueue] = useState<AiSetQueueItem[]>([]);
  const [aiQueueIndex, setAiQueueIndex] = useState(-1);
  const aiSetRef = useRef<{
    items: AiSetQueueItem[];
    index: number;
    active: boolean;
  }>({ items: [], index: -1, active: false });
  const prefetchedNextTrackRef = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const changeTheme = (nextTheme: AppTheme) => {
    document.documentElement.dataset.theme = nextTheme;
    try {
      window.localStorage.setItem(APP_THEME_KEY, nextTheme);
    } catch {
      // The selected theme still applies for this session if storage is unavailable.
    }
    window.dispatchEvent(new Event(APP_THEME_EVENT));
  };

  useEffect(() => {
    // Warm up the API connection on startup; failures surface when the user acts.
    trackEvent("app_open");
    void apiRequest("/api/health", { cache: "no-store" }).catch(() => {});
  }, []);

  useEffect(() => {
    const music = new MusicEngine();
    const savedOptimizer =
      typeof window === "undefined"
        ? null
        : loadOptimizerSettings(window.localStorage);
    if (savedOptimizer) music.applyOptimizerSettings(savedOptimizer);
    const reportMusicPlaybackError = async () => {
      const trackId = musicEngineRef.current?.getSnapshot().trackId;
      if (!trackId) {
        setError("This track could not be played. Try another track.");
        return;
      }

      try {
        await apiRequest(
          `/api/stream/${encodeURIComponent(trackId)}`,
          undefined,
          {
            responseType: "media",
            fallbackMessage: "This track could not be played. Try another track.",
          },
        );
        // Probe succeeded: the track streams fine, so the element error was
        // transient (interrupted load/play race). Never banner an error
        // over a song that is playing.
        if (musicEngineRef.current?.getSnapshot().isPlaying) setError("");
      } catch (reason) {
        // The user may have switched tracks while the probe was in flight;
        // only banner errors that still belong to the current track.
        if (musicEngineRef.current?.getSnapshot().trackId !== trackId) return;
        setError(
          reason instanceof ApiRequestError
            ? reason.message
            : "Could not reach the audio server. Check your connection and try again.",
        );
      }
    };
    music.setOnPlaybackError(() => void reportMusicPlaybackError());
    musicEngineRef.current = music;
    let isReady = false;
    const update = () => {
      if (!isReady) {
        isReady = true;
        setMusicEngine(music);
      }
      setMusicSnapshot(music.getSnapshot());
    };
    const interval = window.setInterval(update, 100);
    return () => {
      window.clearInterval(interval);
      music.dispose();
      musicEngineRef.current = null;
    };
  }, []);

  const updatePlayback = useCallback((next: PlaybackSettings) => {
    setPlayback(next);
    if (typeof window !== "undefined") {
      savePlaybackSettings(window.localStorage, next);
    }
  }, []);

  useEffect(() => {
    const music = musicEngineRef.current;
    if (!music) return;
    music.setOptimizerLoudnessLevel(playback.normalize);
    music.setSmoothTransitions(playback.smoothTransitions);
  }, [musicEngine, playback]);

  const refresh = useCallback(() => {
    const music = musicEngineRef.current;
    if (music) setMusicSnapshot(music.getSnapshot());
  }, []);
  const persistOptimizerChange = useCallback(() => {
    refresh();
    const music = musicEngineRef.current;
    if (music && typeof window !== "undefined") {
      saveOptimizerSettings(window.localStorage, music.getSnapshot().optimizer);
    }
  }, [refresh]);
  const duckVoicePlayback = useCallback(() => {
    const music = musicEngineRef.current;
    if (!music || voiceDuckVolumeRef.current !== null) return;
    const volume = music.getSnapshot().volume;
    voiceDuckVolumeRef.current = volume;
    music.setVolume(volume * 0.75);
    refresh();
  }, [refresh]);
  const restoreVoicePlayback = useCallback(() => {
    const volume = voiceDuckVolumeRef.current;
    if (volume === null) return;
    voiceDuckVolumeRef.current = null;
    musicEngineRef.current?.setVolume(volume);
    refresh();
  }, [refresh]);
  const mediaSessionActionsRef = useRef({
    play: () => {},
    pause: () => {},
  });
  useEffect(() => {
    mediaSessionActionsRef.current = {
      play: () => {
        const music = musicEngineRef.current;
        if (!music) return;
        void music
          .resume()
          .then(() => {
            music.play();
            refresh();
          })
          .catch((reason: unknown) => {
            setError(
              reason instanceof Error
                ? reason.message
                : "Could not resume playback from the headphone controls.",
            );
          });
      },
      pause: () => {
        musicEngineRef.current?.pause();
        refresh();
      },
    };
  }, [refresh]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const playHandler = () => mediaSessionActionsRef.current.play();
    const pauseHandler = () => mediaSessionActionsRef.current.pause();
    const register = (
      action: "play" | "pause",
      handler: MediaSessionActionHandler | null,
    ) => {
      try {
        session.setActionHandler(action, handler);
      } catch (reason) {
        if (reason instanceof Error && reason.name === "NotSupportedError") {
          return;
        }
        console.warn(
          `[media-session] Could not register the ${action} action.`,
          reason,
        );
      }
    };

    register("play", playHandler);
    register("pause", pauseHandler);
    return () => {
      register("play", null);
      register("pause", null);
      session.metadata = null;
      session.playbackState = "none";
    };
  }, []);

  const mediaTrackId = musicSnapshot?.trackId;
  const mediaTitle = musicSnapshot?.title;
  const mediaArtist = musicSnapshot?.channelTitle;
  const mediaArtwork = musicSnapshot?.thumbnail;
  const mediaIsPlaying = musicSnapshot?.isPlaying ?? false;

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    if (!mediaTrackId || !mediaTitle) {
      session.metadata = null;
      session.playbackState = "none";
      return;
    }

    if (typeof MediaMetadata !== "undefined") {
      session.metadata = new MediaMetadata({
        title: mediaTitle,
        artist: mediaArtist ?? "MiJo Music",
        album: "MiJo Music",
        artwork: mediaArtwork ? [{ src: mediaArtwork }] : [],
      });
    }
    session.playbackState = mediaIsPlaying ? "playing" : "paused";
  }, [
    mediaArtist,
    mediaArtwork,
    mediaIsPlaying,
    mediaTitle,
    mediaTrackId,
  ]);

  const refreshEcosystemQueue = useCallback(() => {
    setEcosystemQueue(queueManager.getSnapshot());
  }, [queueManager]);

  useEffect(() => {
    const activePlayback = musicSnapshot;
    if (
      !activePlayback?.trackId ||
      !activePlayback.isPlaying ||
      activePlayback.duration <= 0
    ) {
      return;
    }

    const remaining = activePlayback.duration - activePlayback.position;
    if (
      activePlayback.position < activePlayback.duration * 0.5 &&
      remaining > 20
    ) {
      return;
    }

    const nextTrack = queueManager.peekNext();
    if (!nextTrack) return;
    const prefetchKey = `${activePlayback.trackId}:${nextTrack.id}`;
    if (prefetchedNextTrackRef.current === prefetchKey) return;
    prefetchedNextTrackRef.current = prefetchKey;

    void apiRequest(
      "/api/stream/prefetch",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId: nextTrack.id }),
      },
      { retryGateway: true, fallbackMessage: "Could not prefetch the next track." },
    )
      .catch((reason: unknown) => {
        console.warn(
          "[playback] Could not prefetch the next ecosystem track:",
          reason instanceof Error ? reason.message : reason,
        );
      });
  }, [musicSnapshot, queueManager]);

  const updateTasteProfile = useCallback(
    (profile: TasteProfile) => {
      taste.updateProfile(profile);
      setGenreOnboardingOpen(false);
    },
    [taste],
  );

  useEffect(() => {
    tasteProfileRef.current = tasteProfile;
    queueManager.setTasteProfile(tasteProfile);
  }, [queueManager, tasteProfile]);

  useEffect(() => {
    if (!taste.isLoaded || taste.hasCompletedTaste) return;
    let alreadyPrompted = false;
    try {
      alreadyPrompted =
        window.localStorage.getItem(TASTE_PROMPTED_KEY) === "1";
    } catch {
      alreadyPrompted = false;
    }
    if (alreadyPrompted) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(TASTE_PROMPTED_KEY, "1");
      } catch {
        // storage may be unavailable; still show the prompt for this session
      }
      setGenreOnboardingOpen(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [taste.hasCompletedTaste, taste.isLoaded]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setBotActivated(
          window.localStorage.getItem(BOT_ACTIVATED_KEY) === "true",
        );
      } catch {
        setBotActivated(false);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const activateBot = useCallback(() => {
    try {
      window.localStorage.setItem(BOT_ACTIVATED_KEY, "true");
    } catch {
      // activation still applies for this session when storage is unavailable
    }
    setBotActivated(true);
  }, []);

  const deactivateBot = useCallback(() => {
    try {
      window.localStorage.removeItem(BOT_ACTIVATED_KEY);
    } catch {
      // ignore unavailable storage
    }
    setBotActivated(false);
    setAiOpen(false);
  }, []);

  const loadLocalFile = useCallback(
    async (file: File) => {
      const music = musicEngineRef.current;
      if (!music) return;
      setError("");
      setLoadingId(`local-${file.name}`);
      try {
        await music.resume();
        await music.loadFile(file);
        setPlayContext({ type: "radio" });
        queueManager.clear();
        refreshEcosystemQueue();
        music.play();
        setMusicSnapshot(music.getSnapshot());
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not decode the audio file.",
        );
      } finally {
        setLoadingId(null);
      }
    },
    [queueManager, refreshEcosystemQueue],
  );

  const addLocalFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const file = Array.from(fileList).find(
      (candidate) =>
        [
          "audio/mpeg",
          "audio/mp3",
          "audio/wav",
          "audio/x-wav",
          "audio/mp4",
          "audio/aac",
          "audio/flac",
          "audio/ogg",
        ].includes(candidate.type) || /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(candidate.name),
    );
    if (!file) {
      setError("That file is not a supported audio format.");
      return;
    }
    void loadLocalFile(file);
  };

  const loadMusicTrack = useCallback(
    async (track: TrackResult): Promise<boolean> => {
      const music = musicEngineRef.current;
      if (!music) return false;
      prefetchedNextTrackRef.current = null;
      setLoadingId(track.id);
      setError("");
      try {
        await music.resume();
        await music.loadUrl(
          apiUrl(`/api/stream/${encodeURIComponent(track.id)}`),
          track.title,
          {
            id: track.id,
            channelTitle: track.channelTitle,
            thumbnail: track.thumbnail ?? "",
            duration: track.duration ?? undefined,
          },
        );
        recordTastePlay(track);
        music.play();
        trackEvent("play", { trackId: track.id, title: track.title });
        setMusicSnapshot(music.getSnapshot());
        return true;
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not start this track.",
        );
        return false;
      } finally {
        setLoadingId(null);
      }
    },
    [recordTastePlay],
  );

  const downloadTrack = useCallback(async (track: TrackResult) => {
    try {
      const { data } = await apiRequest<Blob>(
        `/api/download?id=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title)}`,
        undefined,
        {
          responseType: "blob",
          fallbackMessage: "The MP3 download failed. Please try again.",
        },
      );
      const objectUrl = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `${track.title.replace(/[^\w.-]+/g, "-") || "mijo-track"}.mp3`;
      link.click();
      trackEvent("download", { trackId: track.id, title: track.title });
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    } catch (reason) {
      setError(
        reason instanceof ApiRequestError
          ? reason.message
          : "The MP3 download failed. Check your connection and try again.",
      );
    }
  }, []);

  const searchRequestRef = useRef(0);
  const trackSearchCacheRef = useRef(new Map<string, Promise<TrackResult[]>>());
  const backgroundSearchChainRef = useRef<Promise<unknown>>(Promise.resolve());

  const runBackgroundSearch = useCallback(
    <T,>(task: () => Promise<T>): Promise<T> => {
      const next = backgroundSearchChainRef.current.then(() => task());
      backgroundSearchChainRef.current = next.catch(() => undefined);
      return next;
    },
    [],
  );

  const fetchTracks = useCallback(
    async (query: string): Promise<TrackResult[]> => {
      const cacheKey = query.trim().toLowerCase();
      const cached = trackSearchCacheRef.current.get(cacheKey);
      if (cached) return cached;

      const sessionCached = readSessionSearchCache(cacheKey);
      if (sessionCached) {
        const resolved = Promise.resolve(
          sessionCached.map((track) => normalizeTrack(track)),
        );
        trackSearchCacheRef.current.set(cacheKey, resolved);
        return resolved;
      }

      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 125_000);
      const request = (async () => {
        let data: { tracks?: TrackResult[] };
        try {
          const result = await apiRequest<{ tracks?: TrackResult[] }>(
            `/api/search?q=${encodeURIComponent(query)}`,
            { signal: controller.signal },
            { retryGateway: true, fallbackMessage: "YouTube search failed." },
          );
          data = result.data;
        } catch (reason) {
          if (reason instanceof DOMException && reason.name === "AbortError") {
            throw new Error(
              "YouTube search is taking longer than expected. Check yt-dlp, internet access, or try again.",
            );
          }
          throw reason instanceof Error
            ? reason
            : new Error("Could not reach the YouTube search server.");
        } finally {
          window.clearTimeout(timeout);
        }
        const tracks = (data.tracks ?? []).map((track) => normalizeTrack(track));
        writeSessionSearchCache(cacheKey, tracks);
        return tracks;
      })();

      trackSearchCacheRef.current.set(cacheKey, request);
      void request.catch(() => {
        trackSearchCacheRef.current.delete(cacheKey);
      });
      return request;
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    let startTimer = 0;

    const loadGenrePreviews = async () => {
      for (const genre of GENRES) {
        if (cancelled) break;
        try {
          const artistSeed =
            genre.aliases.find((alias) =>
              /[a-z]/i.test(alias) &&
              !["hip hop", "afrobeats", "house", "rock", "jazz", "pop", "country", "blues", "gospel", "soul", "latin", "folk", "indie", "metal", "drill", "pop music"].includes(alias.toLowerCase()),
            ) ?? genre.aliases[0];
          const tracks = await runBackgroundSearch(() =>
            cancelled
              ? Promise.resolve<TrackResult[]>([])
              : fetchTracks(`${artistSeed} ${genre.label} official music`),
          );
          if (!cancelled && tracks[0]) {
            setGenrePreviewTracks((current) => ({
              ...current,
              [genre.id]: tracks[0],
            }));
          }
        } catch {
          // Genre cards retain their Lucide icon when a preview search fails.
        }
        if (cancelled) break;
        await new Promise((resolve) => window.setTimeout(resolve, 1_500));
      }
    };

    // Keep Render's CPU free for the first playback: previews start well after
    // the primary shelf loads and then run one at a time.
    startTimer = window.setTimeout(() => {
      void loadGenrePreviews();
    }, 8_000);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
    };
  }, [fetchTracks, runBackgroundSearch]);

  const searchTracks = useCallback(
    async (query: string): Promise<TrackResult[]> => {
      recordTasteSearch(query);
      if (query.trim()) trackEvent("search", { query: query.trim() });
      return fetchTracks(query);
    },
    [fetchTracks, recordTasteSearch],
  );

  const importEntries = useCallback(
    async (entries: ImportedPlay[]): Promise<ImportSummary> => {
      if (!entries.length) {
        throw new Error("No listening history found in that import.");
      }
      const sources = new Set(entries.map((entry) => entry.source));
      // Taste seeding is instant and offline (title/artist text only).
      taste.importTaste(entries.slice(-2000));

      // Playlist: resolve up to 50 unique tracks (direct video ids first-class,
      // the rest via the normal search path).
      const resolved: TrackResult[] = [];
      const seen = new Set<string>();
      for (const entry of entries) {
        if (resolved.length >= 50) break;
        const key = entry.videoId ?? `${entry.title}|${entry.artist}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        if (entry.tasteOnly) continue;
        setImportStatus(`Resolving imported tracks… ${resolved.length} found`);
        if (entry.videoId) {
          resolved.push(importedPlayToTrack(entry));
        } else {
          try {
            const tracks = await fetchTracks(`${entry.title} ${entry.artist}`.trim());
            const first = tracks[0];
            if (first) resolved.push(first);
          } catch {
            // Unresolved entries still seeded taste above.
          }
        }
      }
      setImportStatus("");
      const sourceLabel =
        sources.size === 1
          ? sources.has("youtube")
            ? "YouTube"
            : "Spotify"
          : "Listening history";
      let playlistName: string | null = null;
      if (resolved.length) {
        playlistName = `Import — ${sourceLabel} ${new Date().toLocaleDateString()}`;
        library.createPlaylist(playlistName, resolved);
      }
      return {
        sourceLabel,
        plays: entries.length,
        artists: new Set(
          entries.map((e) => e.artist.toLowerCase()).filter(Boolean),
        ).size,
        playlistName,
        playlistTracks: resolved.length,
      };
    },
    [fetchTracks, library, taste],
  );

  const importMusicTaste = useCallback(
    async (files: File[]): Promise<ImportSummary> => {
      const entries: ImportedPlay[] = [];
      for (const file of files) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(await file.text());
        } catch {
          throw new Error(
            `"${file.name}" is not valid JSON. Choose a YouTube Takeout or Spotify history file.`,
          );
        }
        const fileEntries = parseImportHistory(parsed);
        if (!fileEntries.length) {
          throw new Error(
            `No listening history found in "${file.name}". For YouTube pick watch-history.json or liked-videos.json; for Spotify pick Streaming_History_Audio_*.json.`,
          );
        }
        entries.push(...fileEntries);
      }
      return importEntries(entries);
    },
    [importEntries],
  );

  // Spotify OAuth callback lands back here with pending entries stashed in
  // localStorage by /spotify/callback. Process once, then show Settings.
  useEffect(() => {
    let pending: ImportedPlay[] | null = null;
    try {
      const raw = window.localStorage.getItem("mijo:pending-import");
      if (raw) {
        pending = JSON.parse(raw) as ImportedPlay[];
        window.localStorage.removeItem("mijo:pending-import");
      }
    } catch {
      pending = null;
    }
    if (!pending?.length) return;
    void (async () => {
      try {
        const summary = await importEntries(pending);
        setImportStatus(
          `Imported ${summary.plays} plays from ${summary.sourceLabel} (${summary.artists} artists).${summary.playlistName ? ` Playlist "${summary.playlistName}" created with ${summary.playlistTracks} tracks.` : ""}`,
        );
        setView({ name: "settings" });
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Spotify import failed. Please try again.",
        );
      }
    })();
  }, [importEntries]);

  const importPlaylistUrl = useCallback(
    async (url: string): Promise<ImportSummary> => {
      const { data } = await apiRequest<{
        title: string | null;
        tracks: TrackResult[];
      }>(
        "/api/import-playlist",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        },
        {
          fallbackMessage:
            "Could not import that playlist. Check the link and try again.",
        },
      );
      if (!data.tracks?.length) {
        throw new Error(
          "That playlist has no importable tracks (it may be private or empty).",
        );
      }
      taste.importTaste(
        data.tracks.map((track) => ({
          source: "youtube" as const,
          title: track.title,
          artist: track.channelTitle,
          videoId: track.id,
        })),
      );
      const playlistName = `Import — ${data.title || "YouTube playlist"}`;
      library.createPlaylist(playlistName, data.tracks);
      return {
        sourceLabel: "YouTube playlist",
        plays: data.tracks.length,
        artists: new Set(data.tracks.map((t) => t.channelTitle.toLowerCase())).size,
        playlistName,
        playlistTracks: data.tracks.length,
      };
    },
    [library, taste],
  );

  const importSongList = useCallback(
    async (text: string): Promise<ImportSummary> => {
      const entries = parseSongListText(text);
      if (!entries.length) {
        throw new Error(
          "No songs found in that list. Paste one song per line, e.g. Alan Walker - Alone.",
        );
      }
      return importEntries(entries);
    },
    [importEntries],
  );

  const handleRoomSearchLocal = useCallback(
    async (query: string) => {
      const code = roomRef.current.code;
      if (code) {
        void sendRoomCommand(code, { action: "search", query }).catch(
          () => undefined,
        );
      }
      return fetchTracks(query);
    },
    [fetchTracks],
  );

  const handleRoomSearchRemote = useCallback(
    async (query: string) => fetchTracks(query),
    [fetchTracks],
  );

  const handleRoomPlay = useCallback(
    async (track: TrackResult) => {
      await loadMusicTrack(track);
      const code = roomRef.current.code;
      if (!code) return;
      const snap = musicEngineRef.current?.getSnapshot();
      await sendRoomCommand(code, {
        action: "track",
        track,
        position: snap?.position ?? 0,
        playing: true,
      }).catch(() => undefined);
    },
    [loadMusicTrack],
  );

  // Shared links: ?track=<videoId> auto-loads that track; #playlist=<encoded>
  // resolves the shared playlist into the local library and opens it.
  useEffect(() => {
    try {
      const shared = decodePlaylistShareHash(window.location.hash);
      if (shared) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search,
        );
        void (async () => {
          try {
            const resolved: TrackResult[] = [];
            for (const id of shared.ids) {
              try {
                const tracks = await fetchTracks(id);
                const found = tracks.find((t) => t.id === id) ?? tracks[0];
                if (found) resolved.push(found);
              } catch {
                // Skip unresolved tracks in shared playlists.
              }
            }
            if (resolved.length) {
              const id = library.createPlaylist(`Shared — ${shared.name}`, resolved);
              setView({ name: "playlist", id });
            }
          } catch {}
        })();
        return;
      }
      const trackId = new URLSearchParams(window.location.search).get("track");
      if (trackId && /^[\w-]{11}$/.test(trackId)) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.hash,
        );
        void (async () => {
          try {
            const tracks = await fetchTracks(trackId);
            const found = tracks.find((t) => t.id === trackId) ?? tracks[0];
            if (found) await loadMusicTrack(found);
          } catch {}
        })();
      }
    } catch {}
  }, [fetchTracks, library, loadMusicTrack]);

  // --- Collaborative listening (rooms) ---
  const applyRoomState = useCallback(
    async (state: RoomState) => {
      const music = musicEngineRef.current;
      if (!music) return;
      if (state.trackId && music.getSnapshot().trackId !== state.trackId) {
        const tracks = await fetchTracks(state.trackId);
        const found = tracks.find((t) => t.id === state.trackId);
        if (!found) return;
        await loadMusicTrack(found);
      }
      const engine = musicEngineRef.current;
      if (!engine) return;
      engine.seek(state.positionNow);
      if (state.playing) engine.play();
      else engine.pause();
    },
    [fetchTracks, loadMusicTrack],
  );

  const startRoom = useCallback(async () => {
    const music = musicEngineRef.current;
    const snap = music?.getSnapshot();
    try {
      // No track required: the room opens empty and fills up as you search
      // and play together inside it.
      const trackForRoom = snap?.trackId
        ? {
            id: snap.trackId,
            title: snap.title,
            channelTitle: snap.channelTitle ?? "",
            thumbnail: snap.thumbnail,
            duration: snap.duration || null,
            ecosystemQuery: "",
          }
        : null;
      const state = await createRoom(trackForRoom);
      setRoomCode(state.code);
      setRoomIsHost(true);
      setRoomMembers(state.members);
      setRoomMembersList(state.membersList ?? []);
      setRoomState(state);
      // One tap = create + copy invite, ready to paste to friends.
      try {
        await navigator.clipboard.writeText(buildRoomShareUrl(state.code));
      } catch {
        // Room is live regardless; the room page has a big copy button too.
      }
      if (trackForRoom) {
        await sendRoomCommand(state.code, {
          action: "track",
          track: trackForRoom,
          position: snap?.position ?? 0,
          playing: snap?.isPlaying ?? false,
        }).catch(() => undefined);
      }
      setView({ name: "room" });
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not start a listening room.",
      );
    }
  }, []);

  const leaveRoomSession = useCallback(async () => {
    const code = roomRef.current.code;
    if (code) await leaveRoom(code);
    setRoomCode(null);
    setRoomIsHost(false);
    setRoomMembers(0);
    setRoomMembersList([]);
    setRoomState(null);
    setView({ name: "home" });
  }, []);

  const handleRoomButton = useCallback(async () => {
    const code = roomRef.current.code;
    if (!code) {
      await startRoom();
      return;
    }
    try {
      await navigator.clipboard.writeText(buildRoomShareUrl(code));
    } catch {
      setError("Could not copy the invite link. Copy it from the address bar: /?room=" + code);
    }
  }, [startRoom]);

  // Join from ?room= invite links.
  useEffect(() => {
    const code = parseRoomCode(window.location.search);
    if (!code) return;
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.hash,
    );
    void (async () => {
      try {
        const state = await joinRoom(code);
        setRoomCode(code);
        setRoomIsHost(false);
        setRoomMembers(state.members);
        setRoomMembersList(state.membersList ?? []);
        setRoomState(state);
        setView({ name: "room" });
        await applyRoomState(state);
      } catch (reason) {
        setError(
          reason instanceof Error ? reason.message : "Could not join that listening room.",
        );
      }
    })();
  }, [applyRoomState]);

  // Subscribe to room state: guests apply it, host only tracks membership.
  useEffect(() => {
    if (!roomCode) return;
    const unsubscribe = subscribeRoom(
      roomCode,
      (state) => {
        setRoomMembers(state.members);
        setRoomMembersList(state.membersList ?? []);
        setRoomState(state);
        if (!roomRef.current.isHost) void applyRoomState(state);
      },
      () => {
        if (roomRef.current.isHost) return;
        setRoomCode(null);
        setRoomIsHost(false);
        setRoomMembers(0);
        setRoomMembersList([]);
        setRoomState(null);
        setView({ name: "home" });
        setError("The listening room ended (host left).");
      },
    );
    return unsubscribe;
  }, [roomCode, applyRoomState]);

  // Host broadcast: track changes, play/pause transitions, and seeks.
  useEffect(() => {
    if (!roomCode || !roomIsHost) return;
    let prev: {
      trackId: string | null;
      playing: boolean;
      position: number;
      lastSeekAt: number;
    } | null = null;
    const timer = window.setInterval(() => {
      const music = musicEngineRef.current;
      const code = roomRef.current.code;
      if (!music || !code) return;
      const snap = music.getSnapshot();
      const now = Date.now();
      const send = (command: Parameters<typeof sendRoomCommand>[1]) => {
        void sendRoomCommand(code, command).catch(() => undefined);
      };
      if (!prev || prev.trackId !== snap.trackId) {
        if (snap.trackId) {
          send({
            action: "track",
            track: {
              id: snap.trackId,
              title: snap.title,
              channelTitle: snap.channelTitle ?? "",
              thumbnail: snap.thumbnail,
              duration: snap.duration || null,
              ecosystemQuery: "",
            },
            position: snap.position,
            playing: snap.isPlaying,
          });
        }
      } else if (prev.playing && !snap.isPlaying && !snap.isBuffering) {
        send({ action: "pause", position: snap.position });
      } else if (!prev.playing && snap.isPlaying) {
        send({ action: "play", position: snap.position });
      } else if (
        snap.isPlaying &&
        Math.abs(snap.position - prev.position) > 2.5 &&
        now - prev.lastSeekAt > 1200
      ) {
        send({ action: "seek", position: snap.position });
        prev = { ...prev, lastSeekAt: now };
      }
      prev = {
        trackId: snap.trackId,
        playing: snap.isPlaying,
        position: snap.position,
        lastSeekAt: prev?.lastSeekAt ?? 0,
      };
    }, 500);
    return () => window.clearInterval(timer);
  }, [roomCode, roomIsHost]);

  // Guest drift correction: periodically compare against server truth.
  useEffect(() => {
    if (!roomCode || roomIsHost) return;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const state = await fetchRoomState(roomCode);
          const music = musicEngineRef.current;
          if (!music) return;
          const snap = music.getSnapshot();
          if (state.trackId && snap.trackId !== state.trackId) {
            await applyRoomState(state);
            return;
          }
          if (Math.abs(snap.position - state.positionNow) > 1.5) {
            music.seek(state.positionNow);
          }
          if (state.playing && !snap.isPlaying && !snap.isBuffering) music.play();
          else if (!state.playing && snap.isPlaying) music.pause();
        } catch {}
      })();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [roomCode, roomIsHost, applyRoomState]);

  const trendingGenreKey = useMemo(
    () => {
      if (taste.profile.selectedGenres.length < MINIMUM_SELECTED_GENRES) {
        return getTrendingGenreIds(taste.profile, 3).join("|");
      }
      const recentlyPlayedGenres = taste.profile.recentlyPlayed
        .slice(0, 6)
        .flatMap(inferTrackGenres);
      return [...new Set([
        ...taste.profile.selectedGenres,
        ...recentlyPlayedGenres,
      ])].slice(0, 6).join("|");
    },
    [taste.profile],
  );

  useEffect(() => {
    if (homeSearchText.trim()) return;
    const genreIds = trendingGenreKey
      .split("|")
      .filter(Boolean) as GenreId[];
    if (genreIds.length === 0) return;

    let cancelled = false;
    const collected = new Map<string, TrackResult>();

    const publish = () => {
      if (cancelled) return;
      const activeProfile = tasteProfileRef.current;
      const tracks = [...collected.values()].sort(
        (left, right) =>
          scoreTrackTaste(right, activeProfile) -
            scoreTrackTaste(left, activeProfile) ||
          left.title.localeCompare(right.title),
      );
      if (tracks.length > 0) setTrendingTracks(tracks.slice(0, 12));
    };

    const loadGenre = async (genre: GenreId) => {
      const tracks = await fetchTracks(genreQuery(genre));
      if (cancelled) return;
      for (const track of tracks) {
        if (!collected.has(track.id)) collected.set(track.id, track);
      }
      publish();
    };

    const loadPrimaryThenDeferRest = async () => {
      setTrendingLoading(true);
      let firstError: unknown = null;
      try {
        await loadGenre(genreIds[0]);
      } catch (reason) {
        firstError = reason;
      } finally {
        if (!cancelled) setTrendingLoading(false);
      }
      if (cancelled) return;
      if (collected.size === 0 && firstError) {
        setError(
          firstError instanceof Error
            ? firstError.message
            : "Could not load trending tracks.",
        );
      }

      // Only the primary shelf is fetched up front. Remaining genre shelves are
      // filled one at a time so yt-dlp stays idle when the user presses Play.
      for (const genre of genreIds.slice(1)) {
        await new Promise((resolve) => window.setTimeout(resolve, 2_500));
        if (cancelled) return;
        try {
          await runBackgroundSearch(() =>
            cancelled ? Promise.resolve() : loadGenre(genre),
          );
        } catch {
          // Secondary shelves are best-effort.
        }
      }
    };

    const timer = window.setTimeout(() => {
      void loadPrimaryThenDeferRest();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fetchTracks, homeSearchText, runBackgroundSearch, trendingGenreKey]);

  const mixGenreKey = useMemo(
    () => {
      const top = prioritizedSelectedGenres(taste.profile, 3);
      const genres = top.length > 0 ? top : getTrendingGenreIds(taste.profile, 3);
      return genres.join("|");
    },
    [taste.profile],
  );

  useEffect(() => {
    const genreIds = mixGenreKey.split("|").filter(Boolean) as GenreId[];
    let cancelled = false;
    const collected: { genre: GenreId; tracks: TrackResult[] }[] = [];

    const loadMixes = async () => {
      if (genreIds.length === 0) {
        setMixes([]);
        return;
      }
      setMixesLoading(true);
      try {
        for (const genre of genreIds) {
          if (cancelled) return;
          try {
            const pool = await runBackgroundSearch(() =>
              cancelled ? Promise.resolve<TrackResult[]>([]) : fetchTracks(genreQuery(genre)),
            );
            if (cancelled) return;
            const likedArtists = new Set(
              library.library.liked.map((track) =>
                normalizeArtistName(getTrackArtist(track)),
              ),
            );
            const tracks = buildGenreMix(
              pool,
              genre,
              { profile: tasteProfileRef.current, likedArtists },
              8,
            );
            if (tracks.length > 0) {
              collected.push({ genre, tracks });
              setMixes([...collected]);
            }
          } catch {
            // Mixes are best-effort; trending still covers discovery.
          }
          if (cancelled) return;
          await new Promise((resolve) => window.setTimeout(resolve, 2_500));
        }
      } finally {
        if (!cancelled) setMixesLoading(false);
      }
    };

    const timer = window.setTimeout(() => {
      void loadMixes();
    }, 4_000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fetchTracks, library.library, mixGenreKey, runBackgroundSearch]);

  const greeting = useSyncExternalStore(
    subscribeToGreeting,
    getGreetingSnapshot,
    () => "GOOD EVENING",
  );

  const recommendedTracks = useMemo(() => {
    const pool = [...trendingTracks, ...genreShelfTracks];
    if (pool.length === 0) return [];
    const playedIds = new Set([
      ...taste.profile.recentlyPlayed.map((track) => track.id),
      ...ecosystemQueue.playedHistory,
    ]);
    const likedArtists = new Set(
      library.library.liked.map((track) =>
        normalizeArtistName(getTrackArtist(track)),
      ),
    );
    return rankFreshTracks(
      pool,
      { profile: tasteProfile, likedArtists },
      { playedIds, limit: 6, maxPerArtist: 1 },
    );
  }, [
    trendingTracks,
    genreShelfTracks,
    taste.profile,
    tasteProfile,
    ecosystemQueue.playedHistory,
    library.library,
  ]);

  const topArtistsWithArt = useMemo(() => {
    const artists = topArtists(taste.profile, 6);
    if (artists.length === 0) return [];
    const artByArtist = new Map<string, TrackResult>();
    for (const track of [
      ...taste.profile.recentlyPlayed,
      ...library.library.liked,
    ]) {
      const key = normalizeArtistName(getTrackArtist(track));
      if (key && !artByArtist.has(key)) artByArtist.set(key, track);
    }
    return artists.map((artist) => ({
      ...artist,
      track: artByArtist.get(normalizeArtistName(artist.name)) ?? null,
    }));
  }, [taste.profile, library.library]);

  const runHomeSearch = useCallback(
    (query: string) => {
      const trimmed = query.trim();
      if (!trimmed) {
        setHomeSearchTracks([]);
        return;
      }
      const requestId = searchRequestRef.current + 1;
      searchRequestRef.current = requestId;
      setHomeSearchLoading(true);
      setGenreShelf(null);
      setGenreShelfTracks([]);
      void searchTracks(trimmed)
        .then((tracks) => {
          if (searchRequestRef.current === requestId) {
            setHomeSearchTracks(tracks);
          }
        })
        .catch((reason) => {
          if (searchRequestRef.current === requestId) {
            setError(
              reason instanceof Error
                ? reason.message
                : "Could not search tracks.",
            );
          }
        })
        .finally(() => {
          if (searchRequestRef.current === requestId) {
            setHomeSearchLoading(false);
          }
        });
    },
    [searchTracks],
  );

  useEffect(() => {
    const query = homeSearchText.trim();
    const timer = window.setTimeout(() => {
      if (!query) {
        setHomeSearchTracks([]);
        return;
      }
      runHomeSearch(query);
    }, query ? 500 : 0);
    return () => window.clearTimeout(timer);
  }, [homeSearchText, runHomeSearch]);

  const browseGenre = useCallback(
    async (genre: GenreId) => {
      if (genreShelf === genre) {
        setGenreShelf(null);
        setGenreShelfTracks([]);
        return;
      }
      setGenreShelf(genre);
      setGenreShelfTracks([]);
      setHomeSearchText("");
      setHomeSearchTracks([]);
      setGenreShelfLoading(true);
      setError("");
      recordTasteSearch(genreLabel(genre));
      try {
        const tracks = await fetchTracks(genreQuery(genre));
        setGenreShelfTracks(tracks.slice(0, 12));
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not load that genre.",
        );
      } finally {
        setGenreShelfLoading(false);
      }
    },
    [fetchTracks, genreShelf, recordTasteSearch],
  );

  const loadAiTrack = useCallback(async (
    track: TrackResult,
    fx: TrackFx,
  ): Promise<boolean> => {
    const loaded = await loadMusicTrack(track);
    if (!loaded) return false;
    if (fx.optimizer) musicEngineRef.current?.setOptimizerPreset(fx.optimizer);
    refresh();
    return true;
  }, [loadMusicTrack, refresh]);

  const refillAttempts = useRef(0);

  const fetchEcosystemCandidates = useCallback(async (seed: TrackResult) => {
    const seedId = seed.id;
    const artist = getEcosystemArtist(seed);
    const queries = [
      seed.ecosystemQuery,
      artist ? `${artist} official audio` : `${seed.title} similar songs`,
      artist ? `${artist} popular songs` : `${seed.title} related music`,
    ].filter(Boolean);
    let queryIndex = refillAttempts.current;

    while (
      queryIndex < queries.length &&
      queueManager.getSnapshot().seed?.id === seedId &&
      queueManager.shouldRefill()
    ) {
      const query = queries[queryIndex];
      queryIndex += 1;
      refillAttempts.current = queryIndex;
      try {
        const tracks = await fetchTracks(query);
        if (queueManager.getSnapshot().seed?.id !== seedId) return;
        queueManager.addCandidates(tracks);
        refreshEcosystemQueue();
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not load ecosystem recommendations.",
        );
        return;
      }
    }
  }, [fetchTracks, queueManager, refreshEcosystemQueue]);

  const playAiTrack = useCallback(async (
    track: TrackResult,
    fx: TrackFx,
  ): Promise<boolean> => {
    aiSetRef.current = { items: [], index: -1, active: false };
    setAiQueue([]);
    setAiQueueIndex(-1);
    setPlayContext({ type: "radio" });
    queueManager.clear();
    refreshEcosystemQueue();
    if (!(await loadAiTrack(track, {
      optimizer: fx.optimizer ?? "club",
    }))) return false;
    queueManager.setSeed(track);
    refillAttempts.current = 0;
    queueManager.markPlaying(track);
    refreshEcosystemQueue();
    void fetchEcosystemCandidates(track);
    refresh();
    return true;
  }, [
    fetchEcosystemCandidates,
    loadAiTrack,
    queueManager,
    refresh,
    refreshEcosystemQueue,
  ]);

  const playAiStep = useCallback(async (item: AiSetQueueItem): Promise<boolean> => {
    const music = musicEngineRef.current;
    if (!music) return false;
    music.setOptimizerPreset(item.step.optimizer);
    if (!(await loadMusicTrack(item.track))) return false;
    queueManager.setSeed(item.track);
    refillAttempts.current = 0;
    queueManager.markPlaying(item.track);
    refreshEcosystemQueue();
    void fetchEcosystemCandidates(item.track);
    setMusicSnapshot(music.getSnapshot());
    return true;
  }, [
    fetchEcosystemCandidates,
    loadMusicTrack,
    queueManager,
    refreshEcosystemQueue,
  ]);

  const runAiSet = useCallback(async (items: AiSetQueueItem[]) => {
    if (items.length === 0) return;
    aiSetRef.current = { items, index: 0, active: true };
    setPlayContext({ type: "aiset" });
    setAiQueue(items);
    setAiQueueIndex(0);
    const started = await playAiStep(items[0]);
    if (started) return;
    aiSetRef.current = { items: [], index: -1, active: false };
    setPlayContext({ type: "radio" });
    setAiQueue([]);
    setAiQueueIndex(-1);
  }, [playAiStep]);

  const stopAiSet = useCallback(() => {
    aiSetRef.current = { items: [], index: -1, active: false };
    setPlayContext({ type: "radio" });
    setAiQueue([]);
    setAiQueueIndex(-1);
    musicEngineRef.current?.pause();
    refresh();
  }, [refresh]);

  const advanceAiSet = useCallback(() => {
    const current = aiSetRef.current;
    if (!current.active) return;
    const nextIndex = current.index + 1;
    if (nextIndex >= current.items.length) {
      aiSetRef.current = { items: [], index: -1, active: false };
      setAiQueue([]);
      setAiQueueIndex(-1);
      return;
    }
    aiSetRef.current = { items: current.items, index: nextIndex, active: true };
    setAiQueueIndex(nextIndex);
    const nextItem = current.items[nextIndex];
    if (!nextItem) return;
    void playAiStep(nextItem).then((started) => {
      if (started) return;
      aiSetRef.current = { items: [], index: -1, active: false };
      setAiQueue([]);
      setAiQueueIndex(-1);
    });
  }, [playAiStep]);

  const playEcosystemTrack = useCallback(async (track: TrackResult) => {
    if (!(await loadMusicTrack(track))) return false;
    const music = musicEngineRef.current;
    if (!music) return false;
    queueManager.markPlaying(track);
    refreshEcosystemQueue();
    refresh();
    return true;
  }, [loadMusicTrack, queueManager, refresh, refreshEcosystemQueue]);

  const playTrackInMusic = useCallback(
    async (track: TrackResult): Promise<boolean> => {
      aiSetRef.current = { items: [], index: -1, active: false };
      setAiQueue([]);
      setAiQueueIndex(-1);
      setPlayContext({ type: "radio" });
      refillAttempts.current = 0;
      if (!(await playEcosystemTrack(track))) return false;
      queueManager.setSeed(track);
      queueManager.markPlaying(track);
      refreshEcosystemQueue();
      void fetchEcosystemCandidates(track);
      return true;
    },
    [
      fetchEcosystemCandidates,
      playEcosystemTrack,
      queueManager,
      refreshEcosystemQueue,
    ],
  );

  const playCollection = useCallback(
    async (
      context: { type: "playlist"; id: string } | { type: "liked" },
      startIndex = 0,
      shufflePlay = false,
    ): Promise<boolean> => {
      const tracks =
        context.type === "playlist"
          ? library.getPlaylist(context.id)?.tracks ?? []
          : library.library.liked;
      if (tracks.length === 0) return false;
      aiSetRef.current = { items: [], index: -1, active: false };
      setAiQueue([]);
      setAiQueueIndex(-1);
      setPlayContext(context);
      const index = shufflePlay
        ? Math.floor(Math.random() * tracks.length)
        : Math.min(Math.max(0, startIndex), tracks.length - 1);
      const track = tracks[index];
      if (!track) return false;
      return playEcosystemTrack(track);
    },
    [library, playEcosystemTrack],
  );

  const advanceCollection = useCallback(
    async (direction: 1 | -1): Promise<void> => {
      const context = playContext;
      const tracks =
        context.type === "playlist"
          ? library.getPlaylist(context.id)?.tracks ?? []
          : context.type === "liked"
            ? library.library.liked
            : [];
      if (tracks.length === 0) return;
      const currentId = musicEngineRef.current?.getSnapshot().trackId;
      const currentIndex = tracks.findIndex((item) => item.id === currentId);
      let nextIndex: number;
      if (playback.shuffle && tracks.length > 1) {
        do {
          nextIndex = Math.floor(Math.random() * tracks.length);
        } while (nextIndex === currentIndex);
      } else {
        nextIndex = currentIndex < 0 ? 0 : currentIndex + direction;
        if (nextIndex >= tracks.length) {
          if (direction < 0 || playback.repeat !== "all") return;
          nextIndex = 0;
        }
        if (nextIndex < 0) nextIndex = 0;
      }
      const next = tracks[nextIndex];
      if (next) await playEcosystemTrack(next);
    },
    [library, playContext, playback.repeat, playback.shuffle, playEcosystemTrack],
  );

  const playHeroMix = useCallback(async () => {
    const shelf = homeSearchText.trim()
      ? homeSearchTracks
      : genreShelf
        ? genreShelfTracks
        : trendingTracks;
    const seed = shelf[0];
    if (seed) {
      void playTrackInMusic(seed);
      return;
    }
    const [genre] = getTrendingGenreIds(taste.profile, 1);
    try {
      const tracks = await fetchTracks(genreQuery(genre ?? "hip-hop"));
      if (tracks[0]) void playTrackInMusic(tracks[0]);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not start your genre mix.",
      );
    }
  }, [
    fetchTracks,
    genreShelf,
    genreShelfTracks,
    homeSearchText,
    homeSearchTracks,
    playTrackInMusic,
    taste.profile,
    trendingTracks,
  ]);

  const playNextRadio = useCallback(async () => {
    let next = queueManager.peekNext(undefined, playback.shuffle);
    if (!next) {
      const seed = queueManager.getSnapshot().seed;
      if (seed) {
        await fetchEcosystemCandidates(seed);
        next = queueManager.peekNext(undefined, playback.shuffle);
      } else {
        return;
      }
    }
    if (!next) {
      setError("No unplayed tracks are available in this ecosystem yet.");
      return;
    }
    const played = await playEcosystemTrack(next);
    if (!played) return;
    const seed = queueManager.getSnapshot().seed;
    if (seed && queueManager.shouldRefill()) {
      void fetchEcosystemCandidates(seed);
    }
  }, [fetchEcosystemCandidates, playback.shuffle, playEcosystemTrack, queueManager]);

  const playNext = useCallback(async () => {
    if (aiSetRef.current.active) {
      const isLastSetTrack =
        aiSetRef.current.index === aiSetRef.current.items.length - 1;
      advanceAiSet();
      if (isLastSetTrack) {
        setPlayContext({ type: "radio" });
        await playNextRadio();
      }
      return;
    }
    const context = playContext;
    if (context.type === "playlist" || context.type === "liked") {
      const manual = queueManager.peekNext();
      if (
        manual &&
        queueManager.getSnapshot().manualQueue.some((item) => item.id === manual.id)
      ) {
        await playEcosystemTrack(manual);
        return;
      }
      await advanceCollection(1);
      return;
    }
    await playNextRadio();
  }, [advanceAiSet, advanceCollection, playContext, playEcosystemTrack, playNextRadio, queueManager]);

  const playPrevious = useCallback(async () => {
    const music = musicEngineRef.current;
    const snap = music?.getSnapshot();
    if (snap && snap.position > 3) {
      music?.seek(0);
      music?.play();
      refresh();
      return;
    }
    if (aiSetRef.current.active) {
      const item = aiSetRef.current.items[aiSetRef.current.index];
      if (item) await playAiStep(item);
      return;
    }
    const context = playContext;
    if (context.type === "playlist" || context.type === "liked") {
      await advanceCollection(-1);
      return;
    }
    const previous = queueManager.peekPrevious();
    if (previous) await playEcosystemTrack(previous);
  }, [advanceCollection, playAiStep, playContext, playEcosystemTrack, queueManager, refresh]);

  const playQueuedTrack = useCallback(async (track: TrackResult) => {
    const played = await playEcosystemTrack(track);
    if (!played) return;
    const seed = queueManager.getSnapshot().seed;
    if (seed && queueManager.shouldRefill()) {
      void fetchEcosystemCandidates(seed);
    }
  }, [fetchEcosystemCandidates, playEcosystemTrack, queueManager]);

  const queueTrack = useCallback(
    (track: TrackResult) => {
      if (queueManager.enqueue(track)) refreshEcosystemQueue();
    },
    [queueManager, refreshEcosystemQueue],
  );

  const playNextTrack = useCallback(
    (track: TrackResult) => {
      if (queueManager.playNext(track)) refreshEcosystemQueue();
    },
    [queueManager, refreshEcosystemQueue],
  );

  const cycleSleepTimer = useCallback(() => {
    const options = [0, 15, 30, 60];
    setSleepTimerMinutes((current) => {
      const next = options[(options.indexOf(current) + 1) % options.length] ?? 0;
      if (sleepTimerRef.current !== null) {
        window.clearTimeout(sleepTimerRef.current);
        sleepTimerRef.current = null;
      }
      if (next > 0) {
        sleepTimerRef.current = window.setTimeout(() => {
          sleepTimerRef.current = null;
          setSleepTimerMinutes(0);
          const music = musicEngineRef.current;
          music?.pause();
          refresh();
        }, next * 60_000);
      }
      return next;
    });
  }, [refresh]);

  const removeQueuedTrack = useCallback(
    (track: TrackResult) => {
      if (queueManager.removeFromQueue(track.id)) refreshEcosystemQueue();
    },
    [queueManager, refreshEcosystemQueue],
  );

  const togglePlayback = useCallback(() => {
    const music = musicEngineRef.current;
    if (!music) return;
    void music.resume().then(() => {
      music.togglePlayback();
      refresh();
    });
  }, [refresh]);

  const rewindTenSeconds = useCallback(() => {
    const music = musicEngineRef.current;
    if (!music) return;
    music.seek(Math.max(0, music.getSnapshot().position - 10));
    refresh();
  }, [refresh]);

  const lastVolumeRef = useRef(1);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable === true;
      if (event.key === "/" && !isFormField) {
        event.preventDefault();
        setView({ name: "search" });
        window.setTimeout(() => {
          document.getElementById("mijo-global-search")?.focus();
        }, 30);
        return;
      }
      if (isFormField || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape") {
        setShortcutsOpen(false);
        return;
      }
      const music = musicEngineRef.current;
      if (!music) return;
      switch (event.key) {
        case " ":
          if (target instanceof HTMLButtonElement) return;
          event.preventDefault();
          togglePlayback();
          break;
        case "n":
        case "N":
          void playNext();
          break;
        case "p":
        case "P":
          void playPrevious();
          break;
        case "m":
        case "M": {
          const volume = music.getSnapshot().volume;
          if (volume > 0) lastVolumeRef.current = volume;
          music.setVolume(volume === 0 ? lastVolumeRef.current : 0);
          refresh();
          break;
        }
        case "ArrowRight":
          event.preventDefault();
          music.seek(music.getSnapshot().position + 10);
          refresh();
          break;
        case "ArrowLeft":
          event.preventDefault();
          music.seek(Math.max(0, music.getSnapshot().position - 10));
          refresh();
          break;
        case "ArrowUp":
          event.preventDefault();
          music.setVolume(Math.min(1, music.getSnapshot().volume + 0.1));
          refresh();
          break;
        case "ArrowDown":
          event.preventDefault();
          music.setVolume(Math.max(0, music.getSnapshot().volume - 0.1));
          refresh();
          break;
        case "?":
          setShortcutsOpen(true);
          break;
        case "Escape":
          setShortcutsOpen(false);
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [playNext, playPrevious, refresh, togglePlayback]);

  // Persist where playback left off so a reload can offer to resume it.
  useEffect(() => {
    if (!musicSnapshot?.trackId || musicSnapshot.position < 10) return;
    const track = normalizeTrack({
      id: musicSnapshot.trackId,
      title: musicSnapshot.title,
      channelTitle: musicSnapshot.channelTitle ?? "YouTube",
      thumbnail: musicSnapshot.thumbnail,
      duration: musicSnapshot.duration || null,
    });
    const timer = window.setTimeout(() => {
      try {
        savePlaybackSession(window.localStorage, {
          track,
          position: musicSnapshot.position,
          volume: musicSnapshot.volume,
          savedAt: Date.now(),
        });
      } catch {
        // Storage may be unavailable; resume is a convenience, not a requirement.
      }
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [musicSnapshot]);

  useEffect(() => {
    if (resumeCheckedRef.current) return;
    resumeCheckedRef.current = true;
    const timer = window.setTimeout(() => {
      try {
        const saved = loadPlaybackSession(window.localStorage);
        if (isResumable(saved)) setResumeCandidate(saved);
      } catch {
        setResumeCandidate(null);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const resumePlayback = useCallback(async () => {
    const candidate = resumeCandidate;
    if (!candidate) return;
    setResumeCandidate(null);
    const played = await playTrackInMusic(candidate.track);
    if (played) {
      const music = musicEngineRef.current;
      music?.setVolume(candidate.volume);
      music?.seek(candidate.position);
      refresh();
    }
  }, [playTrackInMusic, refresh, resumeCandidate]);

  const dismissResume = useCallback(() => {
    setResumeCandidate(null);
    try {
      clearPlaybackSession(window.localStorage);
    } catch {
      // ignore
    }
  }, []);

  const cycleRepeat = useCallback(() => {
    updatePlayback({
      ...playback,
      repeat: playback.repeat === "off" ? "all" : playback.repeat === "all" ? "one" : "off",
    });
  }, [playback, updatePlayback]);

  const playCollectionIndex = useCallback(
    async (
      context: { type: "playlist"; id: string } | { type: "liked" },
      track: TrackResult,
    ) => {
      const tracks =
        context.type === "playlist"
          ? library.getPlaylist(context.id)?.tracks ?? []
          : library.library.liked;
      const index = tracks.findIndex((item) => item.id === track.id);
      if (index >= 0) void playCollection(context, index);
    },
    [library, playCollection],
  );

  const handleTrackEnded = useCallback((endedTrackId: string | null) => {
    const music = musicEngineRef.current;
    if (playback.repeat === "one" && endedTrackId && music) {
      music.seek(0);
      music.play();
      refresh();
      return;
    }
    if (aiSetRef.current.active) {
      const isLastSetTrack =
        aiSetRef.current.index === aiSetRef.current.items.length - 1;
      advanceAiSet();
      if (isLastSetTrack) {
        setPlayContext({ type: "radio" });
        void playNextRadio();
      }
      return;
    }
    const context = playContext;
    if (context.type === "playlist" || context.type === "liked") {
      void advanceCollection(1);
      return;
    }
    const queueSnapshot = queueManager.getSnapshot();
    if (
      queueSnapshot.seed ||
      queueSnapshot.manualQueue.length > 0 ||
      queueSnapshot.upNextQueue.length > 0
    ) {
      void playNextRadio();
    }
  }, [
    advanceAiSet,
    advanceCollection,
    playContext,
    playback.repeat,
    playNextRadio,
    queueManager,
    refresh,
  ]);

  useEffect(() => {
    if (!musicEngine) return;
    const handleEnded = () => {
      handleTrackEnded(musicEngine.getSnapshot().trackId);
    };
    musicEngine.setOnEnded(handleEnded);
    return () => musicEngine.setOnEnded(null);
  }, [
    musicEngine,
    handleTrackEnded,
  ]);

  const searchActive = homeSearchText.trim().length > 0;
  const shelfTracks = searchActive
    ? homeSearchTracks
    : genreShelf
      ? genreShelfTracks
      : trendingTracks;
  const shelfLoading = searchActive
    ? homeSearchLoading
    : genreShelf
      ? genreShelfLoading
      : trendingLoading;
  const shelfEyebrow = searchActive
    ? "SEARCH"
    : genreShelf
      ? "GENRE SHELF"
      : "DISCOVER";
  const shelfTitle = searchActive
    ? `Results for "${homeSearchText.trim()}"`
    : genreShelf
      ? `${genreLabel(genreShelf)} Mix`
      : "Trending Now";
  const searchTrendingChips = useMemo(() => {
    const chips = [
      ...topArtists(taste.profile, 3).map((artist) => artist.name),
      ...getTrendingGenreIds(taste.profile, 3).map((id) => genreLabel(id)),
    ];
    return [...new Set(chips)].slice(0, 6);
  }, [taste.profile]);

  const selectedCount = taste.profile.selectedGenres.length;
  const remainingGenres = Math.max(
    0,
    MINIMUM_SELECTED_GENRES - selectedCount,
  );
  const activePlaylist =
    view.name === "playlist" ? library.getPlaylist(view.id) : null;
  const nowPlayingTrack: TrackResult | null = musicSnapshot?.trackId
    ? normalizeTrack({
        id: musicSnapshot.trackId,
        title: musicSnapshot.title,
        thumbnail: musicSnapshot.thumbnail,
        channelTitle: musicSnapshot.channelTitle ?? "YouTube",
        duration: musicSnapshot.duration,
      })
    : null;

  return (
    <main className={`spotify-shell youtube-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <header className="youtube-header">
        <div className="youtube-header-brand">
          <button
            type="button"
            className="youtube-menu-button"
            aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          >
            <Menu size={21} />
          </button>
          <button
            type="button"
            className="youtube-brand"
            onClick={() => setView({ name: "home" })}
            aria-label="MiJo home"
          >
            <span className="youtube-mark" aria-hidden="true">
              <Play size={16} fill="currentColor" />
            </span>
            <span>MiJo</span>
          </button>
        </div>
        <form
          className="youtube-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setView({ name: "search" });
          }}
        >
          <input
            id="mijo-global-search"
            value={searchQuery}
            onChange={(event) => {
              const value = event.target.value;
              setSearchQuery(value);
              if (value.trim()) setView({ name: "search" });
            }}
            placeholder="Search songs, artists, genres…  ( / )"
            aria-label="Search songs, artists, or genres. Your library matches appear instantly."
          />
          {searchQuery && (
            <button
              type="button"
              className="youtube-search-clear"
              aria-label="Clear search"
              onClick={() => setSearchQuery("")}
            >
              <X size={17} />
            </button>
          )}
          <button type="submit" className="youtube-search-submit" aria-label="Search">
            <Search size={20} />
          </button>
        </form>
        <div className="youtube-header-actions">
          <button
            type="button"
            className="youtube-radio-button"
            onClick={() => void playHeroMix()}
            title="Play a personalized mix"
          >
            <Play size={16} fill="currentColor" /> <span>Play mix</span>
          </button>
          <button
            type="button"
            className="youtube-ai-button"
            onClick={() => setAiOpen(true)}
            title="Open MiJo DJ"
          >
            <Bot size={19} /> <span>MiJo DJ</span>
          </button>
        </div>
      </header>
      <Sidebar
        activeView={view.name}
        activePlaylistId={view.name === "playlist" ? view.id : null}
        likedCount={library.library.liked.length}
        playlists={library.library.playlists}
        onHome={() => setView({ name: "home" })}
        onSearch={() => setView({ name: "search" })}
        onQueue={() => setView({ name: "queue" })}
        onSound={() => setView({ name: "sound" })}
        roomCode={roomCode}
        roomMembers={roomMembers}
        onRoomButton={handleRoomButton}
        onOpenBot={() => setAiOpen(true)}
        onLiked={() => setView({ name: "liked" })}
        onPlaylist={(id) => setView({ name: "playlist", id })}
        onNewPlaylist={() => {
          const id = library.createPlaylist(
            `My Playlist #${library.library.playlists.length + 1}`,
          );
          setView({ name: "playlist", id });
        }}
        onLocalFiles={() => localFileInputRef.current?.click()}
        onSettings={() => setView({ name: "settings" })}
        onAbout={() => setView({ name: "about" })}
      />
      <div className="spotify-main">
      {view.name === "home" && (
        <section className="mijo-home" aria-label="MiJo Music home">
          <div className="mijo-home-inner">
            <div className="mijo-home-hero">
              <div className="mijo-hero-copy">
                <span className="eyebrow">{greeting} · MADE FOR YOU</span>
                <h1>Feel the <span>Beat</span></h1>
                <p>
                  Daily mixes, fresh recommendations, and your liked songs —
                  tuned by everything you play.
                </p>
                <div className="mijo-hero-actions">
                  <button type="button" onClick={() => void playHeroMix()}>
                    <Play size={13} fill="currentColor" /> Play Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setGenreOnboardingOpen(true)}
                  >
                    Explore Genres <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            </div>

            <section className="mijo-home-section" aria-label="Music genres">
              <div className="mijo-section-heading">
                <div>
                  <span className="eyebrow">BROWSE</span>
                  <h2>Music Genres</h2>
                </div>
                <div className="mijo-section-heading-actions">
                  <button
                    type="button"
                    className={`mijo-select-genres-toggle ${selectingGenres ? "active" : ""}`}
                    aria-pressed={selectingGenres}
                    onClick={() => setSelectingGenres((current) => !current)}
                  >
                    <Check size={12} /> Select My Genres (Min{" "}
                    {MINIMUM_SELECTED_GENRES})
                  </button>
                </div>
              </div>
              <div className="mijo-genre-row">
                {GENRES.map((genreInfo) => {
                  const genre = genreInfo.id;
                  const selected =
                    taste.profile.selectedGenres.includes(genre);
                  const active = genreShelf === genre;
                  const preview = genrePreviewTracks[genre];
                  return (
                    <div
                      key={genre}
                      className={`mijo-genre-card ${selected ? "selected" : ""} ${active ? "active" : ""}`}
                    >
                      <button
                        type="button"
                        className="mijo-genre-card-main"
                        aria-label={
                          selectingGenres
                            ? `${selected ? "Remove" : "Add"} ${genreLabel(genre)} ${selected ? "from" : "to"} your taste`
                            : `Browse ${genreLabel(genre)} tracks`
                        }
                        onClick={() => {
                          if (selectingGenres) {
                            taste.toggleGenre(genre);
                          } else {
                            void browseGenre(genre);
                          }
                        }}
                      >
                        <span
                          className="mijo-genre-art"
                          style={
                            {
                              "--genre-accent": genreAccent(genre),
                            } as CSSProperties
                          }
                        >
                          {preview ? (
                            <TrackArtwork
                              className="mijo-genre-artwork"
                              track={preview}
                              alt={`${preview.channelTitle} — ${genreLabel(genre)} artwork`}
                              loading="eager"
                            />
                          ) : (
                            <GenreIcon genre={genre} size={20} />
                          )}
                        </span>
                        <b>{genreLabel(genre)}</b>
                        <small>
                          {preview
                            ? `${preview.channelTitle} · ${preview.title}`
                            : selected
                              ? "In your mix"
                              : active
                                ? "Now browsing"
                                : selectingGenres
                                  ? "Tap to add"
                                  : "Tap to browse"}
                        </small>
                      </button>
                      <button
                        type="button"
                        className="mijo-genre-card-check"
                        aria-pressed={selected}
                        aria-label={`${selected ? "Remove" : "Add"} ${genreLabel(genre)} ${selected ? "from" : "to"} your taste profile`}
                        onClick={() => taste.toggleGenre(genre)}
                      >
                        {selected ? <Check size={11} /> : <Plus size={11} />}
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="mijo-taste-status">
                <SlidersHorizontal size={12} />
                <span>
                  {remainingGenres === 0
                    ? `${selectedCount} genres tuned into your mix`
                    : `Pick ${remainingGenres} more genre${remainingGenres === 1 ? "" : "s"} to personalise Trending Now`}
                </span>
                <button
                  type="button"
                  className={remainingGenres === 0 ? "mijo-update-taste" : ""}
                  onClick={() => {
                    setSelectingGenres(false);
                    setGenreShelf(null);
                    setGenreOnboardingOpen(true);
                  }}
                >
                  {remainingGenres === 0 ? "Update My Taste" : "Edit taste"}
                </button>
              </div>
            </section>

            {(mixes.length > 0 || mixesLoading) && (
              <section className="mijo-home-section" aria-label="Made for you">
                <div className="mijo-section-heading">
                  <div>
                    <span className="eyebrow">MADE FOR YOU</span>
                    <h2>Daily Mixes</h2>
                  </div>
                  {mixesLoading && mixes.length === 0 && (
                    <LoaderCircle className="spinner" size={15} />
                  )}
                </div>
                <div className="mijo-mix-row">
                  {mixes.map((mix) => {
                    const artTracks = mix.tracks.slice(0, 4);
                    return (
                      <article className="mijo-mix-card" key={mix.genre}>
                        <div
                          className="mijo-mix-art"
                          style={
                            {
                              "--genre-accent": genreAccent(mix.genre),
                            } as CSSProperties
                          }
                        >
                          {artTracks.map((track) => (
                            <TrackArtwork
                              key={track.id}
                              className="mijo-mix-artwork"
                              track={track}
                              alt=""
                              loading="lazy"
                            />
                          ))}
                          <span className="mijo-mix-genre">
                            <GenreIcon genre={mix.genre} size={15} />
                          </span>
                        </div>
                        <b>
                          {genreLabel(mix.genre)} Mix
                        </b>
                        <small>
                          {mix.tracks.length} tracks ·{" "}
                          {[
                            ...new Set(
                              mix.tracks
                                .slice(0, 3)
                                .map((track) => getTrackArtist(track))
                                .filter(Boolean),
                            ),
                          ].join(", ")}
                        </small>
                        <button
                          type="button"
                          className="mijo-mix-play"
                          disabled={!musicEngine || loadingId !== null}
                          onClick={() => {
                            const first = mix.tracks[0];
                            if (first) void playTrackInMusic(first);
                          }}
                          aria-label={`Play ${genreLabel(mix.genre)} mix`}
                        >
                          <Play size={12} fill="currentColor" /> PLAY MIX
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            <div className="mijo-home-grid">
              <section
                className="mijo-home-section"
                aria-label="Trending tracks"
              >
                <div className="mijo-section-heading">
                  <div>
                    <span className="eyebrow">{shelfEyebrow}</span>
                    <h2>{shelfTitle}</h2>
                  </div>
                  <div className="mijo-section-heading-actions">
                    {genreShelf && !searchActive && (
                      <button
                        type="button"
                        onClick={() => {
                          setGenreShelf(null);
                          setGenreShelfTracks([]);
                        }}
                      >
                        Clear filter
                      </button>
                    )}
                  </div>
                </div>
                <div className="mijo-track-row">
                  {shelfLoading ? <SongsLoading variant="grid" count={4} /> : null}
                  {!shelfLoading && shelfTracks.slice(0, 5).map((track) => {
                        return (
                        <article
                          className="mijo-track-card-live"
                          key={track.id}
                        >
                          <button
                            type="button"
                            className={`mijo-track-art ${loadingId === track.id ? "is-loading" : ""}`}
                            aria-label={`Play ${track.title}`}
                            disabled={!musicEngine || loadingId !== null}
                            onClick={() => void playTrackInMusic(track)}
                          >
                            <TrackArtwork
                              className="mijo-track-artwork"
                              track={track}
                              alt={`${track.title} artwork`}
                            />
                            <span>
                              {loadingId === track.id ? (
                                <LoaderCircle className="spinner" size={16} />
                              ) : (
                                <Play size={16} fill="currentColor" />
                              )}
                            </span>
                          </button>
                          <b title={track.title}>{track.title}</b>
                          <small>{track.channelTitle}</small>
                          <div className="mijo-track-card-actions">
                            <button
                              type="button"
                              className={`like-button ${library.isLiked(track.id) ? "liked" : ""}`}
                              aria-pressed={library.isLiked(track.id)}
                              aria-label={`${library.isLiked(track.id) ? "Unlike" : "Like"} ${track.title}`}
                              onClick={() => library.toggleLike(track)}
                            >
                              <Heart size={11} fill={library.isLiked(track.id) ? "currentColor" : "none"} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void downloadTrack(track)}
                              aria-label={`Download MP3 ${track.title}`}
                            >
                              <Download size={11} />
                            </button>
                          </div>
                        </article>
                        );
                      })}
                  {!shelfLoading && shelfTracks.length === 0 && (
                    <p className="mijo-home-empty">
                      {searchActive
                        ? "No matches yet. Try another artist, song, or genre."
                        : "Pick genres or search to load live tracks."}
                    </p>
                  )}
                </div>
              </section>

              <aside
                className="mijo-recent-panel"
                aria-label="Jump back in"
              >
                <div className="mijo-home-shelf-heading">
                  <div>
                    <span>HISTORY</span>
                    <b>JUMP BACK IN</b>
                  </div>
                  <button
                    type="button"
                    onClick={taste.clearRecentlyPlayed}
                    disabled={taste.profile.recentlyPlayed.length === 0}
                  >
                    CLEAR ALL
                  </button>
                </div>
                {taste.profile.recentlyPlayed.length === 0 ? (
                  <p className="mijo-home-empty recent-empty">
                    Tracks you play appear here.
                  </p>
                ) : (
                  taste.profile.recentlyPlayed.slice(0, 6).map((track) => (
                    <div className="mijo-recent-row" key={track.id}>
                      <button
                        type="button"
                        className="mijo-recent-main"
                        aria-label={`Play ${track.title}`}
                        disabled={!musicEngine || loadingId !== null}
                        onClick={() => void playTrackInMusic(track)}
                      >
                        <TrackArtwork
                          className="mijo-recent-artwork"
                          track={track}
                        />
                        <span>
                          <b>{track.title}</b>
                          <small>{track.channelTitle}</small>
                        </span>
                        {loadingId === track.id ? (
                          <LoaderCircle className="spinner mijo-recent-play" size={13} />
                        ) : (
                          <Play
                            className="mijo-recent-play"
                            size={13}
                            fill="currentColor"
                          />
                        )}
                      </button>
                      <details className="mijo-recent-menu">
                        <summary aria-label={`Actions for ${track.title}`}>
                          ⋮
                        </summary>
                        <div>
                          <button
                            type="button"
                            disabled={!musicEngine || loadingId !== null}
                            onClick={() => void playTrackInMusic(track)}
                          >
                            {loadingId === track.id ? "Playing…" : "Play"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPlaylistDialogTrack(track)}
                          >
                            Add to playlist
                          </button>
                          <button
                            type="button"
                            onClick={() => queueTrack(track)}
                          >
                            Add to Queue
                          </button>
                          <button
                            type="button"
                            onClick={() => library.toggleLike(track)}
                          >
                            {library.isLiked(track.id) ? "Unlike" : "Like"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void downloadTrack(track)}
                          >
                            Download MP3
                          </button>
                        </div>
                      </details>
                    </div>
                  ))
                )}
              </aside>
            </div>

            {recommendedTracks.length > 0 && (
              <section className="mijo-home-section" aria-label="Recommended for you">
                <div className="mijo-section-heading">
                  <div>
                    <span className="eyebrow">MIJO ALGORITHM</span>
                    <h2>Recommended For You</h2>
                  </div>
                </div>
                <div className="mijo-track-row">
                  {recommendedTracks.map((track) => (
                    <article
                      className="mijo-track-card-live"
                      key={track.id}
                    >
                      <button
                        type="button"
                        className={`mijo-track-art ${loadingId === track.id ? "is-loading" : ""}`}
                        aria-label={`Play ${track.title}`}
                        disabled={!musicEngine || loadingId !== null}
                        onClick={() => void playTrackInMusic(track)}
                      >
                        <TrackArtwork
                          className="mijo-track-artwork"
                          track={track}
                          alt={`${track.title} artwork`}
                        />
                        <span>
                          {loadingId === track.id ? (
                            <LoaderCircle className="spinner" size={16} />
                          ) : (
                            <Play size={16} fill="currentColor" />
                          )}
                        </span>
                      </button>
                      <b title={track.title}>{track.title}</b>
                      <small>{track.channelTitle}</small>
                      <div className="mijo-track-card-actions">
                        <button
                          type="button"
                          className={`like-button ${library.isLiked(track.id) ? "liked" : ""}`}
                          aria-pressed={library.isLiked(track.id)}
                          aria-label={`${library.isLiked(track.id) ? "Unlike" : "Like"} ${track.title}`}
                          onClick={() => library.toggleLike(track)}
                        >
                          <Heart size={11} fill={library.isLiked(track.id) ? "currentColor" : "none"} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadTrack(track)}
                          aria-label={`Download MP3 ${track.title}`}
                        >
                          <Download size={11} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {library.library.liked.length > 0 && (
              <section className="mijo-home-section" aria-label="Liked songs">
                <div className="mijo-section-heading">
                  <div>
                    <span className="eyebrow">YOUR LIBRARY</span>
                    <h2>Liked Songs <small>{library.library.liked.length}</small></h2>
                  </div>
                </div>
                <div className="mijo-track-row">
                  {library.library.liked.slice(0, 6).map((track) => (
                    <article
                      className="mijo-track-card-live"
                      key={track.id}
                    >
                      <button
                        type="button"
                        className={`mijo-track-art ${loadingId === track.id ? "is-loading" : ""}`}
                        aria-label={`Play ${track.title}`}
                        disabled={!musicEngine || loadingId !== null}
                        onClick={() => void playTrackInMusic(track)}
                      >
                        <TrackArtwork
                          className="mijo-track-artwork"
                          track={track}
                          alt={`${track.title} artwork`}
                        />
                        <span>
                          {loadingId === track.id ? (
                            <LoaderCircle className="spinner" size={16} />
                          ) : (
                            <Play size={16} fill="currentColor" />
                          )}
                        </span>
                      </button>
                      <b title={track.title}>{track.title}</b>
                      <small>{track.channelTitle}</small>
                      <div className="mijo-track-card-actions">
                        <button
                          type="button"
                          className="like-button liked"
                          aria-pressed={true}
                          aria-label={`Unlike ${track.title}`}
                          onClick={() => library.toggleLike(track)}
                        >
                          <Heart size={11} fill="currentColor" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadTrack(track)}
                          aria-label={`Download MP3 ${track.title}`}
                        >
                          <Download size={11} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {topArtistsWithArt.length > 0 && (
              <section className="mijo-home-section" aria-label="Your top artists">
                <div className="mijo-section-heading">
                  <div>
                    <span className="eyebrow">YOUR SOUND</span>
                    <h2>Top Artists</h2>
                  </div>
                </div>
                <div className="mijo-artist-row">
                  {topArtistsWithArt.map((artist) => (
                    <button
                      type="button"
                      className="mijo-artist-chip"
                      key={artist.name}
                      onClick={() => runHomeSearch(artist.name)}
                      aria-label={`Search ${artist.name}`}
                      title={`${artist.name} · ${artist.score} plays weighted`}
                    >
                      {artist.track ? (
                        <TrackArtwork
                          className="mijo-artist-artwork"
                          track={artist.track}
                          alt={`${artist.name} artwork`}
                          loading="lazy"
                        />
                      ) : (
                        <span className="mijo-artist-fallback">
                          {artist.name.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <b>{artist.name}</b>
                    </button>
                  ))}
                </div>
              </section>
            )}

          </div>
        </section>
        )}
        {view.name === "search" && (
          <SearchView
            query={searchQuery}
            onQueryChange={setSearchQuery}
            currentId={musicSnapshot?.trackId ?? null}
            isPlaying={musicSnapshot?.isPlaying ?? false}
            loadingId={loadingId}
            likedIds={library.likedIds}
            recentSearches={taste.profile.recentSearches}
            likedTracks={library.library.liked}
            recentlyPlayed={taste.profile.recentlyPlayed}
            playlists={library.library.playlists}
            trendingChips={searchTrendingChips}
            onSearch={searchTracks}
            onPlayTrack={(track) => void playTrackInMusic(track)}
            onToggleLike={(track) => library.toggleLike(track)}
            onAddToPlaylist={(track) => setPlaylistDialogTrack(track)}
            onPlayNext={playNextTrack}
            onAddToQueue={queueTrack}
            onDownload={(track) => void downloadTrack(track)}
            onOpenPlaylist={(id) => setView({ name: "playlist", id })}
            onClearRecentSearches={() => taste.clearRecentSearches()}
          />
        )}
        {view.name === "playlist" && activePlaylist && (
          <CollectionView
            eyebrow="PLAYLIST"
            name={activePlaylist.name}
            tracks={activePlaylist.tracks}
            currentId={musicSnapshot?.trackId ?? null}
            isPlaying={musicSnapshot?.isPlaying ?? false}
            loadingId={loadingId}
            likedIds={library.likedIds}
            emptyHint="Add songs from anywhere with the + button."
            onBack={() => setView({ name: "home" })}
            onPlayAll={() => void playCollection({ type: "playlist", id: activePlaylist.id })}
            onShufflePlay={() => {
              updatePlayback({ ...playback, shuffle: true });
              void playCollection({ type: "playlist", id: activePlaylist.id }, 0, true);
            }}
            onPlayTrack={(track) =>
              void playCollectionIndex({ type: "playlist", id: activePlaylist.id }, track)
            }
            onToggleLike={(track) => library.toggleLike(track)}
            onAddToPlaylist={(track) => setPlaylistDialogTrack(track)}
            onPlayNext={playNextTrack}
            onAddToQueue={queueTrack}
            onDownload={(track) => void downloadTrack(track)}
            onRemove={(track) => library.removeFromPlaylist(activePlaylist.id, track.id)}
            onRename={(name) => library.renamePlaylist(activePlaylist.id, name)}
            onDelete={() => {
              library.deletePlaylist(activePlaylist.id);
              setView({ name: "home" });
            }}
          />
        )}
        {view.name === "liked" && (
          <CollectionView
            eyebrow="LIKED"
            name="Liked Songs"
            tracks={library.library.liked}
            currentId={musicSnapshot?.trackId ?? null}
            isPlaying={musicSnapshot?.isPlaying ?? false}
            loadingId={loadingId}
            likedIds={library.likedIds}
            emptyHint="Tap the heart on any song to keep it here."
            onBack={() => setView({ name: "home" })}
            onPlayAll={() => void playCollection({ type: "liked" })}
            onShufflePlay={() => {
              updatePlayback({ ...playback, shuffle: true });
              void playCollection({ type: "liked" }, 0, true);
            }}
            onPlayTrack={(track) => void playCollectionIndex({ type: "liked" }, track)}
            onToggleLike={(track) => library.toggleLike(track)}
            onAddToPlaylist={(track) => setPlaylistDialogTrack(track)}
            onPlayNext={playNextTrack}
            onAddToQueue={queueTrack}
            onDownload={(track) => void downloadTrack(track)}
          />
        )}
        {view.name === "queue" && (
          <QueueView
            current={nowPlayingTrack}
            queue={ecosystemQueue}
            contextLabel={
              playContext.type === "aiset"
                ? "MIJO DJ SET"
                : playContext.type === "playlist"
                  ? (library.getPlaylist(playContext.id)?.name ?? "PLAYLIST").toUpperCase()
                  : playContext.type === "liked"
                    ? "LIKED SONGS"
                    : ecosystemQueue.seed
                      ? `RADIO · ${(getEcosystemArtist(ecosystemQueue.seed) || ecosystemQueue.seed.channelTitle).toUpperCase()}`
                      : "MIJO RADIO"
            }
            currentId={musicSnapshot?.trackId ?? null}
            isPlaying={musicSnapshot?.isPlaying ?? false}
            loadingId={loadingId}
            likedIds={library.likedIds}
            onPlayTrack={(track) => void playQueuedTrack(track)}
            onToggleLike={(track) => library.toggleLike(track)}
            onAddToPlaylist={(track) => setPlaylistDialogTrack(track)}
            onRemove={(track) => removeQueuedTrack(track)}
          />
        )}
        {view.name === "sound" && (
          <SoundView
            engine={musicEngine}
            snapshot={musicSnapshot}
            onChange={refresh}
          />
        )}
        {view.name === "room" && roomCode && (
          <RoomView
            code={roomCode}
            isHost={roomIsHost}
            members={roomMembersList}
            state={roomState}
            snapshot={musicSnapshot}
            track={nowPlayingTrack}
            onSearchLocal={handleRoomSearchLocal}
            onSearchRemote={handleRoomSearchRemote}
            onPlayInRoom={handleRoomPlay}
            onTogglePlayback={togglePlayback}
            onRewind={rewindTenSeconds}
            onLeaveRoom={() => void leaveRoomSession()}
            onBack={() => setView({ name: "home" })}
          />
        )}
        {view.name === "settings" && (
          <SettingsPanel
            botActivated={botActivated}
            onActivateBot={activateBot}
            onDeactivateBot={deactivateBot}
            onOpenBot={() => setAiOpen(true)}
            selectedGenres={taste.profile.selectedGenres.length}
            onEditTaste={() => setGenreOnboardingOpen(true)}
            historyCount={taste.profile.recentlyPlayed.length}
            onClearHistory={taste.clearRecentlyPlayed}
            theme={theme}
            onThemeChange={changeTheme}
            playback={playback}
            onPlaybackChange={updatePlayback}
            onImportFiles={importMusicTaste}
            importStatus={importStatus}
            onImportPlaylistUrl={importPlaylistUrl}
            onImportSongList={importSongList}
          />
        )}
        {view.name === "about" && (
          <AboutPanel
            onOpenHome={() => setView({ name: "home" })}
            onOpenBot={() => setAiOpen(true)}
          />
        )}
      </div>
      {resumeCandidate && !musicSnapshot?.trackId && (
        <div className="resume-banner" role="status">
          <span>
            Jump back in: <b>{parseTrackDisplay(resumeCandidate.track).title}</b>
            {" — "}
            {parseTrackDisplay(resumeCandidate.track).artist}
          </span>
          <button type="button" onClick={() => void resumePlayback()}>
            <Play size={14} fill="currentColor" /> Resume
          </button>
          <button
            type="button"
            className="resume-dismiss"
            aria-label="Dismiss resume suggestion"
            onClick={dismissResume}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {shortcutsOpen && (
        <div className="shortcuts-backdrop" role="presentation" onClick={() => setShortcutsOpen(false)}>
          <div
            className="shortcuts-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            onClick={(event) => event.stopPropagation()}
          >
            <h2>Keyboard shortcuts</h2>
            <dl>
              <dt><kbd>/</kbd></dt><dd>Search</dd>
              <dt><kbd>Space</kbd></dt><dd>Play / pause</dd>
              <dt><kbd>N</kbd> / <kbd>P</kbd></dt><dd>Next / previous track</dd>
              <dt><kbd>M</kbd></dt><dd>Mute / unmute</dd>
              <dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Back / forward 10 seconds</dd>
              <dt><kbd>↑</kbd> <kbd>↓</kbd></dt><dd>Volume up / down</dd>
              <dt><kbd>?</kbd></dt><dd>This help</dd>
            </dl>
            <button type="button" onClick={() => setShortcutsOpen(false)}>
              Close
            </button>
          </div>
        </div>
      )}
      <PlayerBar
        snapshot={musicSnapshot}
        track={nowPlayingTrack}
        liked={nowPlayingTrack ? library.isLiked(nowPlayingTrack.id) : false}
        loading={loadingId !== null || musicSnapshot?.isBuffering === true}
        shuffle={playback.shuffle}
        repeat={playback.repeat}
        volume={musicSnapshot?.volume ?? 1}
        queueActive={view.name === "queue"}
        ready={musicEngine !== null}
        sleepTimerMinutes={sleepTimerMinutes}
        onCycleSleepTimer={cycleSleepTimer}
        onTogglePlayback={togglePlayback}
        onNext={() => void playNext()}
        onPrevious={() => void playPrevious()}
        onRewind={rewindTenSeconds}
        roomCode={roomCode}
        roomMembers={roomMembers}
        onRoomButton={handleRoomButton}
        onLeaveRoom={() => void leaveRoomSession()}
        onSeek={(position) => {
          musicEngineRef.current?.seek(position);
          refresh();
        }}
        onToggleShuffle={() => updatePlayback({ ...playback, shuffle: !playback.shuffle })}
        onCycleRepeat={cycleRepeat}
        onVolume={(value) => {
          musicEngineRef.current?.setVolume(value);
          refresh();
        }}
        onToggleLike={() => {
          if (nowPlayingTrack) library.toggleLike(nowPlayingTrack);
        }}
        onOpenQueue={() => setView({ name: "queue" })}
        onExpand={() => setNowPlayingOpen(true)}
      />
      {nowPlayingOpen && musicEngine && musicSnapshot && (
        <NowPlayingView
          engine={musicEngine}
          snapshot={musicSnapshot}
          track={nowPlayingTrack}
          liked={nowPlayingTrack ? library.isLiked(nowPlayingTrack.id) : false}
          loading={loadingId !== null || musicSnapshot?.isBuffering === true}
          onClose={() => setNowPlayingOpen(false)}
          onTogglePlayback={togglePlayback}
          onPrevious={() => void playPrevious()}
          onRewind={rewindTenSeconds}
          roomActive={roomCode !== null}
          onLeaveRoom={() => void leaveRoomSession()}
          onNext={() => void playNext()}
          onSeek={(position) => {
            musicEngineRef.current?.seek(position);
            refresh();
          }}
          onToggleLike={() => {
            if (nowPlayingTrack) library.toggleLike(nowPlayingTrack);
          }}
          onAddToPlaylist={() => {
            if (nowPlayingTrack) setPlaylistDialogTrack(nowPlayingTrack);
          }}
          onDownload={() => {
            if (nowPlayingTrack) void downloadTrack(nowPlayingTrack);
          }}
          onChange={persistOptimizerChange}
        />
      )}
      <PlaylistDialog
        key={playlistDialogTrack?.id ?? "none"}
        track={playlistDialogTrack}
        playlists={library.library.playlists}
        onClose={() => setPlaylistDialogTrack(null)}
        onAdd={(playlistId) => {
          if (playlistDialogTrack) {
            library.addToPlaylist(playlistId, playlistDialogTrack);
          }
          setPlaylistDialogTrack(null);
        }}
        onCreate={(name) => {
          const id = library.createPlaylist(
            name,
            playlistDialogTrack ? [playlistDialogTrack] : [],
          );
          setPlaylistDialogTrack(null);
          setView({ name: "playlist", id });
        }}
      />
      <input
        ref={localFileInputRef}
        hidden
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg"
        aria-label="Choose an audio file from your device"
        onChange={(event) => {
          addLocalFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <GenreOnboarding
        open={genreOnboardingOpen}
        profile={taste.profile}
        onSave={updateTasteProfile}
        onClose={() => setGenreOnboardingOpen(false)}
      />

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setError("")}><X size={15} /></button>
        </div>
      )}

      <AiDjPanel
        open={aiOpen}
        activated={botActivated}
        onActivate={activateBot}
        loadingId={loadingId}
        searchTracks={searchTracks}
        onClose={() => setAiOpen(false)}
        onPlayTrack={playAiTrack}
        onPlayVoiceTrack={playTrackInMusic}
        onRunSet={(items) => void runAiSet(items)}
        onSavePlaylist={(title, tracks) => {
          const id = library.createPlaylist(title, tracks);
          setAiOpen(false);
          setView({ name: "playlist", id });
        }}
        onAddToPlaylist={(track) => setPlaylistDialogTrack(track)}
        aiQueue={aiQueue}
        aiQueueIndex={aiQueueIndex}
        onStopSet={stopAiSet}
        tasteProfile={tasteProfile}
        onVoiceVolumeDuck={duckVoicePlayback}
        onVoiceVolumeRestore={restoreVoicePlayback}
      />

    </main>
  );
}
