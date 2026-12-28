export type LyricLine = {
  time: number;
  text: string;
};

export type LyricsCandidate = {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  duration?: number | null;
};

const LRC_TIME = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

export function parseLrc(content: string | null | undefined): LyricLine[] {
  if (!content) return [];
  const lines: LyricLine[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const stamps = [...rawLine.matchAll(LRC_TIME)];
    if (stamps.length === 0) continue;
    const text = rawLine.replace(LRC_TIME, "").trim();
    for (const stamp of stamps) {
      const minutes = Number(stamp[1]);
      const seconds = Number(stamp[2]);
      const fraction = stamp[3] ? Number(stamp[3].padEnd(3, "0")) / 1000 : 0;
      lines.push({ time: minutes * 60 + seconds + fraction, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

export function activeLyricIndex(lines: readonly LyricLine[], position: number): number {
  let index = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time <= position) index = i;
    else break;
  }
  return index;
}

export function chooseLyrics(
  candidates: readonly LyricsCandidate[],
  durationSeconds: number | null | undefined,
): LyricsCandidate | null {
  let best: LyricsCandidate | null = null;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const hasSynced = Boolean(candidate.syncedLyrics?.trim());
    const hasPlain = Boolean(candidate.plainLyrics?.trim());
    if (!hasSynced && !hasPlain) continue;
    let score = hasSynced ? 100 : 40;
    if (
      hasSynced &&
      typeof candidate.duration === "number" &&
      typeof durationSeconds === "number" &&
      durationSeconds > 0
    ) {
      const diff = Math.abs(candidate.duration - durationSeconds);
      score -= Math.min(60, diff);
    }
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}
