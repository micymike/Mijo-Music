export type LoudnessNormalizerSettings = {
  enabled: boolean;
  targetLufs: number;
  maxBoostDb: number;
  maxCutDb: number;
};

export type LoudnessNormalizerState = {
  measuredLufs: number | null;
  gainDb: number;
};

export const DEFAULT_LOUDNESS_NORMALIZER: LoudnessNormalizerSettings = {
  enabled: true,
  targetLufs: -14,
  maxBoostDb: 6,
  maxCutDb: 12,
};

export const LOUDNESS_NORMALIZER_LIMITS = {
  targetLufsMin: -30,
  targetLufsMax: -5,
  maxDbLimit: 24,
};

const TICK_MS = 100;
const TICKS_PER_BLOCK = 4;
const BLOCK_WINDOW = 15;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = 10;
const GAIN_SMOOTHING_SECONDS = 0.4;
const CHANNEL_OFFSET = -0.691;
// Max gain travel per 400ms block: correction drifts inaudibly instead of
// pumping on dynamic passages.
const SLEW_DB_PER_BLOCK = 0.5;
const SETTLE_DEADBAND_DB = 0.05;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const loudnessFromPower = (power: number) =>
  CHANNEL_OFFSET + 10 * Math.log10(power);

export type LoudnessNormalizer = {
  readonly input: GainNode;
  readonly gain: GainNode;
  setSettings: (settings: LoudnessNormalizerSettings) => void;
  getSettings: () => LoudnessNormalizerSettings;
  getState: () => LoudnessNormalizerState;
  reset: () => void;
  dispose: () => void;
};

export function createLoudnessNormalizer(
  context: AudioContext,
): LoudnessNormalizer {
  const input = context.createGain();
  const gain = context.createGain();

  const splitter = context.createChannelSplitter(2);
  input.connect(splitter);

  const channels: {
    analyser: AnalyserNode;
    buffer: Float32Array<ArrayBuffer>;
    dispose: () => void;
  }[] = [];
  for (let channel = 0; channel < 2; channel += 1) {
    const shelf = context.createBiquadFilter();
    shelf.type = "highshelf";
    shelf.frequency.value = 1681.97;
    shelf.Q.value = 0.7071;
    shelf.gain.value = 3.9998;
    const highpass = context.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 38.13;
    highpass.Q.value = 0.5;
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    splitter.connect(shelf, channel);
    shelf.connect(highpass);
    highpass.connect(analyser);
    channels.push({
      analyser,
      buffer: new Float32Array(analyser.fftSize),
      dispose: () => {
        shelf.disconnect();
        highpass.disconnect();
        analyser.disconnect();
      },
    });
  }

  let settings: LoudnessNormalizerSettings = { ...DEFAULT_LOUDNESS_NORMALIZER };
  let measuredLufs: number | null = null;
  let gainDb = 0;
  let blockPowerSum = 0;
  let blockTicks = 0;
  const blockPowers: number[] = [];

  const meanSquare = (
    analyser: AnalyserNode,
    buffer: Float32Array<ArrayBuffer>,
  ): number => {
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      sum += buffer[index] * buffer[index];
    }
    return sum / buffer.length;
  };

  const tick = () => {
    if (!settings.enabled) return;
    let channelPower = 0;
    for (const { analyser, buffer } of channels) {
      channelPower += meanSquare(analyser, buffer);
    }
    blockPowerSum += channelPower;
    blockTicks += 1;
    if (blockTicks < TICKS_PER_BLOCK) return;
    blockPowers.push(blockPowerSum / blockTicks);
    if (blockPowers.length > BLOCK_WINDOW) blockPowers.shift();
    blockPowerSum = 0;
    blockTicks = 0;

    const audible = blockPowers.filter(
      (power) => power > 0 && loudnessFromPower(power) > ABSOLUTE_GATE_LUFS,
    );
    if (audible.length === 0) return;
    const ungatedMean =
      audible.reduce((total, power) => total + power, 0) / audible.length;
    const relativeGatePower = ungatedMean / 10 ** (RELATIVE_GATE_LU / 10);
    const integrated = audible.filter((power) => power >= relativeGatePower);
    const pooled = integrated.length > 0 ? integrated : audible;
    const integratedPower =
      pooled.reduce((total, power) => total + power, 0) / pooled.length;
    measuredLufs = loudnessFromPower(integratedPower);

    const targetGainDb = clamp(
      settings.targetLufs - measuredLufs,
      -settings.maxCutDb,
      settings.maxBoostDb,
    );
    if (Math.abs(targetGainDb - gainDb) < SETTLE_DEADBAND_DB) return;
    gainDb += clamp(
      targetGainDb - gainDb,
      -SLEW_DB_PER_BLOCK,
      SLEW_DB_PER_BLOCK,
    );
    gain.gain.setTargetAtTime(
      10 ** (gainDb / 20),
      context.currentTime,
      GAIN_SMOOTHING_SECONDS,
    );
  };

  const interval: ReturnType<typeof setInterval> = setInterval(tick, TICK_MS);

  return {
    input,
    gain,
    setSettings(next) {
      settings = {
        enabled: next.enabled,
        targetLufs: clamp(
          next.targetLufs,
          LOUDNESS_NORMALIZER_LIMITS.targetLufsMin,
          LOUDNESS_NORMALIZER_LIMITS.targetLufsMax,
        ),
        maxBoostDb: clamp(next.maxBoostDb, 0, LOUDNESS_NORMALIZER_LIMITS.maxDbLimit),
        maxCutDb: clamp(next.maxCutDb, 0, LOUDNESS_NORMALIZER_LIMITS.maxDbLimit),
      };
      if (!settings.enabled) {
        gainDb = 0;
        gain.gain.setTargetAtTime(1, context.currentTime, 0.1);
      }
    },
    getSettings() {
      return { ...settings };
    },
    getState() {
      return { measuredLufs, gainDb };
    },
    reset() {
      blockPowers.length = 0;
      blockPowerSum = 0;
      blockTicks = 0;
      measuredLufs = null;
    },
    dispose() {
      clearInterval(interval);
      input.disconnect();
      splitter.disconnect();
      for (const channel of channels) channel.dispose();
      gain.disconnect();
    },
  };
}