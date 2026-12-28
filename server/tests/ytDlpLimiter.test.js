import assert from "node:assert/strict";
import test from "node:test";
import {
  createConcurrencyLimiter,
  createSemaphore,
} from "../src/ytDlpLimiter.js";

test("limits concurrent tasks and runs queued tasks after slots open", async () => {
  const runLimited = createConcurrencyLimiter(2);
  let active = 0;
  let maximumActive = 0;

  const results = await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      runLimited(async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active -= 1;
        return index;
      }),
    ),
  );

  assert.equal(maximumActive, 2);
  assert.deepEqual(results, [0, 1, 2, 3, 4]);
});

test("runs higher-priority queued tasks first", async () => {
  const runLimited = createConcurrencyLimiter(1);
  const order = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });

  const active = runLimited(async () => {
    await gate;
    order.push("active");
  });
  const background = runLimited(async () => {
    order.push("background");
  });
  const stream = runLimited(async () => {
    order.push("stream");
  }, { priority: 10 });

  release();
  await Promise.all([active, background, stream]);

  assert.deepEqual(order, ["active", "stream", "background"]);
});

test("rejects invalid concurrency limits", () => {
  assert.throws(() => createConcurrencyLimiter(0), /positive integer/);
  assert.throws(() => createConcurrencyLimiter(1.5), /positive integer/);
});

test("rejects tasks immediately when the queue is full", async () => {
  const runLimited = createConcurrencyLimiter(1, {
    maxQueue: 1,
    queueTimeoutMs: null,
  });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const active = runLimited(async () => {
    await gate;
  });
  const queued = runLimited(async () => "queued");

  await assert.rejects(
    runLimited(async () => "overflow"),
    (error) => error.code === "QUEUE_FULL",
  );

  release();
  assert.equal(await queued, "queued");
  await active;
});

test("times out tasks that wait too long in the queue", async () => {
  const runLimited = createConcurrencyLimiter(1, {
    maxQueue: 5,
    queueTimeoutMs: 20,
  });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const active = runLimited(async () => {
    await gate;
  });

  await assert.rejects(
    runLimited(async () => "too late"),
    (error) => error.code === "QUEUE_TIMEOUT",
  );

  release();
  await active;
});

test("semaphore hands slots to waiters and ignores double release", async () => {
  const acquire = createSemaphore(1, { maxQueue: 2, queueTimeoutMs: null });
  const releaseFirst = await acquire();
  let secondAcquired = false;
  const second = acquire().then((release) => {
    secondAcquired = true;
    return release;
  });

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(secondAcquired, false);

  releaseFirst();
  releaseFirst();
  const releaseSecond = await second;
  assert.equal(secondAcquired, true);

  let thirdAcquired = false;
  const third = acquire().then((release) => {
    thirdAcquired = true;
    return release;
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(thirdAcquired, false);

  releaseSecond();
  (await third)();
});

test("semaphore rejects when its queue is full", async () => {
  const acquire = createSemaphore(1, { maxQueue: 0 });
  const release = await acquire();
  await assert.rejects(acquire(), (error) => error.code === "QUEUE_FULL");
  release();
});
