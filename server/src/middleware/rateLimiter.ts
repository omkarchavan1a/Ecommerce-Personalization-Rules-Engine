/**
 * Rate Limiter — Sliding window counter for API endpoints.
 *
 * Configured via environment variables:
 *   RATE_LIMIT_WINDOW_MS   — Time window in milliseconds (default: 60000 = 1 minute)
 *   RATE_LIMIT_MAX_REQUESTS — Max requests allowed per window (default: 100)
 *
 * In production, swap this for a Redis-backed implementation
 * (e.g., using `ioredis` with `INCR` + `EXPIRE`).
 */

import type { Request, Response, NextFunction } from 'express';

// ── Configuration ───────────────────────────────────────────────────────────

interface RateLimiterConfig {
  /** Time window in milliseconds */
  windowMs: number;
  /** Maximum number of requests allowed per window */
  maxRequests: number;
}

const DEFAULT_WINDOW_MS = 60 * 1000; // 1 minute
const DEFAULT_MAX_REQUESTS = 100;     // 100 requests per minute

/**
 * Load rate limiter configuration from environment variables.
 * Falls back to sensible defaults.
 */
export function loadRateLimiterConfig(): RateLimiterConfig {
  const windowMs = Number(process.env['RATE_LIMIT_WINDOW_MS']) || DEFAULT_WINDOW_MS;
  const maxRequests = Number(process.env['RATE_LIMIT_MAX_REQUESTS']) || DEFAULT_MAX_REQUESTS;

  return { windowMs, maxRequests };
}

// ── In-memory Store ─────────────────────────────────────────────────────────

interface WindowEntry {
  /** Array of timestamps for requests in the current window */
  timestamps: number[];
}

/** Keyed by IP address or custom identifier */
const buckets = new Map<string, WindowEntry>();

// ── Cleanup ─────────────────────────────────────────────────────────────────

let cleanupTimer: ReturnType<typeof setInterval> | null = null;

function startCleanup(windowMs: number): void {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets) {
      // Remove expired timestamps
      entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);
      if (entry.timestamps.length === 0) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs * 2, 5000));
  if (cleanupTimer && typeof cleanupTimer === 'object' && 'unref' in cleanupTimer) {
    cleanupTimer.unref();
  }
}

// ── Middleware Factory ───────────────────────────────────────────────────────

/**
 * Create an Express rate-limiting middleware.
 *
 * Configuration is read from environment variables by default.
 * Pass explicit overrides to temporarily override env-derived values.
 *
 * @param overrides - Optional overrides for window size and max requests.
 */
export function createRateLimiter(overrides?: Partial<RateLimiterConfig>) {
  const baseConfig = loadRateLimiterConfig();
  const opts: RateLimiterConfig = { ...baseConfig, ...overrides };
  startCleanup(opts.windowMs);

  return (req: Request, res: Response, next: NextFunction): void => {
    // Use IP or X-Forwarded-For as the bucket key
    const key = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim()
      || req.socket.remoteAddress
      || 'unknown';

    const now = Date.now();
    let entry = buckets.get(key);

    if (!entry) {
      entry = { timestamps: [] };
      buckets.set(key, entry);
    }

    // Remove timestamps outside the window
    entry.timestamps = entry.timestamps.filter((t) => now - t < opts.windowMs);

    if (entry.timestamps.length >= opts.maxRequests) {
      const retryAfter = Math.ceil(
        (entry.timestamps[0] + opts.windowMs - now) / 1000,
      );

      res.setHeader('Retry-After', String(retryAfter));
      res.setHeader('X-RateLimit-Limit', String(opts.maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('X-RateLimit-Reset', String(Math.ceil((entry.timestamps[0] + opts.windowMs) / 1000)));

      res.status(429).json({
        error: 'Too many requests',
        message: `Rate limit exceeded. Try again in ${retryAfter} seconds.`,
        retryAfterSeconds: retryAfter,
      });
      return;
    }

    entry.timestamps.push(now);

    // Set rate limit headers
    const remaining = opts.maxRequests - entry.timestamps.length;
    res.setHeader('X-RateLimit-Limit', String(opts.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    next();
  };
}

/**
 * Reset all rate limiter buckets (for testing).
 */
export function resetRateLimiter(): void {
  buckets.clear();
}

/**
 * Stop the cleanup timer (for testing).
 */
export function stopRateLimiterCleanup(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
