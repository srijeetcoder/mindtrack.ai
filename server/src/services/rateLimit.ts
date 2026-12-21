import type { NextFunction, Request, Response } from "express";

/**
 * In-memory sliding-window rate limiting.
 *
 * Single-instance deployment (Render free tier) makes a process-local store
 * acceptable; limits reset on restart, which is fine for brute-force
 * mitigation. Every limiter prunes its own expired keys opportunistically
 * and on a shared unref'd timer so the map cannot grow unbounded.
 */

export interface RateLimitResult {
  allowed: boolean;
  /** Hits remaining in the current window after this check. */
  remaining: number;
  /** Seconds until the oldest hit leaves the window (0 when allowed). */
  retryAfterSeconds: number;
  limit: number;
}

export interface RateLimiter {
  /** Record a hit; allowed=false (and nothing recorded) when at the limit. */
  hit(key: string, now?: number): RateLimitResult;
  /** Check without recording a hit (e.g. login lockout before verifying). */
  peek(key: string, now?: number): RateLimitResult;
  /** Forget a key entirely (e.g. successful login clears failures). */
  reset(key: string): void;
  clear(): void;
  /** Drop keys whose hits have all expired. Returns keys removed. */
  cleanup(now?: number): number;
  size(): number;
}

const allLimiters = new Set<RateLimiter>();
let cleanupTimer: NodeJS.Timeout | null = null;

function ensureCleanupTimer(): void {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => {
    for (const limiter of allLimiters) limiter.cleanup();
  }, 60_000);
  // Never keep the process alive just for housekeeping.
  cleanupTimer.unref?.();
}

export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
}): RateLimiter {
  const { limit, windowMs } = options;
  const hits = new Map<string, number[]>();

  function prune(key: string, now: number): number[] {
    const cutoff = now - windowMs;
    const kept = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (kept.length === 0) hits.delete(key);
    else hits.set(key, kept);
    return kept;
  }

  function result(kept: number[], now: number, recorded: boolean): RateLimitResult {
    const count = kept.length;
    const allowed = recorded ? count <= limit : count < limit;
    return {
      allowed,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: allowed
        ? 0
        : Math.max(1, Math.ceil((kept[0] + windowMs - now) / 1000)),
      limit,
    };
  }

  const limiter: RateLimiter = {
    hit(key, now = Date.now()) {
      const kept = prune(key, now);
      if (kept.length >= limit) return result(kept, now, false);
      kept.push(now);
      hits.set(key, kept);
      return result(kept, now, true);
    },
    peek(key, now = Date.now()) {
      return result(prune(key, now), now, false);
    },
    reset(key) {
      hits.delete(key);
    },
    clear() {
      hits.clear();
    },
    cleanup(now = Date.now()) {
      let removed = 0;
      for (const key of [...hits.keys()]) {
        const before = hits.has(key);
        prune(key, now);
        if (before && !hits.has(key)) removed += 1;
      }
      return removed;
    },
    size() {
      return hits.size;
    },
  };

  allLimiters.add(limiter);
  ensureCleanupTimer();
  return limiter;
}

/** Named limiters shared by the auth routes (exported for tests). */
export const authRateLimiters = {
  /** Failed logins: 5 per 15 minutes per IP+email, then lockout. */
  loginFailures: createRateLimiter({ limit: 5, windowMs: 15 * 60_000 }),
  /** Registrations: 10 per hour per IP. */
  register: createRateLimiter({ limit: 10, windowMs: 60 * 60_000 }),
  /** OTP verification attempts (verify-email + reset-password): 10 / 15 min. */
  otpVerify: createRateLimiter({ limit: 10, windowMs: 15 * 60_000 }),
  /** Forgot-password requests: 5 per hour per email+IP. */
  forgotPassword: createRateLimiter({ limit: 5, windowMs: 60 * 60_000 }),
  /** Resend-OTP requests: 5 per hour per email+IP. */
  resendOtp: createRateLimiter({ limit: 5, windowMs: 60 * 60_000 }),
  /** One-click Judge Demo logins: 30 per hour per IP (shared venue Wi-Fi). */
  judgeDemo: createRateLimiter({ limit: 30, windowMs: 60 * 60_000 }),
};

export function resetAuthRateLimiters(): void {
  for (const limiter of Object.values(authRateLimiters)) limiter.clear();
}

export function clientIp(req: Request): string {
  return req.ip ?? req.socket?.remoteAddress ?? "unknown";
}

/** Send a 429 with Retry-After. Returns true when the request was blocked. */
export function rejectIfRateLimited(res: Response, result: RateLimitResult): boolean {
  if (result.allowed) return false;
  res.setHeader("Retry-After", String(result.retryAfterSeconds));
  res.status(429).json({
    error: "Too many attempts. Please wait and try again.",
    code: "RATE_LIMITED",
    retryAfterSeconds: result.retryAfterSeconds,
  });
  return true;
}

/** Express middleware factory: records a hit per request under keyFn(req). */
export function rateLimitMiddleware(
  limiter: RateLimiter,
  keyFn: (req: Request) => string = clientIp
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (rejectIfRateLimited(res, limiter.hit(keyFn(req)))) return;
    next();
  };
}
