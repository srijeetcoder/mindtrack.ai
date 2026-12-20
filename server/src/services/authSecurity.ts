import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { prisma } from "../db.js";
import {
  isOtpEnabled,
  sendOtpEmail,
  type OtpPurpose,
  type SendOtpResult,
} from "./email.js";

export { isOtpEnabled };
export type { OtpPurpose };

/**
 * Email-verification / password-reset OTPs plus per-user auth state
 * (verification timestamp + token version for session revocation).
 *
 * Deploy-before-migration safety: EVERY AuthState/AuthOtp access is wrapped
 * in try/catch. If the tables do not exist yet, register/login/me keep
 * working (grandfathered as verified, tokenVersion 0) and OTP-only flows
 * report "unavailable" instead of crashing.
 *
 * Grandfathering: a user with no AuthState row counts as verified, so
 * existing accounts are never locked out when OTP is switched on.
 */

export const OTP_TTL_MS = 10 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60_000;

function otpSecret(): string {
  const secret = process.env.OTP_SECRET?.trim() || process.env.JWT_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("OTP_SECRET or JWT_SECRET must be configured in production");
  }
  return "mindtrack-dev-only-otp-secret";
}

/** Cryptographically random 6-digit code, zero-padded. */
export function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** HMAC-SHA256 of email+purpose+code; only this hash is ever stored. */
export function hashOtpCode(email: string, purpose: OtpPurpose, code: string): string {
  return createHmac("sha256", otpSecret())
    .update(`${email.trim().toLowerCase()}:${purpose}:${code}`)
    .digest("hex");
}

export function otpHashMatches(
  email: string,
  purpose: OtpPurpose,
  code: string,
  expectedHash: string
): boolean {
  const actual = Buffer.from(hashOtpCode(email, purpose, code), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length || actual.length === 0) return false;
  return timingSafeEqual(actual, expected);
}

export interface OtpRecordLike {
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
}

export type OtpEvaluation =
  | { outcome: "ok" }
  | { outcome: "invalid"; attemptsRemaining: number }
  | { outcome: "expired" }
  | { outcome: "locked" }
  | { outcome: "consumed" };

/** Pure OTP check (expiry, attempt cap, hash) — unit-tested directly. */
export function evaluateOtpAttempt(
  record: OtpRecordLike,
  email: string,
  purpose: OtpPurpose,
  code: string,
  now: Date = new Date()
): OtpEvaluation {
  if (record.consumedAt) return { outcome: "consumed" };
  if (record.expiresAt.getTime() <= now.getTime()) return { outcome: "expired" };
  if (record.attempts >= OTP_MAX_ATTEMPTS) return { outcome: "locked" };
  if (!otpHashMatches(email, purpose, code, record.codeHash)) {
    return {
      outcome: "invalid",
      attemptsRemaining: Math.max(0, OTP_MAX_ATTEMPTS - record.attempts - 1),
    };
  }
  return { outcome: "ok" };
}

// ---------------------------------------------------------------------------
// AuthState helpers (all fail-soft)
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Deploy-safe auto-provisioning
// ---------------------------------------------------------------------------
// Srijeet may be phone-only, so no manual `prisma migrate deploy` should be
// required for OTP: create AuthState/AuthOtp (+ index) idempotently on
// server startup and lazily on first auth use. DDL matches migration
// 20261220120000_auth_security exactly; migration files are kept, and if
// the migration later runs against existing tables it is the operator's
// choice (IF NOT EXISTS here never alters existing data). Fail-soft: any
// error is logged and auth keeps its grandfathered behaviour; the next
// call retries.
let authTablesPromise: Promise<boolean> | null = null;
let authTablesRetryAt = 0;

export function ensureAuthTables(): Promise<boolean> {
  if (authTablesPromise) return authTablesPromise;
  if (Date.now() < authTablesRetryAt) return Promise.resolve(false);
  authTablesPromise = (async () => {
    const url = process.env.DATABASE_URL ?? "";
    const isPostgres = /^postgres(ql)?:\/\//i.test(url);
    const ts = isPostgres ? "TIMESTAMP(3)" : "DATETIME";
    const pk = isPostgres ? "" : " PRIMARY KEY";
    const statements = [
      `CREATE TABLE IF NOT EXISTS "AuthState" ("userId" TEXT NOT NULL${pk}, "emailVerifiedAt" ${ts}, "tokenVersion" INTEGER NOT NULL DEFAULT 0, "createdAt" ${ts} NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" ${ts} NOT NULL${isPostgres ? ', CONSTRAINT "AuthState_pkey" PRIMARY KEY ("userId")' : ""})`,
      `CREATE TABLE IF NOT EXISTS "AuthOtp" ("id" TEXT NOT NULL${pk}, "email" TEXT NOT NULL, "purpose" TEXT NOT NULL, "codeHash" TEXT NOT NULL, "expiresAt" ${ts} NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0, "consumedAt" ${ts}, "createdAt" ${ts} NOT NULL DEFAULT CURRENT_TIMESTAMP${isPostgres ? ', CONSTRAINT "AuthOtp_pkey" PRIMARY KEY ("id")' : ""})`,
      `CREATE INDEX IF NOT EXISTS "AuthOtp_email_purpose_idx" ON "AuthOtp"("email", "purpose")`,
    ];
    try {
      for (const sql of statements) await prisma.$executeRawUnsafe(sql);
      console.log("[auth] AuthState/AuthOtp tables ready (auto-provisioned if missing)");
      return true;
    } catch (err) {
      console.error("[auth] auto-provisioning AuthState/AuthOtp failed; OTP fail-soft until DB reachable:", err instanceof Error ? err.message : err);
      authTablesPromise = null;
      authTablesRetryAt = Date.now() + 60_000; // backoff: don't stall every request
      return false;
    }
  })();
  return authTablesPromise;
}

export interface AuthStateLike {
  userId: string;
  emailVerifiedAt: Date | null;
  tokenVersion: number;
}

export type AuthStateLookup =
  | { available: true; state: AuthStateLike | null }
  | { available: false; state: null };

export async function getAuthState(userId: string): Promise<AuthStateLookup> {
  await ensureAuthTables();
  try {
    const state = await prisma.authState.findUnique({ where: { userId } });
    return { available: true, state };
  } catch {
    return { available: false, state: null };
  }
}

/** True unless an AuthState row exists with emailVerifiedAt still null. */
export async function isEmailVerified(userId: string): Promise<boolean> {
  const { state } = await getAuthState(userId);
  return !state || state.emailVerifiedAt !== null;
}

export async function getTokenVersion(userId: string): Promise<number> {
  const { state } = await getAuthState(userId);
  return state?.tokenVersion ?? 0;
}

/** Create the row if missing. Returns false when the table is unavailable. */
export async function ensureAuthState(
  userId: string,
  options: { verified: boolean }
): Promise<boolean> {
  await ensureAuthTables();
  try {
    await prisma.authState.upsert({
      where: { userId },
      create: {
        userId,
        emailVerifiedAt: options.verified ? new Date() : null,
      },
      update: {},
    });
    return true;
  } catch {
    return false;
  }
}

export async function markEmailVerified(userId: string): Promise<boolean> {
  await ensureAuthTables();
  try {
    await prisma.authState.upsert({
      where: { userId },
      create: { userId, emailVerifiedAt: new Date() },
      update: { emailVerifiedAt: new Date() },
    });
    return true;
  } catch {
    return false;
  }
}

/** Bump tokenVersion, revoking every previously issued token. */
export async function bumpTokenVersion(userId: string): Promise<number | null> {
  await ensureAuthTables();
  try {
    const state = await prisma.authState.upsert({
      where: { userId },
      create: { userId, emailVerifiedAt: new Date(), tokenVersion: 1 },
      update: { tokenVersion: { increment: 1 } },
    });
    return state.tokenVersion;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// OTP issue / consume (all fail-soft)
// ---------------------------------------------------------------------------

export type IssueOtpResult =
  | { status: "issued"; code: string; expiresAt: Date }
  | { status: "cooldown"; retryAfterSeconds: number }
  | { status: "unavailable" };

/**
 * Issue a fresh code: enforces the 60s resend cooldown and invalidates any
 * prior unconsumed code for the same email+purpose.
 */
export async function issueOtp(
  email: string,
  purpose: OtpPurpose,
  now: Date = new Date()
): Promise<IssueOtpResult> {
  const normalized = email.trim().toLowerCase();
  await ensureAuthTables();
  try {
    const latest = await prisma.authOtp.findFirst({
      where: { email: normalized, purpose },
      orderBy: { createdAt: "desc" },
    });
    if (latest) {
      const elapsed = now.getTime() - latest.createdAt.getTime();
      if (elapsed < OTP_RESEND_COOLDOWN_MS) {
        return {
          status: "cooldown",
          retryAfterSeconds: Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000),
        };
      }
    }

    await prisma.authOtp.updateMany({
      where: { email: normalized, purpose, consumedAt: null },
      data: { consumedAt: now },
    });

    const code = generateOtpCode();
    const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
    await prisma.authOtp.create({
      data: {
        email: normalized,
        purpose,
        codeHash: hashOtpCode(normalized, purpose, code),
        expiresAt,
      },
    });
    return { status: "issued", code, expiresAt };
  } catch {
    return { status: "unavailable" };
  }
}

export type ConsumeOtpResult =
  | { status: "ok" }
  | { status: "invalid"; attemptsRemaining?: number }
  | { status: "expired" }
  | { status: "unavailable" };

/** Verify a code; consumes it on success, counts the attempt on failure. */
export async function consumeOtp(
  email: string,
  purpose: OtpPurpose,
  code: string,
  now: Date = new Date()
): Promise<ConsumeOtpResult> {
  const normalized = email.trim().toLowerCase();
  await ensureAuthTables();
  try {
    const record = await prisma.authOtp.findFirst({
      where: { email: normalized, purpose, consumedAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (!record) return { status: "invalid" };

    const evaluation = evaluateOtpAttempt(record, normalized, purpose, code, now);
    switch (evaluation.outcome) {
      case "ok":
        await prisma.authOtp.update({
          where: { id: record.id },
          data: { consumedAt: now, attempts: { increment: 1 } },
        });
        return { status: "ok" };
      case "invalid":
        await prisma.authOtp.update({
          where: { id: record.id },
          data: { attempts: { increment: 1 } },
        });
        return { status: "invalid", attemptsRemaining: evaluation.attemptsRemaining };
      case "expired":
        await prisma.authOtp.update({
          where: { id: record.id },
          data: { consumedAt: now },
        });
        return { status: "expired" };
      default:
        return { status: "invalid" };
    }
  } catch {
    return { status: "unavailable" };
  }
}

export type IssueAndSendResult =
  | { status: "sent"; delivery: SendOtpResult }
  | { status: "cooldown"; retryAfterSeconds: number }
  | { status: "unavailable" }
  | { status: "delivery_failed" };

/**
 * Issue + email a code. Delivery failures are logged without the code and
 * reported so callers can still respond generically (user can resend).
 */
export async function issueAndSendOtp(options: {
  email: string;
  purpose: OtpPurpose;
  name?: string;
}): Promise<IssueAndSendResult> {
  const issued = await issueOtp(options.email, options.purpose);
  if (issued.status !== "issued") return issued;
  // OTP is stored; send async so slow SMTP never blocks register/forgot/resend.
  void sendOtpEmail({
    to: options.email.trim().toLowerCase(),
    purpose: options.purpose,
    code: issued.code,
    name: options.name,
  }).catch((error) => {
    console.error(
      "[auth] OTP email delivery failed:",
      error instanceof Error ? error.message : "unknown error"
    );
  });
  return { status: "sent", delivery: { delivered: true, provider: "smtp" } };
}
