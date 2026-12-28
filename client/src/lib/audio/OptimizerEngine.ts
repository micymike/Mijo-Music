import {
  createBassEnhancement,
  type BassEnhancement,
} from "./bassEnhancement.ts";
import {
  createLoudnessNormalizer,
  DEFAULT_LOUDNESS_NORMALIZER,
  LOUDNESS_NORMALIZER_LIMITS,
  type LoudnessNormalizer,
  type LoudnessNormalizerSettings,
  type LoudnessNormalizerState,
} from "./loudnessNormalizer.ts";

export {
  DEFAULT_LOUDNESS_NORMALIZER,
  LOUDNESS_NORMALIZER_LIMITS,
  type LoudnessNormalizerSettings,
  type LoudnessNormalizerState,
} from "./loudnessNormalizer.ts";

export type OptimizerPresetId = "flat" | "warm" | "club" | "vocal" | "bright";

export type OptimizerPresetOrCustom = OptimizerPresetId | "custom";

export type LoudnessLevel = "off" | "quiet" | "normal" | "loud";

export type OptimizerEqBand = "lowMid" | "mid" | "highMid";

export type OptimizerEqSettings = Record<OptimizerEqBand, number>;

export type OptimizerBassShape = {
  shelfMaxDb: number;
  subMax: number;
  subCutoff: number;
  harmonicMax: number;
  saturationDrive: number;
};

export type OptimizerNormalizerSettings = LoudnessNormalizerSettings;

export const LOUDNESS_LEVEL_ORDER: LoudnessLevel[] = [
  "off",
  "quiet",
  "normal",
  "loud",
];

export const BASS_SHAPE_LIMITS = {
  shelfMaxDbMax: 12,
  subMaxMax: 2,
  subCutoffMin: 30,
  subCutoffMax: 150,
  harmonicMaxMax: 1,
  saturationDriveMin: 1,
  saturationDriveMax: 8,
};

export const DEFAULT_BASS_SHAPE: OptimizerBassShape = {
  // 9dB (was 12): shelf + kick + parallel sub stacked into the final
  // limiter; the extra headroom keeps real limiting rare instead of constant.
  shelfMaxDb: 9,
  subMax: 1.6,
  subCutoff: 80,
  harmonicMax: 0.8,
  saturationDrive: 4,
};

export type OptimizerSettings = {
  bass: number;
  treble: number;
  vocal: boolean;
  loudness: LoudnessLevel;
  eq: OptimizerEqSettings;
  width: number;
  bassShape: OptimizerBassShape;
  normalizer: OptimizerNormalizerSettings;
};

export type OptimizerSnapshot = {
  preset: OptimizerPresetOrCustom;
  normalizerState: LoudnessNormalizerState;
} & OptimizerSettings;

export type OptimizerPreset = {
  label: string;
  shortLabel: string;
  blurb: string;
} & OptimizerSettings;

export const OPTIMIZER_PRESET_ORDER: OptimizerPresetId[] = [
  "flat",
  "warm",
  "club",
  "vocal",
  "bright",
];

const normalizerSettings = (
  enabled: boolean,
  targetLufs = DEFAULT_LOUDNESS_NORMALIZER.targetLufs,
): OptimizerNormalizerSettings => ({
  enabled,
  targetLufs,
  maxBoostDb: DEFAULT_LOUDNESS_NORMALIZER.maxBoostDb,
  maxCutDb: DEFAULT_LOUDNESS_NORMALIZER.maxCutDb,
});

export const OPTIMIZER_PRESETS: Record<OptimizerPresetId, OptimizerPreset> = {
  flat: {
    label: "Flat",
    shortLabel: "FLAT",
    blurb: "UNTOUCHED SIGNAL",
    bass: 0,
    treble: 0,
    vocal: false,
    loudness: "off",
    eq: { lowMid: 0, mid: 0, highMid: 0 },
    width: 1,
    bassShape: { ...DEFAULT_BASS_SHAPE },
    normalizer: normalizerSettings(false),
  },
  warm: {
    label: "Warm",
    shortLabel: "WARM",
    blurb: "ROUND LOW END",
    bass: 0.55,
    treble: 0.1,
    vocal: false,
    loudness: "off",
    eq: { lowMid: 1.5, mid: 0, highMid: -0.5 },
    width: 1,
    bassShape: { ...DEFAULT_BASS_SHAPE },
    normalizer: normalizerSettings(true),
  },
  club: {
    label: "Club",
    shortLabel: "CLUB",
    blurb: "DEEP BASS + GLUE",
    bass: 1,
    treble: 0.25,
    vocal: false,
    loudness: "normal",
    eq: { lowMid: 1, mid: 0, highMid: 0.5 },
    width: 1.1,
    bassShape: { ...DEFAULT_BASS_SHAPE },
    normalizer: normalizerSettings(true),
  },
  vocal: {
    label: "Vocal",
    shortLabel: "VOX",
    blurb: "FORWARD VOICE",
    bass: 0.25,
    treble: 0.4,
    vocal: true,
    loudness: "normal",
    eq: { lowMid: -1, mid: 2, highMid: 1 },
    width: 0.9,
    bassShape: { ...DEFAULT_BASS_SHAPE },
    normalizer: normalizerSettings(true),
  },
  bright: {
    label: "Bright",
    shortLabel: "BRIGHT",
    blurb: "AIR + CLARITY",
    bass: 0.15,
    treble: 0.8,
    vocal: false,
    loudness: "off",
    eq: { lowMid: -0.5, mid: 0.5, highMid: 2 },
    width: 1.15,
    bassShape: { ...DEFAULT_BASS_SHAPE },
    normalizer: normalizerSettings(true),
  },
};

export function isOptimizerPresetId(
  value: unknown,
): value is OptimizerPresetId {
  return (
    typeof value === "string" &&
    (OPTIMIZER_PRESET_ORDER as string[]).includes(value)
  );
}

export function isLoudnessLevel(value: unknown): value is LoudnessLevel {
  return (
    typeof value === "string" &&
    (LOUDNESS_LEVEL_ORDER as string[]).includes(value)
  );
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const clampBassShape = (
  shape: Partial<OptimizerBassShape>,
): OptimizerBassShape => ({
  shelfMaxDb: clamp(shape.shelfMaxDb ?? 0, 0, BASS_SHAPE_LIMITS.shelfMaxDbMax),
  subMax: clamp(shape.subMax ?? 0, 0, BASS_SHAPE_LIMITS.subMaxMax),
  subCutoff: clamp(
    shape.subCutoff ?? DEFAULT_BASS_SHAPE.subCutoff,
    BASS_SHAPE_LIMITS.subCutoffMin,
    BASS_SHAPE_LIMITS.subCutoffMax,
  ),
  harmonicMax: clamp(
    shape.harmonicMax ?? 0,
    0,
    BASS_SHAPE_LIMITS.harmonicMaxMax,
  ),
  saturationDrive: clamp(
    shape.saturationDrive ?? DEFAULT_BASS_SHAPE.saturationDrive,
    BASS_SHAPE_LIMITS.saturationDriveMin,
    BASS_SHAPE_LIMITS.saturationDriveMax,
  ),
});

const clampNormalizer = (
  settings: Partial<OptimizerNormalizerSettings>,
): OptimizerNormalizerSettings => ({
  enabled: settings.enabled ?? false,
  targetLufs: clamp(
    settings.targetLufs ?? DEFAULT_LOUDNESS_NORMALIZER.targetLufs,
    LOUDNESS_NORMALIZER_LIMITS.targetLufsMin,
    LOUDNESS_NORMALIZER_LIMITS.targetLufsMax,
  ),
  maxBoostDb: clamp(
    settings.maxBoostDb ?? DEFAULT_LOUDNESS_NORMALIZER.maxBoostDb,
    0,
    LOUDNESS_NORMALIZER_LIMITS.maxDbLimit,
  ),
  maxCutDb: clamp(
    settings.maxCutDb ?? DEFAULT_LOUDNESS_NORMALIZER.maxCutDb,
    0,
    LOUDNESS_NORMALIZER_LIMITS.maxDbLimit,
  ),
});

const TREBLE_MAX_DB = 8;
const VOCAL_DB = 4;
const KICK_FREQ = 60;
const KICK_MAX_DB = 3;
const EQ_DB_LIMIT = 6;
const WIDTH_MAX = 1.5;
const LOW_MID_XO = 250;
const MID_HIGH_XO = 4000;

const LOUDNESS_SETTINGS: Record<
  LoudnessLevel,
  { threshold: number; knee: number; ratio: number; makeup: number }
> = {
  off: { threshold: 0, knee: 0, ratio: 1, makeup: 1 },
  quiet: { threshold: -23, knee: 12, ratio: 2, makeup: 1.05 },
  normal: { threshold: -18, knee: 12, ratio: 3, makeup: 1.12 },
  loud: { threshold: -12, knee: 8, ratio: 4, makeup: 1.2 },
};

export class OptimizerEngine {
  readonly input: GainNode;
  readonly output: GainNode;
  readonly loudnessTap: GainNode;

  private readonly context: AudioContext;
  private readonly bassFilter: BiquadFilterNode;
  private readonly kickFilter: BiquadFilterNode;
  private readonly trebleFilter: BiquadFilterNode;
  private readonly vocalFilter: BiquadFilterNode;
  private readonly crossoverLow: BiquadFilterNode[] = [];
  private readonly crossoverMid: BiquadFilterNode[] = [];
  private readonly crossoverHigh: BiquadFilterNode[] = [];
  private readonly compLow: DynamicsCompressorNode;
  private readonly compMid: DynamicsCompressorNode;
  private readonly compHigh: DynamicsCompressorNode;
  private readonly loudnessSum: GainNode;
  private readonly makeup: GainNode;
  private readonly eqLowMid: BiquadFilterNode;
  private readonly eqMid: BiquadFilterNode;
  private readonly eqHighMid: BiquadFilterNode;
  private readonly widthSplitter: ChannelSplitterNode;
  private readonly widthMid: GainNode;
  private readonly widthSide: GainNode;
  private readonly widthSideNeg: GainNode;
  private readonly widthRightNeg: GainNode;
  private readonly widthMerger: ChannelMergerNode;
  private readonly bassEnhancement: BassEnhancement;
  private readonly loudnessNormalizer: LoudnessNormalizer;
  private preset: OptimizerPresetOrCustom;
  private bass = 0;
  private treble = 0;
  private vocal = false;
  private loudness: LoudnessLevel = "off";
  private eq: OptimizerEqSettings = { lowMid: 0, mid: 0, highMid: 0 };
  private width = 1;
  private bassShape: OptimizerBassShape = { ...DEFAULT_BASS_SHAPE };
  private normalizerSettings: OptimizerNormalizerSettings = {
    ...DEFAULT_LOUDNESS_NORMALIZER,
  };

  constructor(context: AudioContext, initialPreset: OptimizerPresetId = "flat") {
    this.context = context;
    this.preset = initialPreset;
    this.input = context.createGain();
    this.output = context.createGain();

    this.loudnessNormalizer = createLoudnessNormalizer(context);
    this.loudnessTap = this.loudnessNormalizer.input;

    this.bassFilter = context.createBiquadFilter();
    this.bassFilter.type = "lowshelf";
    this.bassFilter.frequency.value = 120;
    this.bassFilter.gain.value = 0;
    this.kickFilter = context.createBiquadFilter();
    this.kickFilter.type = "peaking";
    this.kickFilter.frequency.value = KICK_FREQ;
    this.kickFilter.Q.value = 1;
    this.kickFilter.gain.value = 0;

    this.trebleFilter = context.createBiquadFilter();
    this.trebleFilter.type = "highshelf";
    this.trebleFilter.frequency.value = 6500;
    this.trebleFilter.gain.value = 0;

    this.vocalFilter = context.createBiquadFilter();
    this.vocalFilter.type = "peaking";
    this.vocalFilter.frequency.value = 2500;
    this.vocalFilter.Q.value = 1;
    this.vocalFilter.gain.value = 0;

    const makeFilter = (
      type: BiquadFilterType,
      frequency: number,
      q = 0.7,
    ): BiquadFilterNode => {
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      return filter;
    };
    // 24dB/oct Linkwitz-Riley crossover triplets (flat summed response).
    this.crossoverLow.push(
      makeFilter("lowpass", LOW_MID_XO),
      makeFilter("lowpass", LOW_MID_XO),
    );
    this.crossoverMid.push(
      makeFilter("highpass", LOW_MID_XO),
      makeFilter("highpass", LOW_MID_XO),
      makeFilter("lowpass", MID_HIGH_XO),
      makeFilter("lowpass", MID_HIGH_XO),
    );
    this.crossoverHigh.push(
      makeFilter("highpass", MID_HIGH_XO),
      makeFilter("highpass", MID_HIGH_XO),
    );
    const makeComp = (): DynamicsCompressorNode => {
      const comp = context.createDynamicsCompressor();
      comp.threshold.value = LOUDNESS_SETTINGS.off.threshold;
      comp.knee.value = LOUDNESS_SETTINGS.off.knee;
      comp.ratio.value = LOUDNESS_SETTINGS.off.ratio;
      comp.attack.value = 0.01;
      comp.release.value = 0.25;
      return comp;
    };
    this.compLow = makeComp();
    this.compMid = makeComp();
    this.compHigh = makeComp();
    this.loudnessSum = context.createGain();

    this.makeup = context.createGain();
    this.makeup.gain.value = 1;

    this.eqLowMid = makeFilter("peaking", 300, 1);
    this.eqMid = makeFilter("peaking", 1200, 1);
    this.eqHighMid = makeFilter("peaking", 5000, 1);

    this.widthSplitter = context.createChannelSplitter(2);
    this.widthMerger = context.createChannelMerger(2);
    this.widthMid = context.createGain();
    this.widthMid.gain.value = 0.5;
    this.widthSide = context.createGain();
    this.widthSide.gain.value = 0.5;
    this.widthSideNeg = context.createGain();
    this.widthSideNeg.gain.value = -1;
    this.widthRightNeg = context.createGain();
    this.widthRightNeg.gain.value = -1;

    // Spotify order: loudness normalization first (measured on the raw
    // track via loudnessTap), then glue compression, then tone shaping.
    // Compression must never fight the bass, treble, or vocal boosts.
    this.input.connect(this.loudnessNormalizer.gain);
    const wireBand = (
      filters: BiquadFilterNode[],
      comp: DynamicsCompressorNode,
    ): void => {
      let head: AudioNode = this.loudnessNormalizer.gain;
      for (const filter of filters) {
        head.connect(filter);
        head = filter;
      }
      head.connect(comp);
      comp.connect(this.loudnessSum);
    };
    wireBand(this.crossoverLow, this.compLow);
    wireBand(this.crossoverMid, this.compMid);
    wireBand(this.crossoverHigh, this.compHigh);
    this.loudnessSum.connect(this.makeup);
    this.makeup.connect(this.bassFilter);
    this.bassFilter.connect(this.kickFilter);
    this.kickFilter.connect(this.trebleFilter);
    this.trebleFilter.connect(this.vocalFilter);
    this.vocalFilter.connect(this.eqLowMid);
    this.eqLowMid.connect(this.eqMid);
    this.eqMid.connect(this.eqHighMid);
    this.eqHighMid.connect(this.widthSplitter);
    this.widthSplitter.connect(this.widthMid, 0);
    this.widthSplitter.connect(this.widthMid, 1);
    this.widthSplitter.connect(this.widthSide, 0);
    this.widthSplitter.connect(this.widthSideNeg, 1);
    this.widthSideNeg.connect(this.widthSide);
    this.widthMid.connect(this.widthMerger, 0, 0);
    this.widthSide.connect(this.widthMerger, 0, 0);
    this.widthMid.connect(this.widthMerger, 0, 1);
    this.widthSide.connect(this.widthRightNeg);
    this.widthRightNeg.connect(this.widthMerger, 0, 1);
    this.widthMerger.connect(this.output);

    this.bassEnhancement = createBassEnhancement(
      context,
      this.bassFilter,
      this.output,
    );
    this.applyPreset(initialPreset);
  }

  setPreset(preset: OptimizerPresetId): void {
    this.applyPreset(preset);
  }

  setBass(value: number): void {
    this.bass = clamp(value, 0, 1);
    this.preset = "custom";
    this.applyBass(this.context.currentTime);
  }

  setTreble(value: number): void {
    this.treble = clamp(value, 0, 1);
    this.preset = "custom";
    this.applyTreble(this.context.currentTime);
  }

  setVocal(enabled: boolean): void {
    this.vocal = enabled;
    this.preset = "custom";
    this.applyVocal(this.context.currentTime);
  }

  setLoudness(enabled: boolean): void {
    this.setLoudnessLevel(enabled ? "normal" : "off");
  }

  setLoudnessLevel(level: LoudnessLevel): void {
    this.loudness = level;
    this.preset = "custom";
    this.applyLoudness(this.context.currentTime);
  }

  setEqBand(band: OptimizerEqBand, db: number): void {
    this.eq[band] = clamp(db, -EQ_DB_LIMIT, EQ_DB_LIMIT);
    this.preset = "custom";
    this.applyEq(this.context.currentTime);
  }

  setWidth(value: number): void {
    this.width = clamp(value, 0, WIDTH_MAX);
    this.preset = "custom";
    this.applyWidth(this.context.currentTime);
  }

  setBassShape(shape: Partial<OptimizerBassShape>): void {
    this.bassShape = clampBassShape({ ...this.bassShape, ...shape });
    this.preset = "custom";
    this.applyBass(this.context.currentTime);
  }

  setNormalizerSettings(
    settings: Partial<OptimizerNormalizerSettings>,
  ): void {
    this.normalizerSettings = clampNormalizer({
      ...this.normalizerSettings,
      ...settings,
    });
    this.preset = "custom";
    this.applyNormalizer();
  }

  applySettings(settings: OptimizerSettings): void {
    const now = this.context.currentTime;
    this.preset = "custom";
    this.bass = clamp(settings.bass, 0, 1);
    this.treble = clamp(settings.treble, 0, 1);
    this.vocal = settings.vocal;
    this.loudness = settings.loudness;
    this.eq = {
      lowMid: clamp(settings.eq.lowMid, -EQ_DB_LIMIT, EQ_DB_LIMIT),
      mid: clamp(settings.eq.mid, -EQ_DB_LIMIT, EQ_DB_LIMIT),
      highMid: clamp(settings.eq.highMid, -EQ_DB_LIMIT, EQ_DB_LIMIT),
    };
    this.width = clamp(settings.width, 0, WIDTH_MAX);
    this.bassShape = clampBassShape(settings.bassShape);
    this.normalizerSettings = clampNormalizer(settings.normalizer);
    this.applyBass(now);
    this.applyTreble(now);
    this.applyVocal(now);
    this.applyLoudness(now);
    this.applyEq(now);
    this.applyWidth(now);
    this.applyNormalizer();
  }

  resetLoudness(): void {
    this.loudnessNormalizer.reset();
  }

  getSnapshot(): OptimizerSnapshot {
    return {
      preset: this.preset,
      bass: this.bass,
      treble: this.treble,
      vocal: this.vocal,
      loudness: this.loudness,
      eq: { ...this.eq },
      width: this.width,
      bassShape: { ...this.bassShape },
      normalizer: { ...this.normalizerSettings },
      normalizerState: this.loudnessNormalizer.getState(),
    };
  }

  dispose(): void {
    this.bassEnhancement.dispose();
    this.loudnessNormalizer.dispose();
    this.input.disconnect();
    for (const filter of [
      ...this.crossoverLow,
      ...this.crossoverMid,
      ...this.crossoverHigh,
    ]) {
      filter.disconnect();
    }
    this.compLow.disconnect();
    this.compMid.disconnect();
    this.compHigh.disconnect();
    this.loudnessSum.disconnect();
    this.bassFilter.disconnect();
    this.kickFilter.disconnect();
    this.trebleFilter.disconnect();
    this.vocalFilter.disconnect();
    this.eqLowMid.disconnect();
    this.eqMid.disconnect();
    this.eqHighMid.disconnect();
    this.widthSplitter.disconnect();
    this.widthMid.disconnect();
    this.widthSide.disconnect();
    this.widthSideNeg.disconnect();
    this.widthRightNeg.disconnect();
    this.widthMerger.disconnect();
    this.makeup.disconnect();
    this.output.disconnect();
  }

  private applyPreset(preset: OptimizerPresetId): void {
    const settings = OPTIMIZER_PRESETS[preset];
    if (!settings) return;
    const now = this.context.currentTime;
    this.preset = preset;
    this.bass = settings.bass;
    this.treble = settings.treble;
    this.vocal = settings.vocal;
    this.loudness = settings.loudness;
    this.eq = { ...settings.eq };
    this.width = settings.width;
    this.bassShape = { ...settings.bassShape };
    this.normalizerSettings = { ...settings.normalizer };
    this.applyBass(now);
    this.applyTreble(now);
    this.applyVocal(now);
    this.applyLoudness(now);
    this.applyEq(now);
    this.applyWidth(now);
    this.applyNormalizer();
  }

  private applyBass(now: number): void {
    this.bassFilter.gain.setTargetAtTime(
      this.bass * this.bassShape.shelfMaxDb,
      now,
      0.02,
    );
    this.kickFilter.gain.setTargetAtTime(this.bass * KICK_MAX_DB, now, 0.02);
    this.bassEnhancement.subFilter.frequency.setTargetAtTime(
      this.bassShape.subCutoff,
      now,
      0.05,
    );
    this.bassEnhancement.subGain.gain.setTargetAtTime(
      this.bass * this.bassShape.subMax,
      now,
      0.05,
    );
    this.bassEnhancement.setDrive(this.bassShape.saturationDrive);
    this.bassEnhancement.harmonicGain.gain.setTargetAtTime(
      this.bass * this.bassShape.harmonicMax,
      now,
      0.05,
    );
  }

  private applyTreble(now: number): void {
    this.trebleFilter.gain.setTargetAtTime(
      this.treble * TREBLE_MAX_DB,
      now,
      0.02,
    );
  }

  private applyVocal(now: number): void {
    this.vocalFilter.gain.setTargetAtTime(this.vocal ? VOCAL_DB : 0, now, 0.02);
  }

  private applyLoudness(now: number): void {
    const settings = LOUDNESS_SETTINGS[this.loudness];
    for (const comp of [this.compLow, this.compMid, this.compHigh]) {
      comp.threshold.setTargetAtTime(settings.threshold, now, 0.02);
      comp.knee.setTargetAtTime(settings.knee, now, 0.02);
      comp.ratio.setTargetAtTime(settings.ratio, now, 0.02);
    }
    this.makeup.gain.setTargetAtTime(settings.makeup, now, 0.02);
  }

  private applyNormalizer(): void {
    this.loudnessNormalizer.setSettings(this.normalizerSettings);
  }

  private applyEq(now: number): void {
    this.eqLowMid.gain.setTargetAtTime(this.eq.lowMid, now, 0.02);
    this.eqMid.gain.setTargetAtTime(this.eq.mid, now, 0.02);
    this.eqHighMid.gain.setTargetAtTime(this.eq.highMid, now, 0.02);
  }

  private applyWidth(now: number): void {
    this.widthSide.gain.setTargetAtTime(this.width / 2, now, 0.02);
  }
}
