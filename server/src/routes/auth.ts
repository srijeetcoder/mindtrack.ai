import { Router, type Request } from "express";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { prisma } from "../db.js";
import { hashPassword, signAuthToken, verifyPassword } from "../lib/auth.js";
import { requireAuth } from "../middleware/auth.js";
import {
  bumpTokenVersion,
  consumeOtp,
  ensureAuthState,
  getAuthState,
  getTokenVersion,
  isOtpEnabled,
  issueAndSendOtp,
  markEmailVerified,
  type OtpPurpose,
} from "../services/authSecurity.js";
import { getJudgeDemoEmail, isJudgeDemoEmail } from "../services/judgeDemo.js";
import {
  authRateLimiters,
  clientIp,
  rejectIfRateLimited,
} from "../services/rateLimit.js";

const router = Router();

const registerSchema = z.object({
  email: z.string().trim().email().max(255),
  name: z.string().trim().min(1).max(120),
  password: z.string().min(8).max(128),
  preferredLang: z.enum(["en", "bn"]).optional().default("en"),
  batchCode: z.string().trim().min(1).max(64).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
});

const preferencesSchema = z.object({
  preferredLang: z.enum(["en", "bn"]).optional(),
});

const otpCodeSchema = z.string().trim().regex(/^\d{6}$/, "Code must be 6 digits");

const verifyEmailSchema = z.object({
  email: z.string().trim().email().max(255),
  code: otpCodeSchema,
});

const resendOtpSchema = z.object({
  email: z.string().trim().email().max(255),
  purpose: z.enum(["VERIFY", "RESET"]),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(255),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email().max(255),
  code: otpCodeSchema,
  newPassword: z.string().min(8).max(128),
});

interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  preferredLang: string;
}

async function issueToken(user: PublicUser): Promise<string> {
  return signAuthToken({
    userId: user.id,
    role: user.role,
    tv: await getTokenVersion(user.id),
  });
}

function emailIpKey(req: Request, email: string): string {
  return `${clientIp(req)}:${email.toLowerCase()}`;
}

router.post("/register", async (req, res) => {
  if (rejectIfRateLimited(res, authRateLimiters.register.hit(clientIp(req)))) {
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid registration input", details: parsed.error.flatten() });
    return;
  }

  const { email, name, password, preferredLang, batchCode } = parsed.data;
  const normalizedEmail = email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    res.status(409).json({ error: "An account with this email already exists" });
    return;
  }

  const passwordHash = await hashPassword(password);

  // Public registration always assigns STUDENT; teachers are created via trusted seed/admin process.
  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      name,
      passwordHash,
      role: "STUDENT",
      preferredLang,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      preferredLang: true,
      createdAt: true,
    },
  });

  // Enrollment is explicit: a private subject can provide tutoring context
  // without silently joining the first teacher-owned batch.
  const targetBatch = batchCode
    ? await prisma.batch.findUnique({ where: { code: batchCode } })
    : null;
  if (batchCode && !targetBatch) {
    await prisma.user.delete({ where: { id: user.id } });
    res.status(404).json({ error: "Batch code not found" });
    return;
  }

  if (targetBatch) {
    await prisma.enrollment.create({
      data: {
        studentId: user.id,
        batchId: targetBatch.id,
      },
    });
  }

  if (isOtpEnabled()) {
    const stateReady = await ensureAuthState(user.id, { verified: false });
    if (stateReady) {
      const sent = await issueAndSendOtp({
        email: normalizedEmail,
        purpose: "VERIFY",
        name: user.name,
      });
      if (sent.status !== "unavailable") {
        // Even on delivery failure the account exists unverified; the user
        // can request a fresh code via /resend-otp.
        res.status(201).json({ requiresVerification: true, email: normalizedEmail });
        return;
      }
    }
    // Auth tables unavailable (deploy before migration): fall through and
    // issue a token rather than locking the new user out.
    console.warn("[auth] OTP enabled but auth tables unavailable; issuing token.");
  } else {
    // Record verification now so enabling OTP later does not lock this
    // account out. Fail-soft if the table does not exist yet.
    await ensureAuthState(user.id, { verified: true });
  }

  const token = await issueToken(user);
  res.status(201).json({ token, user });
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid login credentials" });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const failureKey = emailIpKey(req, normalizedEmail);

  // Lockout: 5 failed attempts per 15 minutes per IP+email.
  if (rejectIfRateLimited(res, authRateLimiters.loginFailures.peek(failureKey))) {
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  if (!user) {
    authRateLimiters.loginFailures.hit(failureKey);
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  if (user.isDeleting) {
    res.status(403).json({ error: "Account erasure in progress; access is disabled" });
    return;
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    const failures = authRateLimiters.loginFailures.hit(failureKey);
    if (failures.remaining === 0) {
      res.setHeader(
        "Retry-After",
        String(authRateLimiters.loginFailures.peek(failureKey).retryAfterSeconds)
      );
    }
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  // Correct password: clear the failure counter.
  authRateLimiters.loginFailures.reset(failureKey);

  if (isOtpEnabled()) {
    const { state } = await getAuthState(user.id);
    if (state && state.emailVerifiedAt === null) {
      // Best-effort fresh code (60s cooldown applies); generic either way.
      await issueAndSendOtp({
        email: normalizedEmail,
        purpose: "VERIFY",
        name: user.name,
      });
      res.status(403).json({
        error: "Please verify your email address to continue.",
        code: "EMAIL_NOT_VERIFIED",
        email: normalizedEmail,
      });
      return;
    }
  }

  const publicUser: PublicUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    preferredLang: user.preferredLang,
  };
  const token = await issueToken(publicUser);
  res.json({ token, user: publicUser });
});

/**
 * POST /api/auth/judge-demo — one-click sign-in to the seeded Judge Demo
 * student account so Buildathon judges skip registration/OTP. Server-side
 * only: no credentials in the client. Rate-limited per IP; the account is
 * protected from deletion, Forget Me and password reset (see those routes).
 */
router.post("/judge-demo", async (req, res) => {
  if (rejectIfRateLimited(res, authRateLimiters.judgeDemo.hit(clientIp(req)))) {
    return;
  }
  const demoEmail = getJudgeDemoEmail();
  const user = demoEmail
    ? await prisma.user.findUnique({ where: { email: demoEmail } })
    : null;
  if (!user || user.role !== "STUDENT" || user.isDeleting) {
    res.status(503).json({ error: "Judge demo is not available right now." });
    return;
  }
  const publicUser: PublicUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    preferredLang: user.preferredLang,
  };
  const token = await issueToken(publicUser);
  res.json({ token, user: publicUser });
});

router.post("/verify-email", async (req, res) => {
  const parsed = verifyEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid verification input" });
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();

  if (
    rejectIfRateLimited(
      res,
      authRateLimiters.otpVerify.hit(emailIpKey(req, normalizedEmail))
    )
  ) {
    return;
  }

  if (!isOtpEnabled()) {
    res.status(400).json({ error: "Email verification is not available" });
    return;
  }

  const result = await consumeOtp(normalizedEmail, "VERIFY", parsed.data.code);
  if (result.status === "unavailable") {
    res.status(503).json({ error: "Verification is temporarily unavailable" });
    return;
  }
  if (result.status !== "ok") {
    res.status(400).json({
      error: "Invalid or expired code. Please request a new one.",
      code: "INVALID_OTP",
    });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user || user.isDeleting) {
    res.status(400).json({
      error: "Invalid or expired code. Please request a new one.",
      code: "INVALID_OTP",
    });
    return;
  }

  await markEmailVerified(user.id);
  const publicUser: PublicUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    preferredLang: user.preferredLang,
  };
  const token = await issueToken(publicUser);
  res.json({ token, user: publicUser });
});

/**
 * Shared generic-200 sender for resend/forgot: never reveals whether the
 * account exists, is already verified, or a code was actually sent.
 */
async function sendOtpIfEligible(email: string, purpose: OtpPurpose): Promise<void> {
  if (!isOtpEnabled()) return;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.isDeleting) return;
  if (purpose === "VERIFY") {
    const { state } = await getAuthState(user.id);
    if (!state || state.emailVerifiedAt !== null) return; // already verified
  }
  await issueAndSendOtp({ email, purpose, name: user.name });
}

router.post("/resend-otp", async (req, res) => {
  const parsed = resendOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();
  if (parsed.data.purpose === "RESET" && isJudgeDemoEmail(normalizedEmail)) {
    res.status(403).json({ error: "Password reset is disabled for the Judge Demo account." });
    return;
  }
  if (
    rejectIfRateLimited(
      res,
      authRateLimiters.resendOtp.hit(emailIpKey(req, normalizedEmail))
    )
  ) {
    return;
  }
  await sendOtpIfEligible(normalizedEmail, parsed.data.purpose);
  res.json({ ok: true });
});

router.post("/forgot-password", async (req, res) => {
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();
  if (isJudgeDemoEmail(normalizedEmail)) {
    res.status(403).json({ error: "Password reset is disabled for the Judge Demo account." });
    return;
  }
  if (
    rejectIfRateLimited(
      res,
      authRateLimiters.forgotPassword.hit(emailIpKey(req, normalizedEmail))
    )
  ) {
    return;
  }
  await sendOtpIfEligible(normalizedEmail, "RESET");
  res.json({ ok: true });
});

router.post("/reset-password", async (req, res) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid reset input" });
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();
  if (isJudgeDemoEmail(normalizedEmail)) {
    res.status(403).json({ error: "Password reset is disabled for the Judge Demo account." });
    return;
  }

  if (
    rejectIfRateLimited(
      res,
      authRateLimiters.otpVerify.hit(emailIpKey(req, normalizedEmail))
    )
  ) {
    return;
  }

  if (!isOtpEnabled()) {
    res.status(400).json({ error: "Password reset is not available" });
    return;
  }

  const result = await consumeOtp(normalizedEmail, "RESET", parsed.data.code);
  if (result.status === "unavailable") {
    res.status(503).json({ error: "Password reset is temporarily unavailable" });
    return;
  }
  if (result.status !== "ok") {
    res.status(400).json({
      error: "Invalid or expired code. Please request a new one.",
      code: "INVALID_OTP",
    });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user || user.isDeleting) {
    res.status(400).json({
      error: "Invalid or expired code. Please request a new one.",
      code: "INVALID_OTP",
    });
    return;
  }

  const passwordHash = await hashPassword(parsed.data.newPassword);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
  // Completing a reset proves mailbox ownership; also revoke old sessions.
  await markEmailVerified(user.id);
  await bumpTokenVersion(user.id);
  authRateLimiters.loginFailures.reset(emailIpKey(req, normalizedEmail));
  res.json({ ok: true });
});

router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.patch("/preferences", requireAuth, async (req, res) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid preferences" });
    return;
  }

  const user = await prisma.user.update({
    where: { id: req.user!.id },
    data: parsed.data,
    select: { id: true, email: true, name: true, role: true, preferredLang: true },
  });
  res.json({ user });
});

export default router;
