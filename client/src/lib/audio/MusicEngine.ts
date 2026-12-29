import {
  attachMediaElementToDocument,
  detachMediaElementFromDocument,
  installAudioUnlockHandlers,
} from "./audioSession.ts";
import { getMediaElementSource } from "./mediaElementSource.ts";
import {
  OptimizerEngine,
  type LoudnessLevel,
  type OptimizerBassShape,
  type OptimizerEqBand,
  type OptimizerNormalizerSettings,
  type OptimizerPresetId,
  type OptimizerSettings,
  type OptimizerSnapshot,
} from "./OptimizerEngine.ts";
import {
  isAbortedMediaError,
  isInterruptedPlayError,
} from "./playErrors.ts";

export type MusicSnapshot = {
  title: string;
  trackId: string | null;
  channelTitle: string | null;
  thumbnail: string | null;
  duration: number;
  position: number;
  buffered: number;
  isPlaying: boolean;
  isBuffering: boolean;
  volume: number;
  optimizer: OptimizerSnapshot;
};

export class MusicEngine {
  readonly analyser: AnalyserNode;
  readonly context: AudioContext;
  private readonly sourceOutput: GainNode;
  private readonly optimizer: OptimizerEngine;
  private readonly master: GainNode;
  private readonly limiter: DynamicsCompressorNode;
  private readonly ceiling: GainNode;
  private readonly removeAudioUnlockHandlers: () => void;
  private mediaElement: HTMLAudioElement | null = null;
  private mediaElementSource: MediaElementAudioSourceNode | null = null;
  private mediaObjectUrl: string | null = null;
  private durationHint = 0;
  private title = "No track loaded";
  private trackId: string | null = null;
  private channelTitle: string | null = null;
  private thumbnail: string | null = null;
  private playing = false;
  private buffering = false;
  private loadGeneration = 0;
  private volume = 1;
  private streaming = false;
  private smoothTransitions = true;
  private readonly fadeOutSeconds = 3;
  private readonly fadeInSeconds = 1.2;
  private onEnded: (() => void) | null = null;
  private onPlaybackError: ((error: Error) => void) | null = null;

  constructor(context?: AudioContext, masterInput?: AudioNode) {
    this.context =
      context ??
      new AudioContext({
        latencyHint: "interactive",
      });
    this.removeAudioUnlockHandlers = installAudioUnlockHandlers(this.context);
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;
    this.sourceOutput = this.context.createGain();
    this.sourceOutput.gain.value = this.volume;
    this.optimizer = new OptimizerEngine(this.context, "club");
    this.master = this.context.createGain();
    this.limiter = this.context.createDynamicsCompressor();
    // True limiter settings. The previous -6dB / ratio-3 setup was gentle
    // compression: with the optimizer chain stacking normalizer boost,
    // band makeup, shelf (+9dB), kick, and parallel sub, peaks routinely
    // exceeded 0dBFS and hard-clipped — heard as scratches/crackle.
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.2;
    this.ceiling = this.context.createGain();
    this.ceiling.gain.value = 0.89; // -1dB ceiling after the limiter

    this.sourceOutput.connect(this.optimizer.input);
    this.optimizer.output.connect(this.analyser);
    if (masterInput) {
      this.analyser.connect(masterInput);
    } else {
      this.analyser.connect(this.master);
      this.master.connect(this.limiter);
      this.limiter.connect(this.ceiling);
      this.ceiling.connect(this.context.destination);
    }
  }

  async resume(): Promise<void> {
    if (this.context.state !== "running" && this.context.state !== "closed") {
      await this.context.resume();
    }
  }

  private createMediaElement(): HTMLAudioElement {
    if (this.mediaElement) return this.mediaElement;
    const element = new Audio();
    element.crossOrigin = "anonymous";
    element.preload = "auto";
    element.addEventListener("ended", () => {
      if (!this.streaming) return;
      this.playing = false;
      this.buffering = false;
      this.onEnded?.();
    });
    element.addEventListener("timeupdate", () => {
      if (!this.streaming || !this.playing) return;
      this.applyFadeGain();
    });
    element.addEventListener("loadstart", () => {
      this.buffering = true;
    });
    element.addEventListener("waiting", () => {
      this.buffering = true;
      console.debug("[audio] Music stream buffering (waiting for data).");
    });
    element.addEventListener("stalled", () => {
      this.buffering = true;
      console.debug("[audio] Music stream stalled (network).");
    });
    element.addEventListener("playing", () => {
      this.buffering = false;
    });
    element.addEventListener("canplay", () => {
      if (!this.playing) this.buffering = false;
    });
    element.addEventListener("error", () => {
      if (!this.streaming || !element.error) return;
      // Switching tracks aborts the old source (MEDIA_ERR_ABORTED) and can
      // surface a stale-source error after the new track started. Neither
      // is a user-visible failure — and neither may clobber the new
      // track's playing/buffering state.
      if (isAbortedMediaError(element.error.code)) return;
      const src = element.currentSrc || element.src;
      if (this.trackId && src && !src.includes(encodeURIComponent(this.trackId))) return;
      this.playing = false;
      this.buffering = false;
      this.onPlaybackError?.(
        new Error(
          element.error.message ||
            `Audio streaming failed (media error ${element.error.code}).`,
        ),
      );
    });
    attachMediaElementToDocument(element);
    this.mediaElement = element;
    this.mediaElementSource = getMediaElementSource(this.context, element);
    this.mediaElementSource.connect(this.sourceOutput);
    this.mediaElementSource.connect(this.optimizer.loudnessTap);
    return element;
  }

  private clearMediaElement(): void {
    if (this.mediaElement) {
      this.mediaElement.pause();
      this.mediaElement.removeAttribute("src");
      this.mediaElement.load();
    }
    if (this.mediaObjectUrl) {
      URL.revokeObjectURL(this.mediaObjectUrl);
      this.mediaObjectUrl = null;
    }
  }

  async loadUrl(
    url: string,
    title: string,
    metadata: {
      id: string | null;
      channelTitle: string;
      thumbnail: string;
      duration?: number;
    },
  ): Promise<void> {
    this.loadGeneration += 1;
    await this.resume();
    this.pause();
    this.streaming = false;
    this.clearMediaElement();
    this.resetLoudness();
    const element = this.createMediaElement();
    element.src = url;
    element.load();
    this.buffering = true;
    this.streaming = true;
    this.optimizer.resetLoudness();
    this.durationHint =
      typeof metadata.duration === "number" && metadata.duration > 0
        ? metadata.duration
        : 0;
    this.title = title;
    this.trackId = metadata.id;
    this.channelTitle = metadata.channelTitle;
    this.thumbnail = metadata.thumbnail;
  }

  async loadFile(file: File): Promise<void> {
    const objectUrl = URL.createObjectURL(file);
    try {
      const title = file.name.replace(/\.[^.]+$/, "") || file.name;
      await this.loadUrl(objectUrl, title, {
        id: null,
        channelTitle: "Your device",
        thumbnail: "",
      });
      this.mediaObjectUrl = objectUrl;
    } catch (error) {
      URL.revokeObjectURL(objectUrl);
      throw error;
    }
  }

  play(): void {
    if (!this.streaming || !this.mediaElement || this.playing) return;
    if (this.duration > 0 && this.mediaElement.currentTime >= this.duration) {
      this.mediaElement.currentTime = 0;
    }
    const generation = this.loadGeneration;
    this.playing = true;
    if (this.smoothTransitions && this.mediaElement.currentTime < 1) {
      this.sourceOutput.gain.setTargetAtTime(
        this.volume,
        this.context.currentTime,
        this.fadeInSeconds / 3,
      );
    }
    void this.mediaElement.play().catch((reason: unknown) => {
      // Stale rejection: a newer load superseded this play attempt (rapid
      // switching / auto-advance). Don't touch the new track's flags and
      // don't surface an error for a song that is actually playing.
      if (generation !== this.loadGeneration) return;
      this.playing = false;
      this.buffering = false;
      if (isInterruptedPlayError(reason)) return;
      this.onPlaybackError?.(
        reason instanceof Error ? reason : new Error("Audio playback could not start."),
      );
    });
  }

  pause(): void {
    if (!this.mediaElement) return;
    this.mediaElement.pause();
    this.playing = false;
    this.buffering = false;
  }

  togglePlayback(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(position: number): void {
    if (!this.streaming || !this.mediaElement) return;
    const duration = this.duration;
    this.mediaElement.currentTime = Math.max(
      0,
      duration > 0 ? Math.min(position, duration) : position,
    );
  }

  setVolume(value: number): void {
    this.volume = Math.min(1, Math.max(0, value));
    this.applyFadeGain();
  }

  setSmoothTransitions(enabled: boolean): void {
    this.smoothTransitions = enabled;
    this.applyFadeGain();
  }

  private applyFadeGain(): void {
    if (!this.mediaElement) {
      this.sourceOutput.gain.setTargetAtTime(
        this.volume,
        this.context.currentTime,
        0.02,
      );
      return;
    }
    let target = this.volume;
    if (this.smoothTransitions && this.streaming) {
      const duration = this.duration;
      if (duration > this.fadeOutSeconds * 2) {
        const remaining = duration - this.mediaElement.currentTime;
        if (remaining < this.fadeOutSeconds) {
          target =
            this.volume *
            Math.max(0, Math.min(1, remaining / this.fadeOutSeconds));
        }
      }
    }
    this.sourceOutput.gain.setTargetAtTime(
      target,
      this.context.currentTime,
      0.1,
    );
  }

  setOptimizerPreset(preset: OptimizerPresetId): void {
    this.optimizer.setPreset(preset);
  }

  setOptimizerBass(value: number): void {
    this.optimizer.setBass(value);
  }

  setOptimizerTreble(value: number): void {
    this.optimizer.setTreble(value);
  }

  setOptimizerVocal(enabled: boolean): void {
    this.optimizer.setVocal(enabled);
  }

  setOptimizerLoudness(enabled: boolean): void {
    this.optimizer.setLoudness(enabled);
  }

  setOptimizerLoudnessLevel(level: LoudnessLevel): void {
    this.optimizer.setLoudnessLevel(level);
  }

  setOptimizerEqBand(band: OptimizerEqBand, db: number): void {
    this.optimizer.setEqBand(band, db);
  }

  setOptimizerWidth(value: number): void {
    this.optimizer.setWidth(value);
  }

  setOptimizerBassShape(shape: Partial<OptimizerBassShape>): void {
    this.optimizer.setBassShape(shape);
  }

  setOptimizerNormalizer(
    settings: Partial<OptimizerNormalizerSettings>,
  ): void {
    this.optimizer.setNormalizerSettings(settings);
  }

  resetLoudness(): void {
    this.optimizer.resetLoudness();
  }

  applyOptimizerSettings(settings: OptimizerSettings): void {
    this.optimizer.applySettings(settings);
  }

  setOnEnded(handler: (() => void) | null): void {
    this.onEnded = handler;
  }

  setOnPlaybackError(handler: ((error: Error) => void) | null): void {
    this.onPlaybackError = handler;
  }

  get position(): number {
    return this.streaming ? this.mediaElement?.currentTime ?? 0 : 0;
  }

  get buffered(): number {
    if (!this.streaming || !this.mediaElement) return 0;
    try {
      const ranges = this.mediaElement.buffered;
      if (ranges.length === 0) return 0;
      const end = ranges.end(ranges.length - 1);
      const duration = this.duration;
      return duration > 0 ? Math.min(end, duration) : end;
    } catch {
      return 0;
    }
  }

  get duration(): number {
    if (!this.streaming) return 0;
    return Number.isFinite(this.mediaElement?.duration)
      ? this.mediaElement!.duration
      : this.durationHint;
  }

  getSnapshot(): MusicSnapshot {
    return {
      title: this.title,
      trackId: this.trackId,
      channelTitle: this.channelTitle,
      thumbnail: this.thumbnail,
      duration: this.duration,
      position: this.position,
      buffered: this.buffered,
      isPlaying: this.playing,
      isBuffering: this.buffering,
      volume: this.volume,
      optimizer: this.optimizer.getSnapshot(),
    };
  }

  dispose(): void {
    this.pause();
    this.streaming = false;
    this.clearMediaElement();
    this.mediaElementSource?.disconnect();
    this.mediaElementSource = null;
    detachMediaElementFromDocument(this.mediaElement);
    this.mediaElement = null;
    this.sourceOutput.disconnect();
    this.optimizer.dispose();
    this.analyser.disconnect();
    this.master.disconnect();
    this.limiter.disconnect();
    this.ceiling.disconnect();
    this.removeAudioUnlockHandlers();
    void this.context.close().catch(() => {});
  }
}
