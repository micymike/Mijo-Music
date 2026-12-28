import {
  isLoudnessLevel,
  type LoudnessLevel,
} from "../lib/audio/OptimizerEngine.ts";

export const PLAYBACK_SETTINGS_KEY = "alhan-dj:playback:v1";

export type RepeatMode = "off" | "all" | "one";

export type PlaybackSettings = {
  normalize: LoudnessLevel;
  smoothTransitions: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function createPlaybackSettings(): PlaybackSettings {
  return { normalize: "normal", smoothTransitions: true, shuffle: false, repeat: "off" };
}

function isRepeatMode(value: unknown): value is RepeatMode {
  return value === "off" || value === "all" || value === "one";
}

export function normalizePlaybackSettings(value: unknown): PlaybackSettings {
  const fallback = createPlaybackSettings();
  if (!value || typeof value !== "object") return fallback;
  const record = value as Record<string, unknown>;
  return {
    normalize: isLoudnessLevel(record.normalize)
      ? record.normalize
      : fallback.normalize,
    smoothTransitions:
      typeof record.smoothTransitions === "boolean"
        ? record.smoothTransitions
        : fallback.smoothTransitions,
    shuffle:
      typeof record.shuffle === "boolean" ? record.shuffle : fallback.shuffle,
    repeat: isRepeatMode(record.repeat) ? record.repeat : fallback.repeat,
  };
}

export function loadPlaybackSettings(storage: StorageLike): PlaybackSettings {
  const saved = storage.getItem(PLAYBACK_SETTINGS_KEY);
  if (!saved) return createPlaybackSettings();
  try {
    return normalizePlaybackSettings(JSON.parse(saved) as unknown);
  } catch {
    return createPlaybackSettings();
  }
}

export function savePlaybackSettings(
  storage: StorageLike,
  settings: PlaybackSettings,
): void {
  storage.setItem(PLAYBACK_SETTINGS_KEY, JSON.stringify(settings));
}
