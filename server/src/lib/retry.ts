/**
 * Bounded auto-retry for transient upstream failures (Gemini / Geniffy).
 *
 * Policy: the first retry is immediate (no countdown, no delay), then
 * exponential backoff with jitter. Hard caps keep a request from hanging
 * forever: at most MAX_ATTEMPTS tries and at most MAX_ELAPSED_MS total.
 * A Retry-After hint from the upstream is honoured but capped.
 * Only transient failures retry: HTTP 408/409/425/429/5xx, network/socket
 * errors, timeouts, and "unavailable / overloaded / high traffic" style
 * messages. Auth (401/403), validation (400) and not-found (404) fail fast.
 */
export const RETRY_MAX_ATTEMPTS = 9;
export const RETRY_MAX_ELAPSED_MS = 150_000; // 2.5 minutes
const RETRY_BASE_DELAY_MS = 500;
const RETRY_MAX_DELAY_MS = 15_000;
const RETRY_AFTER_CAP_MS = 30_000;

export interface RetryOptions {
  maxAttempts?: number;
  maxElapsedMs?: number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  /** Extra predicate: return true to retry an otherwise non-transient error. */
  retryIf?: (error: unknown) => boolean;
  label?: string;
}

const TRANSIENT_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "ECONNABORTED", "ETIMEDOUT", "EPIPE",
  "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
  "ABORT_ERR", "RESOURCE_EXHAUSTED", "UNAVAILABLE", "DEADLINE_EXCEEDED",
  "INTERNAL", "OVERLOADED", "RATE_LIMIT", "RATE_LIMITED", "TOO_MANY_REQUESTS",
]);

const TRANSIENT_MESSAGE =
  /\b(408|409|425|429|500|502|503|504)\b|rate.?limit|too many requests|resource exhausted|quota|overloaded|high traffic|high demand|server (is )?busy|service unavailable|temporarily unavailable|unavailable|timed? ?out|deadline exceeded|socket hang up|network|fetch failed|connection (reset|closed|refused|error)|econnreset|etimedout|try again/i;

function statusOf(error: unknown): number | null {
  const e = error as { status?: unknown; statusCode?: unknown; code?: unknown; response?: { status?: unknown } };
  for (const v of [e?.status, e?.statusCode, e?.response?.status]) {
    if (typeof v === "number" && v >= 100 && v < 600) return v;
  }
  if (typeof e?.code === "number" && e.code >= 100 && e.code < 600) return e.code;
  return null;
}

export function isTransientError(error: unknown): boolean {
  if (!error) return false;
  const status = statusOf(error);
  if (status !== null) {
    if (status === 408 || status === 409 || status === 425 || status === 429) return true;
    if (status >= 500) return true;
    return false; // 400/401/403/404 etc. will not fix themselves
  }
  const code = (error as { code?: unknown })?.code;
  if (typeof code === "string" && TRANSIENT_CODES.has(code.toUpperCase())) return true;
  const name = (error as { name?: unknown })?.name;
  if (name === "AbortError" || name === "TimeoutError" || name === "ContinuationInterruptedError") return true;
  const message = error instanceof Error ? error.message : String(error);
  // Never retry auth/config failures even if the message mentions retrying.
  if (/api key|unauthenticated|unauthorized|permission denied|invalid argument/i.test(message)) return false;
  return TRANSIENT_MESSAGE.test(message);
}

/** Retry-After hint in ms, capped; null when absent/unparseable. */
export function retryAfterMs(error: unknown, now: () => number = Date.now): number | null {
  const e = error as {
    headers?: Record<string, unknown> | { get?: (k: string) => string | null };
    response?: { headers?: Record<string, unknown> | { get?: (k: string) => string | null } };
    retryAfter?: unknown; retry_after?: unknown;
  };
  let raw: unknown = e?.retryAfter ?? e?.retry_after;
  for (const h of [e?.headers, e?.response?.headers]) {
    if (raw != null || !h) continue;
    raw = typeof (h as { get?: unknown }).get === "function"
      ? (h as { get: (k: string) => string | null }).get("retry-after")
      : (h as Record<string, unknown>)["retry-after"] ?? (h as Record<string, unknown>)["Retry-After"];
  }
  // Gemini often embeds "retryDelay": "12s" in the error body/message.
  if (raw == null) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    const m = message.match(/retry(?:Delay|-after| after)["':\s]+(\d+(?:\.\d+)?)\s*s/i);
    if (m) raw = Number(m[1]);
  }
  if (raw == null) return null;
  let ms: number;
  if (typeof raw === "number") ms = raw * 1000;
  else {
    const s = String(raw).trim();
    if (/^\d+(\.\d+)?$/.test(s)) ms = Number(s) * 1000;
    else {
      const t = Date.parse(s);
      if (Number.isNaN(t)) return null;
      ms = t - now();
    }
  }
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.min(ms, RETRY_AFTER_CAP_MS);
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const envNum = (k: string) => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : undefined; };
  const maxAttempts = options.maxAttempts ?? envNum("MINDTRACK_RETRY_MAX_ATTEMPTS") ?? RETRY_MAX_ATTEMPTS;
  const maxElapsedMs = options.maxElapsedMs ?? envNum("MINDTRACK_RETRY_MAX_ELAPSED_MS") ?? RETRY_MAX_ELAPSED_MS;
  const baseDelayMs = envNum("MINDTRACK_RETRY_BASE_DELAY_MS") ?? RETRY_BASE_DELAY_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const started = now();
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      const retryable = isTransientError(error) || (options.retryIf?.(error) ?? false);
      if (!retryable || attempt === maxAttempts) throw error;
      // First retry is immediate; then exponential backoff with jitter.
      let delay = attempt === 1
        ? 0
        : Math.min(RETRY_MAX_DELAY_MS, baseDelayMs * 2 ** (attempt - 2)) * (0.5 + random() * 0.5);
      const hinted = retryAfterMs(error, now);
      if (hinted !== null && attempt > 1) delay = Math.max(delay, hinted);
      if (now() - started + delay > maxElapsedMs) throw error;
      if (delay > 0) await sleep(delay);
    }
  }
  throw lastError;
}

/**
 * Soft deadline for fail-soft context fetches (e.g. Geniffy recall): resolves
 * with `fallback` if `promise` has not settled within `ms`, so a hanging
 * upstream cannot block the interactive request for the full retry budget.
 * The underlying promise keeps running (its retries may still warm caches);
 * a late rejection is swallowed here to avoid unhandled rejections.
 * ms <= 0 disables the deadline.
 */
export async function withDeadline<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
    timer.unref?.();
  });
  try {
    return await Promise.race([promise.catch(() => fallback), deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
