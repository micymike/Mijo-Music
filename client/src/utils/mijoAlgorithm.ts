import {
  getTrackArtist,
  normalizeArtistName,
  type TrackResult,
} from "../lib/tracks.ts";
import {
  genreMatchesTrack,
  scoreTrackArtist,
  scoreTrackTaste,
  type GenreId,
  type TasteProfile,
} from "./tasteProfile.ts";
import { isLowQualityTitle } from "./ecosystemQueue.ts";

export type RecommendationContext = {
  profile: TasteProfile | null;
  likedArtists?: ReadonlySet<string>;
  seedGenres?: GenreId[];
};

export type ScoredTrack = {
  track: TrackResult;
  score: number;
};

export function scoreRecommendation(
  track: TrackResult,
  context: RecommendationContext,
): number {
  let score = scoreTrackTaste(track, context.profile);
  score += Math.min(8, scoreTrackArtist(track, context.profile) / 3);
  const artistKey = normalizeArtistName(getTrackArtist(track));
  if (artistKey && context.likedArtists?.has(artistKey)) score += 4;
  if (
    context.seedGenres?.some((genre) => genreMatchesTrack(track, genre))
  ) {
    score += 5;
  }
  if (isLowQualityTitle(track.title)) score -= 50;
  return score;
}

export function pickDiverseTracks(
  scored: ScoredTrack[],
  limit: number,
  maxPerArtist = 2,
): TrackResult[] {
  const picks: TrackResult[] = [];
  const artistCounts = new Map<string, number>();
  for (const { track } of scored) {
    if (picks.length >= limit) break;
    const key = normalizeArtistName(getTrackArtist(track));
    if (key) {
      const count = artistCounts.get(key) ?? 0;
      if (count >= Math.max(1, maxPerArtist)) continue;
      artistCounts.set(key, count + 1);
    }
    picks.push(track);
  }
  return picks;
}

export type FreshRankOptions = {
  playedIds?: ReadonlySet<string>;
  limit?: number;
  maxPerArtist?: number;
};

export function rankFreshTracks(
  pool: TrackResult[],
  context: RecommendationContext,
  options: FreshRankOptions = {},
): TrackResult[] {
  const limit = Math.max(0, options.limit ?? 10);
  if (limit === 0) return [];
  const playedIds = options.playedIds;
  const seen = new Set<string>();
  const scored: ScoredTrack[] = [];
  for (const track of pool) {
    if (!track.id || seen.has(track.id)) continue;
    if (playedIds?.has(track.id)) continue;
    seen.add(track.id);
    scored.push({ track, score: scoreRecommendation(track, context) });
  }
  scored.sort(
    (left, right) =>
      right.score - left.score ||
      left.track.title.localeCompare(right.track.title),
  );
  return pickDiverseTracks(scored, limit, options.maxPerArtist ?? 2);
}

export function buildGenreMix(
  pool: TrackResult[],
  genre: GenreId,
  context: RecommendationContext,
  limit = 10,
): TrackResult[] {
  return rankFreshTracks(
    pool,
    { ...context, seedGenres: [genre] },
    { limit, maxPerArtist: 2 },
  );
}
