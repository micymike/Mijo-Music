"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { TrackResult } from "../lib/tracks";
import { activeLyricIndex, chooseLyrics, parseLrc, type LyricLine } from "../lib/lyrics";
import { parseTrackDisplay } from "../lib/search";

type LyricsState =
  | { status: "loading" }
  | { status: "ready"; synced: LyricLine[]; plain: string }
  | { status: "unavailable" }
  | { status: "error" };

const lyricsCache = new Map<string, Exclude<LyricsState, { status: "loading" }>>();

async function fetchLyrics(
  track: TrackResult,
  signal: AbortSignal,
): Promise<Exclude<LyricsState, { status: "loading" }>> {
  const { artist, title } = parseTrackDisplay(track);
  const duration = track.duration ?? undefined;
  const params = new URLSearchParams({ track_name: title });
  if (artist) params.set("artist_name", artist);
  if (duration) params.set("duration", String(Math.round(duration)));

  const getResponse = await fetch(`https://lrclib.net/api/get?${params}`, { signal });
  if (getResponse.ok) {
    const data = (await getResponse.json()) as {
      syncedLyrics?: string | null;
      plainLyrics?: string | null;
      duration?: number | null;
    };
    const chosen = chooseLyrics([data], duration);
    if (chosen) {
      return {
        status: "ready",
        synced: parseLrc(chosen.syncedLyrics),
        plain: chosen.plainLyrics?.trim() ?? "",
      };
    }
  }

  const searchParams = new URLSearchParams({ track_name: title });
  if (artist) searchParams.set("artist_name", artist);
  const searchResponse = await fetch(`https://lrclib.net/api/search?${searchParams}`, { signal });
  if (!searchResponse.ok) return { status: "unavailable" };
  const results = (await searchResponse.json()) as {
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
    duration?: number | null;
  }[];
  const chosen = chooseLyrics(Array.isArray(results) ? results : [], duration);
  if (!chosen) return { status: "unavailable" };
  return {
    status: "ready",
    synced: parseLrc(chosen.syncedLyrics),
    plain: chosen.plainLyrics?.trim() ?? "",
  };
}

export default function LyricsPanel({
  track,
  position,
  onSeek,
}: {
  track: TrackResult;
  position: number;
  onSeek: (position: number) => void;
}) {
  const display = useMemo(() => parseTrackDisplay(track), [track]);
  const cacheKey = `${display.artist}|${display.title}`.toLowerCase();
  const [retryCount, setRetryCount] = useState(0);
  const [fetched, setFetched] = useState<{
    key: string;
    result: Exclude<LyricsState, { status: "loading" }>;
  }>({ key: "", result: { status: "unavailable" } });
  const lineRefs = useRef(new Map<number, HTMLButtonElement>());
  const scrollRef = useRef<HTMLDivElement>(null);

  const fetchKey = `${cacheKey}#${retryCount}`;
  const cached = retryCount === 0 ? lyricsCache.get(cacheKey) : undefined;
  const state: LyricsState =
    cached ?? (fetched.key === fetchKey ? fetched.result : { status: "loading" });

  useEffect(() => {
    if (retryCount === 0 && lyricsCache.has(cacheKey)) return undefined;
    const controller = new AbortController();
    void fetchLyrics(track, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        lyricsCache.set(cacheKey, result);
        setFetched({ key: fetchKey, result });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFetched({ key: fetchKey, result: { status: "error" } });
        }
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.id, cacheKey, retryCount]);

  const synced = state.status === "ready" ? state.synced : [];
  const activeIndex = activeLyricIndex(synced, position);

  useEffect(() => {
    if (activeIndex < 0) return;
    const element = lineRefs.current.get(activeIndex);
    if (!element) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({
      block: "nearest",
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [activeIndex]);

  return (
    <section className="lyrics-panel" aria-label={`Lyrics for ${display.title}`}>
      {state.status === "loading" && (
        <p className="lyrics-state">Finding lyrics…</p>
      )}

      {state.status === "error" && (
        <div className="lyrics-state">
          <p>Couldn’t load lyrics right now.</p>
          <button type="button" onClick={() => setRetryCount((c) => c + 1)}>
            Try again
          </button>
        </div>
      )}

      {state.status === "unavailable" && (
        <div className="lyrics-state">
          <p>No lyrics found for this track yet.</p>
          <p>Instrumental, live versions, and very new releases often don’t have lyrics listed.</p>
        </div>
      )}

      {state.status === "ready" && synced.length > 0 && (
        <div className="lyrics-scroll" ref={scrollRef}>
          {synced.map((line, index) => (
            <button
              key={`${line.time}-${index}`}
              type="button"
              ref={(element) => {
                if (element) lineRefs.current.set(index, element);
                else lineRefs.current.delete(index);
              }}
              className={`lyric-line ${index === activeIndex ? "active" : ""}`}
              aria-current={index === activeIndex ? "true" : undefined}
              onClick={() => onSeek(line.time)}
            >
              {line.text || "…"}
            </button>
          ))}
        </div>
      )}

      {state.status === "ready" && synced.length === 0 && state.plain && (
        <div className="lyrics-scroll">
          <p className="lyrics-plain">{state.plain}</p>
        </div>
      )}
    </section>
  );
}
