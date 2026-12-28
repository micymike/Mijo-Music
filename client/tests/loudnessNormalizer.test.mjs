import assert from "node:assert/strict";
import test, { mock } from "node:test";
import {
  createLoudnessNormalizer,
  DEFAULT_LOUDNESS_NORMALIZER,
} from "../src/lib/audio/loudnessNormalizer.ts";

class FakeParam {
  value = 0;
  setTargetAtTime(value) {
    this.value = value;
  }
}

class FakeNode {
  connections = [];
  connect(node) {
    this.connections.push(node);
  }
  disconnect() {
    this.connections = [];
  }
}

class FakeAnalyser extends FakeNode {
  fftSize = 2048;
  constructor(context) {
    super();
    this.context = context;
  }
  getFloatTimeDomainData(target) {
    target.fill(this.context.timeDomainValue);
  }
}

class FakeAudioContext {
  currentTime = 0;
  timeDomainValue = 0;
  createGain() {
    return Object.assign(new FakeNode(), { gain: new FakeParam() });
  }
  createChannelSplitter() {
    return new FakeNode();
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(), {
      type: "",
      frequency: new FakeParam(),
      gain: new FakeParam(),
      Q: new FakeParam(),
    });
  }
  createAnalyser() {
    return new FakeAnalyser(this);
  }
}

function assertNear(actual, expected, tolerance = 1e-6) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be near ${expected}`,
  );
}

test("converges toward the target without jumping there at once", () => {
  mock.timers.enable({ apis: ["setInterval"], now: 0 });
  try {
    const context = new FakeAudioContext();
    context.timeDomainValue = 0.5;
    const normalizer = createLoudnessNormalizer(context);

    mock.timers.tick(400);
    let state = normalizer.getState();
    assertNear(state.gainDb, -0.5);
    assertNear(normalizer.gain.gain.value, 10 ** (-0.5 / 20));

    mock.timers.tick(400 * 4);
    state = normalizer.getState();
    assertNear(state.gainDb, -2.5);

    mock.timers.tick(400 * 40);
    state = normalizer.getState();
    assert.ok(state.gainDb <= -9 && state.gainDb >= -10.35);
    assertNear(state.measuredLufs, -0.691 + 10 * Math.log10(0.5), 0.01);

    normalizer.dispose();
  } finally {
    mock.timers.reset();
  }
});

test("respects the cut ceiling on very loud signals", () => {
  mock.timers.enable({ apis: ["setInterval"], now: 0 });
  try {
    const context = new FakeAudioContext();
    context.timeDomainValue = 1;
    const normalizer = createLoudnessNormalizer(context);

    mock.timers.tick(400 * 60);
    const state = normalizer.getState();
    assert.ok(state.gainDb >= -12.05 && state.gainDb <= -11.9);

    normalizer.dispose();
  } finally {
    mock.timers.reset();
  }
});

test("holds gain through silence and while disabled", () => {
  mock.timers.enable({ apis: ["setInterval"], now: 0 });
  try {
    const context = new FakeAudioContext();
    const normalizer = createLoudnessNormalizer(context);

    mock.timers.tick(400 * 10);
    assert.deepEqual(normalizer.getState(), {
      measuredLufs: null,
      gainDb: 0,
    });

    normalizer.setSettings({ ...DEFAULT_LOUDNESS_NORMALIZER, enabled: false });
    context.timeDomainValue = 0.5;
    mock.timers.tick(400 * 10);
    assert.deepEqual(normalizer.getState(), {
      measuredLufs: null,
      gainDb: 0,
    });

    normalizer.dispose();
  } finally {
    mock.timers.reset();
  }
});

test("resets measurement and stops ticking on dispose", () => {
  mock.timers.enable({ apis: ["setInterval"], now: 0 });
  try {
    const context = new FakeAudioContext();
    context.timeDomainValue = 0.5;
    const normalizer = createLoudnessNormalizer(context);

    mock.timers.tick(400);
    assert.notEqual(normalizer.getState().measuredLufs, null);

    normalizer.reset();
    assert.deepEqual(normalizer.getState(), {
      measuredLufs: null,
      gainDb: -0.5,
    });

    normalizer.dispose();
    mock.timers.tick(400 * 10);
    assert.deepEqual(normalizer.getState(), {
      measuredLufs: null,
      gainDb: -0.5,
    });
  } finally {
    mock.timers.reset();
  }
});
