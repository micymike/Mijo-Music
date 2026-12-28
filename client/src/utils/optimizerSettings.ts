import {
  DEFAULT_BASS_SHAPE,
  DEFAULT_LOUDNESS_NORMALIZER,
  isLoudnessLevel,
  type OptimizerSettings,
} from "../lib/audio/OptimizerEngine.ts";

export const OPTIMIZER_SETTINGS_KEY = "alhan-dj:optimizer:v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export function normalizeOptimizerSettings(
  value: unknown,
): OptimizerSettings | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const eq = record.eq as Record<string, unknown> | undefined;
  const bassShape = record.bassShape as Record<string, unknown> | undefined;
  const normalizer = record.normalizer as Record<string, unknown> | undefined;
  if (
    !isFiniteNumber(record.bass) ||
    !isFiniteNumber(record.treble) ||
    typeof record.vocal !== "boolean" ||
    !isLoudnessLevel(record.loudness) ||
    !eq ||
    !isFiniteNumber(eq.lowMid) ||
    !isFiniteNumber(eq.mid) ||
    !isFiniteNumber(eq.highMid) ||
    !isFiniteNumber(record.width) ||
    !bassShape ||
    !isFiniteNumber(bassShape.shelfMaxDb) ||
    !isFiniteNumber(bassShape.subMax) ||
    !isFiniteNumber(bassShape.subCutoff) ||
    !isFiniteNumber(bassShape.harmonicMax) ||
    !isFiniteNumber(bassShape.saturationDrive) ||
    !normalizer ||
    typeof normalizer.enabled !== "boolean" ||
    !isFiniteNumber(normalizer.targetLufs) ||
    !isFiniteNumber(normalizer.maxBoostDb) ||
    !isFiniteNumber(normalizer.maxCutDb)
  ) {
    return null;
  }
  return {
    bass: record.bass,
    treble: record.treble,
    vocal: record.vocal,
    loudness: record.loudness,
    eq: { lowMid: eq.lowMid, mid: eq.mid, highMid: eq.highMid },
    width: record.width,
    bassShape: {
      shelfMaxDb: bassShape.shelfMaxDb,
      subMax: bassShape.subMax,
      subCutoff: bassShape.subCutoff,
      harmonicMax: bassShape.harmonicMax,
      saturationDrive: bassShape.saturationDrive,
    },
    normalizer: {
      enabled: normalizer.enabled,
      targetLufs: normalizer.targetLufs,
      maxBoostDb: normalizer.maxBoostDb,
      maxCutDb: normalizer.maxCutDb,
    },
  };
}

export function loadOptimizerSettings(
  storage: StorageLike,
): OptimizerSettings | null {
  const saved = storage.getItem(OPTIMIZER_SETTINGS_KEY);
  if (!saved) return null;
  try {
    return normalizeOptimizerSettings(JSON.parse(saved) as unknown);
  } catch {
    return null;
  }
}

export function saveOptimizerSettings(
  storage: StorageLike,
  settings: OptimizerSettings,
): void {
  storage.setItem(
    OPTIMIZER_SETTINGS_KEY,
    JSON.stringify({
      bass: settings.bass,
      treble: settings.treble,
      vocal: settings.vocal,
      loudness: settings.loudness,
      eq: settings.eq,
      width: settings.width,
      bassShape: settings.bassShape ?? DEFAULT_BASS_SHAPE,
      normalizer: settings.normalizer ?? DEFAULT_LOUDNESS_NORMALIZER,
    }),
  );
}