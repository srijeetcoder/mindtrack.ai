import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response } from "express";
import {
  AUTH_EVENT_TYPES,
  listAuthEvents,
  type AuthEventType,
} from "../services/authEvents.js";
import {
  clientIp,
  createRateLimiter,
  rejectIfRateLimited,
} from "../services/rateLimit.js";

/**
 * Admin-only auth-event log for Srijeet's localhost dashboard.
 *
 * Guarded by the ADMIN_LOG_TOKEN env var (set on Render by the operator,
 * never committed or sent in chat). When the env var is unset the endpoint
 * does not exist (404). The token travels in the `x-admin-log-token` header
 * and is compared in constant time over SHA-256 digests so neither length
 * nor content leaks through timing.
 */

const router = Router();

// Dashboard auto-refreshes every 10s (6/min); 60/min leaves ample headroom
// while capping token-guessing. Failed attempts get a stricter budget.
const adminLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
const adminFailureLimiter = createRateLimiter({ limit: 10, windowMs: 15 * 60_000 });

function tokenMatches(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Returns true when the request may proceed; otherwise responds and returns false. */
export function requireAdminLogToken(req: Request, res: Response): boolean {
  res.setHeader("Cache-Control", "no-store");
  const expected = process.env.ADMIN_LOG_TOKEN?.trim();
  if (!expected) {
    // Feature disabled: pretend the route does not exist.
    res.status(404).json({ error: "Not found" });
    return false;
  }
  if (rejectIfRateLimited(res, adminLimiter.hit(clientIp(req)))) return false;
  if (rejectIfRateLimited(res, adminFailureLimiter.peek(clientIp(req)))) return false;

  const provided = req.header("x-admin-log-token") ?? "";
  if (!provided || !tokenMatches(provided, expected)) {
    adminFailureLimiter.hit(clientIp(req));
    res.status(401).json({ error: "Invalid admin token" });
    return false;
  }
  return true;
}

router.get("/auth-events", async (req, res) => {
  if (!requireAdminLogToken(req, res)) return;

  const rawLimit = Number(req.query.limit ?? 100);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(500, Math.max(1, Math.floor(rawLimit)))
    : 100;

  const rawType = typeof req.query.type === "string" ? req.query.type : undefined;
  const type = AUTH_EVENT_TYPES.includes(rawType as AuthEventType)
    ? (rawType as AuthEventType)
    : undefined;

  const q =
    typeof req.query.q === "string" && req.query.q.trim()
      ? req.query.q.trim().slice(0, 120)
      : undefined;

  const success =
    req.query.success === "true"
      ? true
      : req.query.success === "false"
        ? false
        : undefined;

  try {
    const { events, summary } = await listAuthEvents({ limit, type, q, success });
    res.json({ events, summary, serverTime: new Date().toISOString() });
  } catch (err) {
    console.error(
      "[admin] listing auth events failed:",
      err instanceof Error ? err.message : err
    );
    res.status(503).json({ error: "Auth log temporarily unavailable" });
  }
});

export default router;
