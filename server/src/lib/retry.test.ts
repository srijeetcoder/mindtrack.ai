import { describe, expect, it, vi } from "vitest";
import { isTransientError, retryAfterMs, withRetry } from "./retry.js";

const noSleep = async () => {};

describe("isTransientError", () => {
  it("retries 429/5xx/network/unavailable, not auth/validation", () => {
    expect(isTransientError(Object.assign(new Error("x"), { status: 429 }))).toBe(true);
    expect(isTransientError(Object.assign(new Error("x"), { status: 503 }))).toBe(true);
    expect(isTransientError(Object.assign(new Error("x"), { code: "ECONNRESET" }))).toBe(true);
    expect(isTransientError(new Error("Geniffy unavailable"))).toBe(true);
    expect(isTransientError(new Error("model overloaded, high traffic"))).toBe(true);
    expect(isTransientError(Object.assign(new Error("x"), { status: 401 }))).toBe(false);
    expect(isTransientError(Object.assign(new Error("x"), { status: 400 }))).toBe(false);
    expect(isTransientError(new Error("API key not valid"))).toBe(false);
  });
});

describe("withRetry", () => {
  it("first retry is immediate, then succeeds", async () => {
    const sleep = vi.fn(async (_ms: number) => {});
    let calls = 0;
    const out = await withRetry(async () => {
      calls += 1;
      if (calls < 3) throw Object.assign(new Error("busy"), { status: 503 });
      return "ok";
    }, { sleep, random: () => 1 });
    expect(out).toBe("ok");
    expect(calls).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(1); // only before attempt 3
    expect(sleep.mock.calls[0][0]).toBeGreaterThan(0);
  });

  it("caps attempts and rethrows", async () => {
    let calls = 0;
    await expect(withRetry(async () => {
      calls += 1;
      throw Object.assign(new Error("busy"), { status: 429 });
    }, { sleep: noSleep, maxAttempts: 4 })).rejects.toThrow("busy");
    expect(calls).toBe(4);
  });

  it("does not retry non-transient errors", async () => {
    let calls = 0;
    await expect(withRetry(async () => {
      calls += 1;
      throw Object.assign(new Error("bad"), { status: 400 });
    }, { sleep: noSleep })).rejects.toThrow("bad");
    expect(calls).toBe(1);
  });

  it("honours capped Retry-After", () => {
    expect(retryAfterMs({ headers: { "retry-after": "120" } })).toBe(30_000);
    expect(retryAfterMs(new Error('"retryDelay": "12s"'))).toBe(12_000);
    expect(retryAfterMs(new Error("nope"))).toBeNull();
  });
});
