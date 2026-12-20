import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { hashPassword, signAuthToken, verifyPassword } from "../lib/auth.js";
import { requireAuth } from "../middleware/auth.js";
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
  password: z.string().min(1),
});

const preferencesSchema = z.object({
  preferredLang: z.enum(["en", "bn"]).optional(),
});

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

  const token = signAuthToken({ userId: user.id, role: user.role });
  res.status(201).json({ token, user });
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid login credentials" });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const failureKey = `${clientIp(req)}:${normalizedEmail}`;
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
    if (!failures.allowed) {
      rejectIfRateLimited(res, failures);
      return;
    }
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }
  authRateLimiters.loginFailures.reset(failureKey);

  const token = signAuthToken({ userId: user.id, role: user.role });
  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      preferredLang: user.preferredLang,
    },
  });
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
