import { describe, expect, it } from "vitest";
import { authRateLimiters, createRateLimiter, resetAuthRateLimiters } from "./rateLimit.js";

describe("rate limiter (brute-force / abuse protection)", () => {
  it("blocks after the limit and reports retry-after", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
    expect(limiter.hit("k").allowed).toBe(true);
    expect(limiter.hit("k").allowed).toBe(true);
    expect(limiter.hit("k").allowed).toBe(true);
    const blocked = limiter.hit("k");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(limiter.peek("k").allowed).toBe(false);
    expect(limiter.hit("other").allowed).toBe(true);
  });

  it("reset clears failures (successful login)", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    limiter.hit("k");
    expect(limiter.peek("k").allowed).toBe(false);
    limiter.reset("k");
    expect(limiter.peek("k").allowed).toBe(true);
  });

  it("login lockout is 5 failures and register limit exists", () => {
    resetAuthRateLimiters();
    for (let i = 0; i < 5; i++) authRateLimiters.loginFailures.hit("ip:a@b.c");
    expect(authRateLimiters.loginFailures.peek("ip:a@b.c").allowed).toBe(false);
    expect(authRateLimiters.register.hit("ip").allowed).toBe(true);
    resetAuthRateLimiters();
  });
});
