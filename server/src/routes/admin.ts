import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response } from "express";
import {
  AUTH_EVENT_TYPES,
  deleteAuthEvents,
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

// The dashboard may be hosted behind a proxy (Vercel) whose egress IP is
// shared with other tenants, and it auto-refreshes every 5s — so per-IP
// limits applied before the token check punished the legitimate operator
// for other people's traffic and for earlier failed attempts. Instead:
// check the token first. Valid-token traffic gets a generous budget keyed
// by token fingerprint (not IP); failed attempts are limited separately
// per IP + provided-token fingerprint and can never block a valid token.
const adminValidLimiter = createRateLimiter({ limit: 300, windowMs: 60_000 });
const adminFailureLimiter = createRateLimiter({ limit: 20, windowMs: 15 * 60_000 });

function tokenFingerprint(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 16);
}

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

  const provided = req.header("x-admin-log-token") ?? "";
  if (provided && tokenMatches(provided, expected)) {
    // Valid token: generous budget, keyed by fingerprint so shared proxy
    // IPs and other tenants' failures cannot lock the operator out.
    if (rejectIfRateLimited(res, adminValidLimiter.hit(tokenFingerprint(provided))))
      return false;
    return true;
  }

  // Failed attempt: stricter budget per IP + provided-token fingerprint.
  const failureKey = `${clientIp(req)}|${tokenFingerprint(provided)}`;
  if (rejectIfRateLimited(res, adminFailureLimiter.hit(failureKey))) return false;
  res.status(401).json({ error: "Invalid admin token" });
  return false;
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

const MAX_DELETE_IDS = 500;

function cleanIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = raw
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => v.length > 0 && v.length <= 128);
  return [...new Set(ids)].slice(0, MAX_DELETE_IDS);
}

async function handleDelete(res: Response, ids: string[]): Promise<void> {
  try {
    const deleted = await deleteAuthEvents(ids);
    if (deleted === 0) {
      res.status(404).json({ error: "Record not found", deleted: 0 });
      return;
    }
    res.json({ deleted });
  } catch (err) {
    console.error(
      "[admin] deleting auth events failed:",
      err instanceof Error ? err.message : err
    );
    res.status(503).json({ error: "Auth log temporarily unavailable" });
  }
}

// Bulk delete: DELETE /api/admin/auth-events  { "ids": ["...", "..."] }
router.delete("/auth-events", async (req, res) => {
  if (!requireAdminLogToken(req, res)) return;
  const ids = cleanIds((req.body as { ids?: unknown } | undefined)?.ids);
  if (ids.length === 0) {
    res.status(400).json({ error: "Provide ids to delete" });
    return;
  }
  await handleDelete(res, ids);
});

// Single delete: DELETE /api/admin/auth-events/:id
router.delete("/auth-events/:id", async (req, res) => {
  if (!requireAdminLogToken(req, res)) return;
  const id = req.params.id?.trim();
  if (!id || id.length > 128) {
    res.status(400).json({ error: "Invalid record id" });
    return;
  }
  await handleDelete(res, [id]);
});

export default router;
