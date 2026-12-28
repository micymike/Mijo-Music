export function createRateLimiter({
  limit,
  windowMs = 60_000,
  maxClients = 10_000,
  now = () => Date.now(),
} = {}) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("rate limit must be a positive integer.");
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new Error("windowMs must be a positive number.");
  }

  const clients = new Map();

  const sweepExpired = (currentWindowStart) => {
    for (const [key, entry] of clients) {
      if (entry.windowStart !== currentWindowStart) clients.delete(key);
    }
  };

  return function rateLimit(request, response, next) {
    const timestamp = now();
    const windowStart = Math.floor(timestamp / windowMs) * windowMs;
    const windowEnd = windowStart + windowMs;
    const key =
      request.ip ||
      request.socket?.remoteAddress ||
      "unknown";

    if (clients.size >= maxClients) sweepExpired(windowStart);

    let entry = clients.get(key);
    if (!entry || entry.windowStart !== windowStart) {
      entry = { windowStart, count: 0 };
      clients.set(key, entry);
    }
    entry.count += 1;

    response.setHeader("X-RateLimit-Limit", String(limit));
    response.setHeader(
      "X-RateLimit-Remaining",
      String(Math.max(0, limit - entry.count)),
    );
    response.setHeader(
      "X-RateLimit-Reset",
      String(Math.ceil(windowEnd / 1000)),
    );

    if (entry.count > limit) {
      response.setHeader(
        "Retry-After",
        String(Math.max(1, Math.ceil((windowEnd - timestamp) / 1000))),
      );
      response.status(429).json({
        ok: false,
        error: {
          code: "RATE_LIMITED",
          message:
            "Too many requests. Please slow down and try again in a few seconds.",
          retryable: true,
        },
      });
      return;
    }

    next();
  };
}
