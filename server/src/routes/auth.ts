import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { hashPassword, signAuthToken, verifyPassword } from "../lib/auth.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

const registerSchema = z.object({
  email: z.string().email().max(255),
  name: z.string().trim().min(1).max(120),
  password: z.string().min(8).max(128),
  role: z.enum(["STUDENT", "TEACHER"]).optional().default("STUDENT"),
  preferredLang: z.enum(["en", "bn"]).optional().default("en"),
  batchCode: z.string().trim().min(1).max(64).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post("/register", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid registration input", details: parsed.error.flatten() });
    return;
  }

  const { email, name, password, role, preferredLang, batchCode } = parsed.data;
  const normalizedEmail = email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    res.status(409).json({ error: "An account with this email already exists" });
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

  if (role === "STUDENT") {
    const targetBatch = batchCode
      ? await prisma.batch.findUnique({ where: { code: batchCode } })
      : await prisma.batch.findFirst({ orderBy: { createdAt: "asc" } });

    if (targetBatch) {
      await prisma.enrollment.create({
        data: {
          studentId: user.id,
          batchId: targetBatch.id,
        },
      });
    }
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
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  if (!user) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  if (user.isDeleting) {
    res.status(403).json({ error: "Account erasure in progress; access is disabled" });
    return;
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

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

export default router;
