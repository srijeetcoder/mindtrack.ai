import { createHmac, randomUUID } from "node:crypto";
import type { Request } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { clientIp } from "./rateLimit.js";

/**
 * Login/register audit log ("AuthEvent").
 *
 * Like AuthState/AuthOtp, the table is auto-provisioned idempotently on
 * startup / first use so no manual production migration is needed, and every
 * access is fail-soft: a logging failure must never break authentication.
 *
 * Privacy: passwords, OTP codes and tokens are NEVER recorded. The full
 * client IP is stored (owner request) and is only readable through the
 * token-protected admin endpoint / localhost dashboard; older rows may
 * only have a hashed + masked IP. The user-agent is reduced to a coarse
 * "Browser · OS · Device" summary.
 * Timestamps are stored as ISO-8601 UTC text (millisecond precision) so
 * ordering/filtering behaves identically on SQLite and PostgreSQL; the
 * localhost dashboard renders them in Asia/Kolkata.
 */

export const AUTH_EVENT_TYPES = [
  "REGISTER",
  "LOGIN",
  "JUDGE_DEMO_LOGIN",
  "OTP_VERIFY",
  "PASSWORD_RESET",
  "PASSWORD_RESET_REQUEST",
] as const;
export type AuthEventType = (typeof AUTH_EVENT_TYPES)[number];

export interface AuthEventRecord {
  id: string;
  type: AuthEventType;
  success: boolean;
  reason: string | null;
  email: string | null;
  name: string | null;
  role: string | null;
  userId: string | null;
  ip: string | null;
  ipHash: string | null;
  ipMasked: string | null;
  userAgent: string | null;
  createdAt: string; // ISO-8601 UTC
}

export interface RecordAuthEventInput {
  type: AuthEventType;
  success: boolean;
  /** Machine-readable category only, e.g. WRONG_PASSWORD. Never secrets. */
  reason?: string | null;
  email?: string | null;
  name?: string | null;
  role?: string | null;
  userId?: string | null;
}

const RETENTION_DAYS = 180;
let insertsSincePrune = 0;

// ---------------------------------------------------------------------------
// Auto-provisioning (same pattern as ensureAuthTables)
// ---------------------------------------------------------------------------
let tablePromise: Promise<boolean> | null = null;
let tableRetryAt = 0;

export function ensureAuthEventTable(): Promise<boolean> {
  if (tablePromise) return tablePromise;
  if (Date.now() < tableRetryAt) return Promise.resolve(false);
  tablePromise = (async () => {
    const url = process.env.DATABASE_URL ?? "";
    const isPostgres = /^postgres(ql)?:\/\//i.test(url);
    const pk = isPostgres ? "" : " PRIMARY KEY";
    const statements = [
      `CREATE TABLE IF NOT EXISTS "AuthEvent" ("id" TEXT NOT NULL${pk}, "type" TEXT NOT NULL, "success" INTEGER NOT NULL, "reason" TEXT, "email" TEXT, "name" TEXT, "role" TEXT, "userId" TEXT, "ip" TEXT, "ipHash" TEXT, "ipMasked" TEXT, "userAgent" TEXT, "createdAt" TEXT NOT NULL${isPostgres ? ', CONSTRAINT "AuthEvent_pkey" PRIMARY KEY ("id")' : ""})`,
      `CREATE INDEX IF NOT EXISTS "AuthEvent_createdAt_idx" ON "AuthEvent"("createdAt")`,
      `CREATE INDEX IF NOT EXISTS "AuthEvent_type_createdAt_idx" ON "AuthEvent"("type", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "AuthEvent_email_idx" ON "AuthEvent"("email")`,
    ];
    try {
      for (const sql of statements) await prisma.$executeRawUnsafe(sql);
      // Full-IP column added after first release; add to existing tables
      // (checked first so restarts don't log duplicate-column errors).
      const cols = isPostgres
        ? await prisma.$queryRawUnsafe<{ column_name: string }[]>(
            `SELECT column_name FROM information_schema.columns WHERE table_name = 'AuthEvent' AND column_name = 'ip'`
          )
        : await prisma.$queryRawUnsafe<{ name: string }[]>(
            `PRAGMA table_info("AuthEvent")`
          );
      const hasIp = isPostgres
        ? cols.length > 0
        : (cols as { name: string }[]).some((c) => c.name === "ip");
      if (!hasIp) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "AuthEvent" ADD COLUMN "ip" TEXT`
        );
      }
      console.log("[auth] AuthEvent table ready (auto-provisioned if missing)");
      return true;
    } catch (err) {
      console.error(
        "[auth] auto-provisioning AuthEvent failed; auth-event logging fail-soft until DB reachable:",
        err instanceof Error ? err.message : err
      );
      tablePromise = null;
      tableRetryAt = Date.now() + 60_000;
      return false;
    }
  })();
  return tablePromise;
}

// ---------------------------------------------------------------------------
// Privacy helpers
// ---------------------------------------------------------------------------

function ipHashSecret(): string {
  return (
    process.env.JWT_SECRET?.trim() ||
    process.env.ADMIN_LOG_TOKEN?.trim() ||
    "mindtrack-dev-only-ip-hash"
  );
}

/** Truncated HMAC of the IP — stable for spotting repeat sources, not reversible. */
export function hashIp(ip: string): string {
  return createHmac("sha256", ipHashSecret()).update(ip).digest("hex").slice(0, 16);
}

/** Coarse masked IP for display: 203.0.x.x / 2001:db8:… */
export function maskIp(ip: string): string {
  const clean = ip.replace(/^::ffff:/i, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) {
    const [a, b] = clean.split(".");
    return `${a}.${b}.x.x`;
  }
  if (clean.includes(":")) {
    const parts = clean.split(":").filter(Boolean);
    return parts.length >= 2 ? `${parts[0]}:${parts[1]}:…` : "…";
  }
  return "unknown";
}

/** Full client IP for display, unwrapping IPv4-mapped IPv6. */
export function normalizeIp(ip: string): string {
  return ip.trim().replace(/^::ffff:/i, "").slice(0, 64);
}

/** Reduce a raw user-agent to "Chrome · Windows · Desktop" style summary. */
export function summarizeUserAgent(ua: string | undefined | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\/|Chromium\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad|iPod/.test(ua)
        ? "iOS"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "Unknown OS";
  const device = /iPad|Tablet/.test(ua)
    ? "Tablet"
    : /Mobi|Android|iPhone/.test(ua)
      ? "Mobile"
      : "Desktop";
  return `${browser} · ${os} · ${device}`;
}

function clean(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  const trimmed = value.trim().slice(0, max);
  return trimmed || null;
}

// ---------------------------------------------------------------------------
// Recording (fail-soft, bounded wait so auth never stalls on logging)
// ---------------------------------------------------------------------------

export async function recordAuthEvent(
  req: Request,
  input: RecordAuthEventInput
): Promise<void> {
  try {
    const ip = clientIp(req);
    const insert = (async () => {
      if (!(await ensureAuthEventTable())) return;
      await prisma.$executeRaw`
        INSERT INTO "AuthEvent"
          ("id", "type", "success", "reason", "email", "name", "role", "userId", "ip", "ipHash", "ipMasked", "userAgent", "createdAt")
        VALUES
          (${randomUUID()}, ${input.type}, ${input.success ? 1 : 0},
           ${clean(input.reason, 64)},
           ${clean(input.email?.toLowerCase(), 255)},
           ${clean(input.name, 120)},
           ${clean(input.role, 32)},
           ${clean(input.userId, 64)},
           ${ip && ip !== "unknown" ? normalizeIp(ip) : null},
           ${ip && ip !== "unknown" ? hashIp(ip) : null},
           ${ip && ip !== "unknown" ? maskIp(ip) : null},
           ${summarizeUserAgent(req.headers["user-agent"])},
           ${new Date().toISOString()})`;
      // Opportunistic retention prune (~every 100 events, 180 days).
      if (++insertsSincePrune >= 100) {
        insertsSincePrune = 0;
        const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000).toISOString();
        await prisma.$executeRaw`DELETE FROM "AuthEvent" WHERE "createdAt" < ${cutoff}`;
      }
    })();
    // Never let a slow DB stall login/register by more than ~1.5s; the
    // insert itself still completes in the background.
    await Promise.race([
      insert,
      new Promise((resolve) => setTimeout(resolve, 1500).unref?.()),
    ]);
  } catch (err) {
    console.error(
      "[auth] recording auth event failed (ignored):",
      err instanceof Error ? err.message : err
    );
  }
}

// ---------------------------------------------------------------------------
// Reading (admin endpoint only)
// ---------------------------------------------------------------------------

interface AuthEventRow {
  id: string;
  type: string;
  success: number | boolean;
  reason: string | null;
  email: string | null;
  name: string | null;
  role: string | null;
  userId: string | null;
  ip: string | null;
  ipHash: string | null;
  ipMasked: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface ListAuthEventsOptions {
  limit: number;
  type?: AuthEventType;
  /** Substring search over email + name. */
  q?: string;
  success?: boolean;
}

export interface AuthEventSummary {
  /** Counts since midnight Asia/Kolkata today. */
  todayTotal: number;
  todayLogins: number;
  todayRegisters: number;
  todayFailures: number;
}

function istMidnightUtcIso(now = new Date()): string {
  // Asia/Kolkata is UTC+05:30 with no DST.
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3_600_000).toISOString();
}

export async function listAuthEvents(options: ListAuthEventsOptions): Promise<{
  events: AuthEventRecord[];
  summary: AuthEventSummary;
}> {
  await ensureAuthEventTable();
  const conditions: Prisma.Sql[] = [];
  if (options.type) conditions.push(Prisma.sql`"type" = ${options.type}`);
  if (options.success !== undefined) {
    conditions.push(Prisma.sql`"success" = ${options.success ? 1 : 0}`);
  }
  if (options.q) {
    const pattern = `%${options.q.replace(/[\\%_]/g, "\\$&").toLowerCase()}%`;
    conditions.push(
      Prisma.sql`(LOWER(COALESCE("email", '')) LIKE ${pattern} ESCAPE '\\' OR LOWER(COALESCE("name", '')) LIKE ${pattern} ESCAPE '\\' OR LOWER(COALESCE("ip", '')) LIKE ${pattern} ESCAPE '\\')`
    );
  }
  const where =
    conditions.length > 0
      ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
      : Prisma.empty;

  const rows = await prisma.$queryRaw<AuthEventRow[]>`
    SELECT "id", "type", "success", "reason", "email", "name", "role",
           "userId", "ip", "ipHash", "ipMasked", "userAgent", "createdAt"
    FROM "AuthEvent" ${where}
    ORDER BY "createdAt" DESC
    LIMIT ${options.limit}`;

  const since = istMidnightUtcIso();
  const counts = await prisma.$queryRaw<
    { type: string; success: number | boolean; count: number | bigint }[]
  >`
    SELECT "type", "success", COUNT(*) AS "count"
    FROM "AuthEvent"
    WHERE "createdAt" >= ${since}
    GROUP BY "type", "success"`;

  const summary: AuthEventSummary = {
    todayTotal: 0,
    todayLogins: 0,
    todayRegisters: 0,
    todayFailures: 0,
  };
  for (const row of counts) {
    const n = Number(row.count);
    const ok = row.success === 1 || row.success === true;
    summary.todayTotal += n;
    if (!ok) summary.todayFailures += n;
    if (ok && (row.type === "LOGIN" || row.type === "JUDGE_DEMO_LOGIN")) {
      summary.todayLogins += n;
    }
    if (ok && row.type === "REGISTER") summary.todayRegisters += n;
  }

  return {
    events: rows.map((row) => ({
      ...row,
      type: row.type as AuthEventType,
      success: row.success === 1 || row.success === true,
    })),
    summary,
  };
}

/** Delete auth-event rows by id (admin dashboard). Returns rows removed. */
export async function deleteAuthEvents(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  await ensureAuthEventTable();
  const result = await prisma.$executeRaw`
    DELETE FROM "AuthEvent" WHERE "id" IN (${Prisma.join(ids)})`;
  return typeof result === "number" ? result : Number(result);
}
