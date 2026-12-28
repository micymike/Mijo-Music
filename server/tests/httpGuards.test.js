import assert from "node:assert/strict";
import test from "node:test";
import { createRateLimiter } from "../src/rateLimiter.js";
import { setSecurityHeaders } from "../src/securityHeaders.js";

class FakeResponse {
  headers = new Map();
  statusCode = 200;
  body = null;
  setHeader(name, value) {
    this.headers.set(name, value);
  }
  status(code) {
    this.statusCode = code;
    return this;
  }
  json(body) {
    this.body = body;
    return this;
  }
}

test("allows requests under the limit and sets rate-limit headers", () => {
  const limiter = createRateLimiter({ limit: 2, windowMs: 60_000, now: () => 0 });
  const response = new FakeResponse();
  let nextCalls = 0;

  limiter({ ip: "1.2.3.4" }, response, () => {
    nextCalls += 1;
  });
  limiter({ ip: "1.2.3.4" }, response, () => {
    nextCalls += 1;
  });

  assert.equal(nextCalls, 2);
  assert.equal(response.headers.get("X-RateLimit-Limit"), "2");
  assert.equal(response.headers.get("X-RateLimit-Remaining"), "0");
});

test("returns a 429 RATE_LIMITED payload over the limit", () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => 0 });
  const first = new FakeResponse();
  const second = new FakeResponse();
  let nextCalls = 0;

  limiter({ ip: "1.2.3.4" }, first, () => {
    nextCalls += 1;
  });
  limiter({ ip: "1.2.3.4" }, second, () => {
    nextCalls += 1;
  });

  assert.equal(nextCalls, 1);
  assert.equal(second.statusCode, 429);
  assert.equal(second.body.ok, false);
  assert.equal(second.body.error.code, "RATE_LIMITED");
  assert.equal(second.body.error.retryable, true);
  assert.ok(Number(second.headers.get("Retry-After")) >= 1);
});

test("tracks clients independently and resets each window", () => {
  let currentTime = 0;
  const limiter = createRateLimiter({
    limit: 1,
    windowMs: 1_000,
    now: () => currentTime,
  });
  const next = () => {};
  const blocked = new FakeResponse();

  limiter({ ip: "1.1.1.1" }, new FakeResponse(), next);
  limiter({ ip: "2.2.2.2" }, new FakeResponse(), next);
  limiter({ ip: "1.1.1.1" }, blocked, next);
  assert.equal(blocked.statusCode, 429);

  currentTime = 1_000;
  const afterReset = new FakeResponse();
  let nextCalls = 0;
  limiter({ ip: "1.1.1.1" }, afterReset, () => {
    nextCalls += 1;
  });
  assert.equal(nextCalls, 1);
  assert.equal(afterReset.statusCode, 200);
});

test("rejects invalid limiter configuration", () => {
  assert.throws(() => createRateLimiter({ limit: 0 }), /positive integer/);
  assert.throws(
    () => createRateLimiter({ limit: 1, windowMs: 0 }),
    /positive number/,
  );
});

test("sets the baseline security headers", () => {
  const response = new FakeResponse();
  setSecurityHeaders(response);

  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Permissions-Policy"), /microphone=\(self\)/);
});
