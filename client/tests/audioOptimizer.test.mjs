import assert from "node:assert/strict";
import test from "node:test";
import { MusicEngine } from "../src/lib/audio/MusicEngine.ts";
import { OptimizerEngine } from "../src/lib/audio/OptimizerEngine.ts";
import { getMediaElementSource } from "../src/lib/audio/mediaElementSource.ts";

class FakeParam {
  value = 0;
  connections = [];
  setTargetAtTime(value) {
    this.value = value;
  }
}

class FakeNode {
  connections = [];
  routes = [];
  connect(node, output = 0, input = 0) {
    this.connections.push(node);
    this.routes.push({ node, output, input });
  }
  disconnect(node) {
    if (node) {
      const connection = this.connections.indexOf(node);
      if (connection < 0) throw new Error("Audio node is not connected.");
      this.connections.splice(connection, 1);
      return;
    }
    this.connections = [];
  }
}

class FakeAudioContext {
  state = "suspended";
  currentTime = 0;
  sampleRate = 8_000;
  destination = new FakeNode();
  mediaElementSources = [];
  resumeCalls = 0;

  resume() {
    this.resumeCalls += 1;
    this.state = "running";
    return Promise.resolve();
  }

  close() {
    return Promise.resolve();
  }

  createGain() {
    return Object.assign(new FakeNode(), { gain: new FakeParam() });
  }

  createAnalyser() {
    return Object.assign(new FakeNode(), {
      fftSize: 0,
      smoothingTimeConstant: 0,
      getFloatTimeDomainData(target) {
        target.fill(0);
      },
    });
  }

  createMediaElementSource(element) {
    const source = Object.assign(new FakeNode(), {
      context: this,
      mediaElement: element,
    });
    this.mediaElementSources.push(source);
    return source;
  }

  createBiquadFilter() {
    return Object.assign(new FakeNode(), {
      type: "",
      frequency: new FakeParam(),
      gain: new FakeParam(),
      Q: new FakeParam(),
    });
  }

  createDynamicsCompressor() {
    return Object.assign(new FakeNode(), {
      threshold: new FakeParam(),
      knee: new FakeParam(),
      ratio: new FakeParam(),
      attack: new FakeParam(),
      release: new FakeParam(),
    });
  }

  createChannelSplitter() {
    return new FakeNode();
  }

  createChannelMerger() {
    return new FakeNode();
  }

  createWaveShaper() {
    return Object.assign(new FakeNode(), {
      curve: null,
      oversample: "none",
    });
  }

  createBuffer(numberOfChannels, length, sampleRate) {
    const channels = Array.from(
      { length: numberOfChannels },
      () => new Float32Array(length),
    );
    return {
      numberOfChannels,
      length,
      sampleRate,
      getChannelData: (channel) => channels[channel],
    };
  }
}

class FakeAudioElement {
  crossOrigin = null;
  preload = "";
  src = "";
  currentTime = 0;
  duration = Number.NaN;
  playbackRate = 1;
  paused = true;
  error = null;
  listeners = new Map();
  volume = 1;

  addEventListener(name, callback) {
    const callbacks = this.listeners.get(name) ?? [];
    callbacks.push(callback);
    this.listeners.set(name, callbacks);
  }

  removeAttribute(name) {
    if (name === "src") this.src = "";
  }

  load() {}

  play() {
    this.paused = false;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  emit(name) {
    for (const callback of this.listeners.get(name) ?? []) callback();
  }
}

function assertNear(actual, expected) {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `expected ${actual} to be near ${expected}`,
  );
}

test("reuses each media element source within its AudioContext", () => {
  const context = new FakeAudioContext();
  const element = {};
  const first = getMediaElementSource(context, element);
  const second = getMediaElementSource(context, element);

  assert.equal(first, second);
  assert.equal(context.mediaElementSources.length, 1);
  assert.throws(
    () => getMediaElementSource(new FakeAudioContext(), element),
    /more than one AudioContext/,
  );
});

test("applies optimizer presets with independent bass, treble, vocal, and loudness", () => {
  const context = new FakeAudioContext();
  const optimizer = new OptimizerEngine(context, "club");

  assert.deepEqual(optimizer.getSnapshot(), {
    preset: "club",
    bass: 1,
    treble: 0.25,
    vocal: false,
    loudness: "normal",
    eq: { lowMid: 1, mid: 0, highMid: 0.5 },
    width: 1.1,
    bassShape: {
      shelfMaxDb: 12,
      subMax: 1.6,
      subCutoff: 80,
      harmonicMax: 0.8,
      saturationDrive: 4,
    },
    normalizer: { enabled: true, targetLufs: -14, maxBoostDb: 6, maxCutDb: 12 },
    normalizerState: { measuredLufs: null, gainDb: 0 },
  });
  assert.ok(
    optimizer.input.connections.includes(optimizer.loudnessNormalizer.gain),
  );
  assert.ok(
    optimizer.loudnessNormalizer.gain.connections.includes(
      optimizer.crossoverLow[0],
    ),
  );
  assert.ok(
    optimizer.loudnessNormalizer.gain.connections.includes(
      optimizer.crossoverMid[0],
    ),
  );
  assert.ok(
    optimizer.loudnessNormalizer.gain.connections.includes(
      optimizer.crossoverHigh[0],
    ),
  );
  assert.ok(optimizer.crossoverLow[1].connections.includes(optimizer.compLow));
  assert.ok(optimizer.compLow.connections.includes(optimizer.loudnessSum));
  assert.ok(optimizer.compMid.connections.includes(optimizer.loudnessSum));
  assert.ok(optimizer.compHigh.connections.includes(optimizer.loudnessSum));
  assert.ok(optimizer.loudnessSum.connections.includes(optimizer.makeup));
  assert.ok(optimizer.makeup.connections.includes(optimizer.bassFilter));
  assert.ok(optimizer.bassFilter.connections.includes(optimizer.kickFilter));
  assert.ok(optimizer.kickFilter.connections.includes(optimizer.trebleFilter));
  assert.ok(
    optimizer.trebleFilter.connections.includes(optimizer.vocalFilter),
  );
  assert.ok(optimizer.vocalFilter.connections.includes(optimizer.eqLowMid));
  assert.ok(optimizer.eqLowMid.connections.includes(optimizer.eqMid));
  assert.ok(optimizer.eqMid.connections.includes(optimizer.eqHighMid));
  assert.ok(
    optimizer.eqHighMid.connections.includes(optimizer.widthSplitter),
  );
  assert.ok(optimizer.widthMerger.connections.includes(optimizer.output));

  assertNear(optimizer.bassFilter.gain.value, 12);
  assert.equal(optimizer.kickFilter.type, "peaking");
  assert.equal(optimizer.kickFilter.frequency.value, 60);
  assertNear(optimizer.kickFilter.gain.value, 3);
  assertNear(optimizer.bassEnhancement.subGain.gain.value, 1.6);
  assertNear(optimizer.bassEnhancement.harmonicGain.gain.value, 0.8);
  assertNear(optimizer.trebleFilter.gain.value, 2);
  assert.equal(optimizer.vocalFilter.gain.value, 0);
  for (const comp of [
    optimizer.compLow,
    optimizer.compMid,
    optimizer.compHigh,
  ]) {
    assert.equal(comp.threshold.value, -18);
    assert.equal(comp.ratio.value, 3);
  }
  assert.equal(optimizer.makeup.gain.value, 1.2);

  optimizer.setPreset("vocal");
  assert.deepEqual(optimizer.getSnapshot(), {
    preset: "vocal",
    bass: 0.25,
    treble: 0.4,
    vocal: true,
    loudness: "normal",
    eq: { lowMid: -1, mid: 2, highMid: 1 },
    width: 0.9,
    bassShape: {
      shelfMaxDb: 12,
      subMax: 1.6,
      subCutoff: 80,
      harmonicMax: 0.8,
      saturationDrive: 4,
    },
    normalizer: { enabled: true, targetLufs: -14, maxBoostDb: 6, maxCutDb: 12 },
    normalizerState: { measuredLufs: null, gainDb: 0 },
  });
  assert.equal(optimizer.vocalFilter.gain.value, 4);

  optimizer.setBass(0.5);
  assert.equal(optimizer.getSnapshot().preset, "custom");
  assert.equal(optimizer.getSnapshot().bass, 0.5);
  assertNear(optimizer.bassFilter.gain.value, 6);
  assertNear(optimizer.kickFilter.gain.value, 1.5);
  optimizer.setBass(4);
  assert.equal(optimizer.getSnapshot().bass, 1);
  optimizer.setBass(-2);
  assert.equal(optimizer.getSnapshot().bass, 0);

  optimizer.setTreble(1);
  assert.equal(optimizer.getSnapshot().treble, 1);
  assertNear(optimizer.trebleFilter.gain.value, 8);

  optimizer.setVocal(false);
  optimizer.setLoudness(false);
  assert.equal(optimizer.getSnapshot().loudness, "off");
  assert.equal(optimizer.vocalFilter.gain.value, 0);
  for (const comp of [
    optimizer.compLow,
    optimizer.compMid,
    optimizer.compHigh,
  ]) {
    assert.equal(comp.threshold.value, 0);
    assert.equal(comp.knee.value, 0);
    assert.equal(comp.ratio.value, 1);
  }
  assert.equal(optimizer.makeup.gain.value, 1);

  optimizer.setLoudness(true);
  assert.equal(optimizer.getSnapshot().loudness, "normal");
  assert.equal(optimizer.compLow.threshold.value, -18);

  optimizer.setLoudnessLevel("quiet");
  assert.equal(optimizer.getSnapshot().loudness, "quiet");
  assert.equal(optimizer.compMid.threshold.value, -23);
  assert.equal(optimizer.compMid.ratio.value, 2);
  assert.equal(optimizer.makeup.gain.value, 1.1);

  optimizer.setLoudnessLevel("loud");
  assert.equal(optimizer.getSnapshot().loudness, "loud");
  assert.equal(optimizer.compHigh.threshold.value, -12);
  assert.equal(optimizer.compHigh.ratio.value, 4);
  assert.equal(optimizer.makeup.gain.value, 1.35);

  optimizer.setPreset("flat");
  assert.deepEqual(optimizer.getSnapshot(), {
    preset: "flat",
    bass: 0,
    treble: 0,
    vocal: false,
    loudness: "off",
    eq: { lowMid: 0, mid: 0, highMid: 0 },
    width: 1,
    bassShape: {
      shelfMaxDb: 12,
      subMax: 1.6,
      subCutoff: 80,
      harmonicMax: 0.8,
      saturationDrive: 4,
    },
    normalizer: { enabled: false, targetLufs: -14, maxBoostDb: 6, maxCutDb: 12 },
    normalizerState: { measuredLufs: null, gainDb: 0 },
  });
  assert.equal(optimizer.bassFilter.gain.value, 0);
  assert.equal(optimizer.bassEnhancement.subGain.gain.value, 0);
  assert.equal(optimizer.bassEnhancement.harmonicGain.gain.value, 0);

  optimizer.dispose();
});

test("tunes parametric EQ bands and stereo width around the preset", () => {
  const context = new FakeAudioContext();
  const optimizer = new OptimizerEngine(context, "flat");

  optimizer.setEqBand("mid", 3.5);
  assert.equal(optimizer.getSnapshot().preset, "custom");
  assert.equal(optimizer.getSnapshot().eq.mid, 3.5);
  assert.equal(optimizer.eqMid.gain.value, 3.5);
  optimizer.setEqBand("lowMid", 12);
  assert.equal(optimizer.getSnapshot().eq.lowMid, 6);
  optimizer.setEqBand("highMid", -9);
  assert.equal(optimizer.getSnapshot().eq.highMid, -6);

  assert.equal(optimizer.widthMid.gain.value, 0.5);
  assert.equal(optimizer.widthSideNeg.gain.value, -1);
  assert.equal(optimizer.widthRightNeg.gain.value, -1);
  const splitterRoutes = optimizer.widthSplitter.routes;
  assert.ok(
    splitterRoutes.some(
      (route) => route.node === optimizer.widthMid && route.output === 0,
    ),
  );
  assert.ok(
    splitterRoutes.some(
      (route) => route.node === optimizer.widthMid && route.output === 1,
    ),
  );
  assert.ok(
    splitterRoutes.some(
      (route) => route.node === optimizer.widthSideNeg && route.output === 1,
    ),
  );
  const mergerRoutes = optimizer.widthMid.routes.filter(
    (route) => route.node === optimizer.widthMerger,
  );
  assert.deepEqual(
    mergerRoutes.map((route) => route.input).sort(),
    [0, 1],
  );

  optimizer.setWidth(0);
  assert.equal(optimizer.getSnapshot().width, 0);
  assert.equal(optimizer.widthSide.gain.value, 0);
  optimizer.setWidth(1.5);
  assert.equal(optimizer.widthSide.gain.value, 0.75);
  optimizer.setWidth(9);
  assert.equal(optimizer.getSnapshot().width, 1.5);

  optimizer.setPreset("bright");
  assert.deepEqual(optimizer.getSnapshot().eq, {
    lowMid: -0.5,
    mid: 0.5,
    highMid: 2,
  });
  assert.equal(optimizer.getSnapshot().width, 1.15);

  optimizer.dispose();
});

test("shapes bass character within safe limits", () => {
  const context = new FakeAudioContext();
  const optimizer = new OptimizerEngine(context, "flat");

  optimizer.setBassShape({ shelfMaxDb: 99, subMax: -4, subCutoff: 9_999 });
  const shape = optimizer.getSnapshot().bassShape;
  assert.equal(shape.shelfMaxDb, 12);
  assert.equal(shape.subMax, 0);
  assert.equal(shape.subCutoff, 150);
  assert.equal(optimizer.getSnapshot().preset, "custom");

  optimizer.setBassShape({ saturationDrive: 99 });
  assert.equal(optimizer.getSnapshot().bassShape.saturationDrive, 8);

  optimizer.setNormalizerSettings({ enabled: false, targetLufs: -100 });
  const normalizer = optimizer.getSnapshot().normalizer;
  assert.equal(normalizer.enabled, false);
  assert.equal(normalizer.targetLufs, -30);

  optimizer.dispose();
});

test("routes music streaming through the optimizer graph", async () => {
  const originalAudio = globalThis.Audio;
  globalThis.Audio = FakeAudioElement;
  try {
    const context = new FakeAudioContext();
    const engine = new MusicEngine(context, new FakeNode());
    assert.equal(engine.sourceOutput.gain.value, 1);
    assert.equal(engine.getSnapshot().optimizer.preset, "club");
    await engine.loadUrl("/api/stream/abcdefghijk", "Streaming track", {
      id: "abcdefghijk",
      channelTitle: "Artist",
      thumbnail: "",
      duration: 210,
    });
    engine.play();
    await Promise.resolve();

    const element = context.mediaElementSources[0]?.mediaElement;
    assert.ok(element);
    assert.equal(element.crossOrigin, "anonymous");
    assert.equal(element.preload, "auto");
    assert.equal(element.src, "/api/stream/abcdefghijk");
    assert.equal(engine.getSnapshot().duration, 210);
    assert.equal(context.resumeCalls, 1);
    element.duration = 180;
    assert.equal(engine.getSnapshot().duration, 180);
    assert.equal(engine.getSnapshot().isPlaying, true);
    assert.ok(context.mediaElementSources[0].connections.includes(engine.sourceOutput));
    assert.ok(context.mediaElementSources[0].connections.includes(engine.optimizer.loudnessTap));
    assert.ok(engine.sourceOutput.connections.includes(engine.optimizer.input));
    assert.ok(engine.optimizer.output.connections.includes(engine.analyser));
    assert.ok(engine.analyser.connections.length > 0);

    engine.setOptimizerPreset("bright");
    assert.equal(engine.getSnapshot().optimizer.preset, "bright");
    engine.dispose();
  } finally {
    if (originalAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = originalAudio;
  }
});

test("fades music volume out near the track end when smooth transitions are on", async () => {
  const originalAudio = globalThis.Audio;
  globalThis.Audio = FakeAudioElement;
  try {
    const context = new FakeAudioContext();
    const engine = new MusicEngine(context, new FakeNode());
    await engine.loadUrl("/api/stream/abcdefghijk", "Streaming track", {
      id: "abcdefghijk",
      channelTitle: "Artist",
      thumbnail: "",
      duration: 200,
    });
    engine.setVolume(1);
    engine.play();
    await Promise.resolve();

    const element = context.mediaElementSources[0]?.mediaElement;
    element.duration = 200;
    element.currentTime = 100;
    element.emit("timeupdate");
    assert.equal(engine.sourceOutput.gain.value, 1);

    element.currentTime = 199;
    element.emit("timeupdate");
    assert.ok(Math.abs(engine.sourceOutput.gain.value - 1 / 3) < 1e-9);

    engine.setSmoothTransitions(false);
    element.emit("timeupdate");
    assert.equal(engine.sourceOutput.gain.value, 1);

    engine.dispose();
  } finally {
    if (originalAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = originalAudio;
  }
});

test("loads device audio locally and revokes its object URL when replaced", async () => {
  const originalAudio = globalThis.Audio;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const revokedUrls = [];
  let objectUrlNumber = 0;
  globalThis.Audio = FakeAudioElement;
  URL.createObjectURL = () => `blob:local-audio-${++objectUrlNumber}`;
  URL.revokeObjectURL = (url) => revokedUrls.push(url);
  try {
    const context = new FakeAudioContext();
    const engine = new MusicEngine(context, new FakeNode());
    await engine.loadFile({ name: "phone-track.mp3" });

    assert.equal(
      context.mediaElementSources[0].mediaElement.src,
      "blob:local-audio-1",
    );
    assert.equal(engine.getSnapshot().title, "phone-track");
    assert.equal(engine.getSnapshot().channelTitle, "Your device");
    assert.equal(engine.getSnapshot().trackId, null);
    assert.deepEqual(revokedUrls, []);

    await engine.loadUrl("/api/stream/abcdefghijk", "Streaming track", {
      id: "abcdefghijk",
      channelTitle: "Artist",
      thumbnail: "",
    });
    assert.deepEqual(revokedUrls, ["blob:local-audio-1"]);
    await engine.loadFile({ name: "another-track.wav" });
    engine.dispose();
    assert.deepEqual(revokedUrls, ["blob:local-audio-1", "blob:local-audio-2"]);
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    if (originalAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = originalAudio;
  }
});
