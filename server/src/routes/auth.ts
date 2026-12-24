import { Router, type Request } from "express";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { prisma } from "../db.js";
import { hashPassword, signAuthToken, verifyPassword } from "../lib/auth.js";
import { requireAuth } from "../middleware/auth.js";
import { publishBatchMessage, streamBatchEvents } from "../lib/batchEvents.js";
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
import { recordAuthEvent } from "../services/authEvents.js";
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
  role: z.enum(["STUDENT", "TEACHER"]).optional().default("STUDENT"),
  batchCode: z.string().trim().min(1).max(64).transform((v) => v.toUpperCase()).optional(),
});

const joinBatchSchema = z.object({
  batchCode: z.string().trim().min(1).max(64).transform((v) => v.toUpperCase()),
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

/** Best-effort entered email for the audit log (never the password/code). */
function enteredEmail(req: Request): string | null {
  const email = (req.body as { email?: unknown } | null)?.email;
  return typeof email === "string" && email.trim() ? email.trim().toLowerCase() : null;
}

function emailIpKey(req: Request, email: string): string {
  return `${clientIp(req)}:${email.toLowerCase()}`;
}

router.post("/register", async (req, res) => {
  if (rejectIfRateLimited(res, authRateLimiters.register.hit(clientIp(req)))) {
    await recordAuthEvent(req, { type: "REGISTER", success: false, reason: "RATE_LIMITED", email: enteredEmail(req) });
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    await recordAuthEvent(req, { type: "REGISTER", success: false, reason: "INVALID_INPUT", email: enteredEmail(req) });
    res.status(400).json({ error: "Invalid registration input", details: parsed.error.flatten() });
    return;
  }

  const { email, name, password, preferredLang, role, batchCode } = parsed.data;
  const normalizedEmail = email.toLowerCase();

  // Batch codes enrol students; a teacher creates batches instead.
  if (role === "TEACHER" && batchCode) {
    await recordAuthEvent(req, { type: "REGISTER", success: false, reason: "TEACHER_BATCH_CODE_NOT_ALLOWED", email: normalizedEmail, name, role });
    res.status(400).json({ error: "Teachers cannot join a batch with a batch code" });
    return;
  }

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    await recordAuthEvent(req, { type: "REGISTER", success: false, reason: "EMAIL_ALREADY_EXISTS", email: normalizedEmail, name: existing.name, role: existing.role, userId: existing.id });
    res.status(409).json({ error: "An account with this email already exists" });
    return;
  }

  // Validate the batch before creating the user so a bad code leaves no
  // partial account behind.
  const targetBatch = batchCode
    ? await prisma.batch.findUnique({ where: { code: batchCode } })
    : null;
  if (batchCode && !targetBatch) {
    await recordAuthEvent(req, { type: "REGISTER", success: false, reason: "BATCH_CODE_NOT_FOUND", email: normalizedEmail, name, role });
    res.status(404).json({ error: "Batch code not found" });
    return;
  }

  const passwordHash = await hashPassword(password);

  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      name,
      passwordHash,
      role,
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
        await recordAuthEvent(req, { type: "REGISTER", success: true, reason: "EMAIL_VERIFICATION_PENDING", email: normalizedEmail, name: user.name, role: user.role, userId: user.id });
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
  await recordAuthEvent(req, { type: "REGISTER", success: true, email: normalizedEmail, name: user.name, role: user.role, userId: user.id });
  res.status(201).json({ token, user });
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    await recordAuthEvent(req, { type: "LOGIN", success: false, reason: "INVALID_INPUT", email: enteredEmail(req) });
    res.status(400).json({ error: "Invalid login credentials" });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const failureKey = emailIpKey(req, normalizedEmail);

  // Lockout: 5 failed attempts per 15 minutes per IP+email.
  if (rejectIfRateLimited(res, authRateLimiters.loginFailures.peek(failureKey))) {
    await recordAuthEvent(req, { type: "LOGIN", success: false, reason: "LOCKED_OUT", email: normalizedEmail });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  if (!user) {
    authRateLimiters.loginFailures.hit(failureKey);
    await recordAuthEvent(req, { type: "LOGIN", success: false, reason: "UNKNOWN_EMAIL", email: normalizedEmail });
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  if (user.isDeleting) {
    await recordAuthEvent(req, { type: "LOGIN", success: false, reason: "ACCOUNT_DELETING", email: normalizedEmail, name: user.name, role: user.role, userId: user.id });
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
    await recordAuthEvent(req, { type: "LOGIN", success: false, reason: "WRONG_PASSWORD", email: normalizedEmail, name: user.name, role: user.role, userId: user.id });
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
      await recordAuthEvent(req, { type: "LOGIN", success: false, reason: "EMAIL_NOT_VERIFIED", email: normalizedEmail, name: user.name, role: user.role, userId: user.id });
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
  await recordAuthEvent(req, { type: "LOGIN", success: true, email: normalizedEmail, name: user.name, role: user.role, userId: user.id });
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
    await recordAuthEvent(req, { type: "JUDGE_DEMO_LOGIN", success: false, reason: "RATE_LIMITED", email: getJudgeDemoEmail() });
    return;
  }
  const demoEmail = getJudgeDemoEmail();
  const user = demoEmail
    ? await prisma.user.findUnique({ where: { email: demoEmail } })
    : null;
  if (!user || user.role !== "STUDENT" || user.isDeleting) {
    await recordAuthEvent(req, { type: "JUDGE_DEMO_LOGIN", success: false, reason: "UNAVAILABLE", email: demoEmail });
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
  await recordAuthEvent(req, { type: "JUDGE_DEMO_LOGIN", success: true, email: user.email, name: user.name, role: user.role, userId: user.id });
  res.json({ token, user: publicUser });
});

router.post("/verify-email", async (req, res) => {
  const parsed = verifyEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    await recordAuthEvent(req, { type: "OTP_VERIFY", success: false, reason: "INVALID_INPUT", email: enteredEmail(req) });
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
    await recordAuthEvent(req, { type: "OTP_VERIFY", success: false, reason: "RATE_LIMITED", email: normalizedEmail });
    return;
  }

  if (!isOtpEnabled()) {
    await recordAuthEvent(req, { type: "OTP_VERIFY", success: false, reason: "OTP_DISABLED", email: normalizedEmail });
    res.status(400).json({ error: "Email verification is not available" });
    return;
  }

  const result = await consumeOtp(normalizedEmail, "VERIFY", parsed.data.code);
  if (result.status === "unavailable") {
    await recordAuthEvent(req, { type: "OTP_VERIFY", success: false, reason: "UNAVAILABLE", email: normalizedEmail });
    res.status(503).json({ error: "Verification is temporarily unavailable" });
    return;
  }
  if (result.status !== "ok") {
    await recordAuthEvent(req, { type: "OTP_VERIFY", success: false, reason: result.status === "expired" ? "OTP_EXPIRED" : "INVALID_OTP", email: normalizedEmail });
    res.status(400).json({
      error: "Invalid or expired code. Please request a new one.",
      code: "INVALID_OTP",
    });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user || user.isDeleting) {
    await recordAuthEvent(req, { type: "OTP_VERIFY", success: false, reason: "UNKNOWN_EMAIL", email: normalizedEmail });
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
  await recordAuthEvent(req, { type: "OTP_VERIFY", success: true, email: normalizedEmail, name: user.name, role: user.role, userId: user.id });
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
    await recordAuthEvent(req, { type: "PASSWORD_RESET_REQUEST", success: false, reason: "INVALID_INPUT", email: enteredEmail(req) });
    res.status(400).json({ error: "Invalid request" });
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();
  if (isJudgeDemoEmail(normalizedEmail)) {
    await recordAuthEvent(req, { type: "PASSWORD_RESET_REQUEST", success: false, reason: "JUDGE_DEMO_BLOCKED", email: normalizedEmail });
    res.status(403).json({ error: "Password reset is disabled for the Judge Demo account." });
    return;
  }
  if (
    rejectIfRateLimited(
      res,
      authRateLimiters.forgotPassword.hit(emailIpKey(req, normalizedEmail))
    )
  ) {
    await recordAuthEvent(req, { type: "PASSWORD_RESET_REQUEST", success: false, reason: "RATE_LIMITED", email: normalizedEmail });
    return;
  }
  await sendOtpIfEligible(normalizedEmail, "RESET");
  await recordAuthEvent(req, { type: "PASSWORD_RESET_REQUEST", success: true, email: normalizedEmail });
  res.json({ ok: true });
});

router.post("/reset-password", async (req, res) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    await recordAuthEvent(req, { type: "PASSWORD_RESET", success: false, reason: "INVALID_INPUT", email: enteredEmail(req) });
    res.status(400).json({ error: "Invalid reset input" });
    return;
  }
  const normalizedEmail = parsed.data.email.toLowerCase();
  if (isJudgeDemoEmail(normalizedEmail)) {
    await recordAuthEvent(req, { type: "PASSWORD_RESET", success: false, reason: "JUDGE_DEMO_BLOCKED", email: normalizedEmail });
    res.status(403).json({ error: "Password reset is disabled for the Judge Demo account." });
    return;
  }

  if (
    rejectIfRateLimited(
      res,
      authRateLimiters.otpVerify.hit(emailIpKey(req, normalizedEmail))
    )
  ) {
    await recordAuthEvent(req, { type: "PASSWORD_RESET", success: false, reason: "RATE_LIMITED", email: normalizedEmail });
    return;
  }

  if (!isOtpEnabled()) {
    await recordAuthEvent(req, { type: "PASSWORD_RESET", success: false, reason: "OTP_DISABLED", email: normalizedEmail });
    res.status(400).json({ error: "Password reset is not available" });
    return;
  }

  const result = await consumeOtp(normalizedEmail, "RESET", parsed.data.code);
  if (result.status === "unavailable") {
    await recordAuthEvent(req, { type: "PASSWORD_RESET", success: false, reason: "UNAVAILABLE", email: normalizedEmail });
    res.status(503).json({ error: "Password reset is temporarily unavailable" });
    return;
  }
  if (result.status !== "ok") {
    await recordAuthEvent(req, { type: "PASSWORD_RESET", success: false, reason: result.status === "expired" ? "OTP_EXPIRED" : "INVALID_OTP", email: normalizedEmail });
    res.status(400).json({
      error: "Invalid or expired code. Please request a new one.",
      code: "INVALID_OTP",
    });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user || user.isDeleting) {
    await recordAuthEvent(req, { type: "PASSWORD_RESET", success: false, reason: "UNKNOWN_EMAIL", email: normalizedEmail });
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
  await recordAuthEvent(req, { type: "PASSWORD_RESET", success: true, email: normalizedEmail, name: user.name, role: user.role, userId: user.id });
  res.json({ ok: true });
});

router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// Student joins a teacher's batch by join code. Idempotent: joining again
// returns the same batch without a duplicate enrollment.
router.post("/join-batch", requireAuth, async (req, res) => {
  if (req.user!.role !== "STUDENT") {
    res.status(403).json({ error: "Only students can join a batch" });
    return;
  }
  const parsed = joinBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid batch code" });
    return;
  }
  const batch = await prisma.batch.findUnique({
    where: { code: parsed.data.batchCode },
    select: { id: true, name: true, code: true, teacherId: true },
  });
  if (!batch) {
    res.status(404).json({ error: "Batch code not found" });
    return;
  }
  const existing = await prisma.enrollment.findUnique({
    where: { studentId_batchId: { studentId: req.user!.id, batchId: batch.id } },
  });
  if (!existing) {
    await prisma.enrollment.create({
      data: { studentId: req.user!.id, batchId: batch.id },
    });
  }
  res.json({ batch, alreadyJoined: Boolean(existing) });
});

router.get("/my-batches", requireAuth, async (req, res) => {
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: req.user!.id },
    include: {
      batch: {
        select: {
          id: true,
          name: true,
          code: true,
          teacher: { select: { id: true, name: true, profile: { select: { displayName: true, avatarColor: true, visibility: true } } } },
        },
      },
    },
    orderBy: { joinedAt: "asc" },
  });
  // CP21: unread + latest activity per batch (see teacher list).
  const activity = await Promise.all(enrollments.map(async (e) => {
    const [unreadCount, latest] = await Promise.all([
      prisma.batchMessage.count({
        where: { batchId: e.batch.id, recipientId: req.user!.id, readAt: null },
      }),
      prisma.batchMessage.findFirst({
        where: { batchId: e.batch.id }, orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
    ]);
    return { unreadCount, lastMessageAt: latest?.createdAt ?? null };
  }));
  res.json({
    batches: enrollments.map((e, i) => {
      const { profile, ...teacher } = e.batch.teacher;
      const visible = profile?.visibility !== "PRIVATE";
      return {
        ...e.batch,
        teacher: { ...teacher, displayName: visible ? profile?.displayName ?? null : null, avatarColor: visible ? profile?.avatarColor ?? null : null },
        joinedAt: e.joinedAt, ...activity[i],
      };
    }),
  });
});

// --- Batch ecosystem (student side): mates, notes, messages ---
const batchMessageSchema = z.object({ body: z.string().trim().min(1).max(4000) });
const studentMessageSelect = {
  id: true, batchId: true, body: true, createdAt: true, readAt: true,
  sender: { select: { id: true, name: true, role: true } },
  recipient: { select: { id: true, name: true, role: true } },
} as const;

async function enrolledBatch(batchId: string, studentId: string, res: import("express").Response) {
  const enrollment = await prisma.enrollment.findUnique({
    where: { studentId_batchId: { studentId, batchId } },
    include: { batch: { select: { id: true, name: true, code: true, teacherId: true } } },
  });
  if (!enrollment) {
    res.status(403).json({ error: "You are not enrolled in this batch" });
    return null;
  }
  return enrollment.batch;
}

router.get("/my-batches/:batchId/mates", requireAuth, async (req, res) => {
  const batch = await enrolledBatch(String(req.params.batchId), req.user!.id, res);
  if (!batch) return;
  const enrollments = await prisma.enrollment.findMany({
    where: { batchId: batch.id },
    include: { student: { select: { id: true, name: true, profile: { select: { displayName: true, avatarColor: true, visibility: true } } } } },
    orderBy: { joinedAt: "asc" },
  });
  res.json({
    batch: { id: batch.id, name: batch.name },
    mates: enrollments.map((e) => {
      const { profile, ...student } = e.student;
      const isYou = student.id === req.user!.id;
      const visible = isYou || profile?.visibility !== "PRIVATE";
      return {
        ...student,
        displayName: visible ? profile?.displayName ?? null : null,
        avatarColor: visible ? profile?.avatarColor ?? null : null,
        joinedAt: e.joinedAt, isYou,
      };
    }),
  });
});

router.get("/my-batches/:batchId/materials", requireAuth, async (req, res) => {
  const batch = await enrolledBatch(String(req.params.batchId), req.user!.id, res);
  if (!batch) return;
  const materials = await prisma.batchMaterial.findMany({
    where: { batchId: batch.id },
    select: { id: true, filename: true, content: true, kind: true, uploadedAt: true },
    orderBy: { uploadedAt: "desc" },
  });
  res.json({ materials });
});

router.get("/my-batches/:batchId/messages", requireAuth, async (req, res) => {
  const batch = await enrolledBatch(String(req.params.batchId), req.user!.id, res);
  if (!batch) return;
  const messages = await prisma.batchMessage.findMany({
    where: {
      batchId: batch.id,
      OR: [
        { recipientId: null },
        { senderId: req.user!.id },
        { recipientId: req.user!.id },
      ],
    },
    select: studentMessageSelect,
    orderBy: { createdAt: "asc" },
  });
  res.json({ messages });
});

router.post("/my-batches/:batchId/messages", requireAuth, async (req, res) => {
  const batch = await enrolledBatch(String(req.params.batchId), req.user!.id, res);
  if (!batch) return;
  const parsed = batchMessageSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Message body is required" }); return; }
  const message = await prisma.batchMessage.create({
    data: { batchId: batch.id, senderId: req.user!.id, recipientId: batch.teacherId, body: parsed.data.body },
    select: studentMessageSelect,
  });
  publishBatchMessage(message);
  res.status(201).json({ message });
});

router.get("/my-batches/:batchId/events", requireAuth, async (req, res) => {
  const batch = await enrolledBatch(String(req.params.batchId), req.user!.id, res);
  if (!batch) return;
  streamBatchEvents(req, res, batch.id);
});

router.patch("/my-batches/:batchId/messages/:messageId/read", requireAuth, async (req, res) => {
  const batch = await enrolledBatch(String(req.params.batchId), req.user!.id, res);
  if (!batch) return;
  const { count } = await prisma.batchMessage.updateMany({
    where: { id: String(req.params.messageId), batchId: batch.id, recipientId: req.user!.id, readAt: null },
    data: { readAt: new Date() },
  });
  res.json({ ok: true, updated: count });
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
