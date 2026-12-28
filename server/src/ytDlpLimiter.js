function queueFullError() {
  const error = new Error("The audio service queue is full.");
  error.code = "QUEUE_FULL";
  return error;
}

function queueTimeoutError() {
  const error = new Error("Timed out waiting for a free audio worker slot.");
  error.code = "QUEUE_TIMEOUT";
  return error;
}

function validateLimiterOptions(maxQueue, queueTimeoutMs) {
  if (!Number.isInteger(maxQueue) || maxQueue < 0) {
    throw new Error("maxQueue must be a non-negative integer.");
  }
  if (
    queueTimeoutMs !== null &&
    (!Number.isFinite(queueTimeoutMs) || queueTimeoutMs <= 0)
  ) {
    throw new Error("queueTimeoutMs must be a positive number.");
  }
}

export function createConcurrencyLimiter(
  maxConcurrent,
  { maxQueue = 50, queueTimeoutMs = 15_000 } = {},
) {
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new Error("Concurrency limit must be a positive integer.");
  }
  validateLimiterOptions(maxQueue, queueTimeoutMs);

  let active = 0;
  const queue = [];

  return function runLimited(task, { priority = 0 } = {}) {
    return new Promise((resolve, reject) => {
      const start = () => {
        active += 1;
        Promise.resolve()
          .then(task)
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            queue.shift()?.start();
          });
      };

      if (active < maxConcurrent) {
        start();
        return;
      }

      if (queue.length >= maxQueue) {
        reject(queueFullError());
        return;
      }

      const entry = { start, priority, timer: null };
      entry.start = () => {
        if (entry.timer) clearTimeout(entry.timer);
        start();
      };
      if (queueTimeoutMs !== null) {
        entry.timer = setTimeout(() => {
          const index = queue.indexOf(entry);
          if (index >= 0) {
            queue.splice(index, 1);
            reject(queueTimeoutError());
          }
        }, queueTimeoutMs);
        entry.timer.unref?.();
      }
      let index = queue.length;
      while (index > 0 && queue[index - 1].priority < priority) {
        index -= 1;
      }
      queue.splice(index, 0, entry);
    });
  };
}

export function createSemaphore(
  maxConcurrent,
  { maxQueue = 10, queueTimeoutMs = 30_000 } = {},
) {
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new Error("Concurrency limit must be a positive integer.");
  }
  validateLimiterOptions(maxQueue, queueTimeoutMs);

  let active = 0;
  const queue = [];

  const makeRelease = () => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      active -= 1;
      const next = queue.shift();
      if (next) {
        clearTimeout(next.timer);
        active += 1;
        next.resolve(makeRelease());
      }
    };
  };

  return function acquire() {
    return new Promise((resolve, reject) => {
      if (active < maxConcurrent) {
        active += 1;
        resolve(makeRelease());
        return;
      }
      if (queue.length >= maxQueue) {
        reject(queueFullError());
        return;
      }
      const entry = { resolve, timer: null };
      if (queueTimeoutMs !== null) {
        entry.timer = setTimeout(() => {
          const index = queue.indexOf(entry);
          if (index >= 0) {
            queue.splice(index, 1);
            reject(queueTimeoutError());
          }
        }, queueTimeoutMs);
        entry.timer.unref?.();
      }
      queue.push(entry);
    });
  };
}
