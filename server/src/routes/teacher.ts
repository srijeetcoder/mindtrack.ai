import { Router, type Response } from "express";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth, requireRole("TEACHER"));

const createBatchSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

const addStudentSchema = z.object({
  email: z.string().trim().email().max(255),
});

// Readable join code, unambiguous characters only (no 0/O, 1/I/L).
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateJoinCode(): string {
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return `MT-${suffix}`;
}

async function getOwnedBatch(batchId: string, teacherId: string, res: Response) {
  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    select: { id: true, name: true, code: true, teacherId: true },
  });
  if (!batch) {
    res.status(404).json({ error: "Batch not found" });
    return null;
  }
  if (batch.teacherId !== teacherId) {
    res.status(403).json({ error: "You do not own this batch" });
    return null;
  }
  return batch;
}

// Create a batch with a unique readable join code students use to enrol.
router.post("/batches", async (req, res) => {
  const parsed = createBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid batch name" });
    return;
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const id = randomUUID();
    try {
      const batch = await prisma.batch.create({
        data: {
          id,
          name: parsed.data.name,
          code: generateJoinCode(),
          geniffySpace: `batch_${id}`,
          teacherId: req.user!.id,
        },
        select: { id: true, name: true, code: true, createdAt: true },
      });
      res.status(201).json({ batch: { ...batch, studentCount: 0 } });
      return;
    } catch (err) {
      // Unique collision on code (or id/space): retry with a fresh code.
      const code = (err as { code?: string }).code;
      if (code !== "P2002" || attempt === 9) throw err;
    }
  }
});

// Own batches with student counts.
router.get("/batches", async (req, res) => {
  const batches = await prisma.batch.findMany({
    where: { teacherId: req.user!.id },
    select: {
      id: true,
      name: true,
      code: true,
      createdAt: true,
      _count: { select: { enrollments: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  res.json({
    batches: batches.map(({ _count, ...batch }) => ({
      ...batch,
      studentCount: _count.enrollments,
    })),
  });
});

router.get("/batches/:batchId/students", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;

  const enrollments = await prisma.enrollment.findMany({
    where: { batchId: batch.id },
    include: {
      student: { select: { id: true, name: true, email: true } },
    },
    orderBy: { joinedAt: "asc" },
  });
  res.json({
    batch: { id: batch.id, name: batch.name, code: batch.code },
    students: enrollments.map((e) => ({ ...e.student, joinedAt: e.joinedAt })),
  });
});

// Add an existing student account to the batch by email.
router.post("/batches/:batchId/students", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;

  const parsed = addStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid email" });
    return;
  }

  const student = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
    select: { id: true, name: true, email: true, role: true },
  });
  if (!student) {
    res.status(404).json({ error: "No account with that email" });
    return;
  }
  if (student.role !== "STUDENT") {
    res.status(400).json({ error: "That account is not a student" });
    return;
  }

  const existing = await prisma.enrollment.findUnique({
    where: { studentId_batchId: { studentId: student.id, batchId: batch.id } },
  });
  if (existing) {
    res.status(409).json({ error: "Student is already in this batch" });
    return;
  }

  const enrollment = await prisma.enrollment.create({
    data: { studentId: student.id, batchId: batch.id },
  });
  res.status(201).json({
    student: {
      id: student.id,
      name: student.name,
      email: student.email,
      joinedAt: enrollment.joinedAt,
    },
  });
});

router.delete("/batches/:batchId/students/:studentId", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;

  const { count } = await prisma.enrollment.deleteMany({
    where: { batchId: batch.id, studentId: req.params.studentId },
  });
  if (count === 0) {
    res.status(404).json({ error: "Student is not in this batch" });
    return;
  }
  res.json({ ok: true });
});

router.get("/batches/:batchId/misconceptions", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;

  const records = await prisma.misconceptionRecord.findMany({
    where: { batchId: batch.id },
    select: {
      misconceptionKey: true,
      topic: true,
      description: true,
      status: true,
      studentId: true,
    },
  });

  const grouped = new Map<
    string,
    {
      misconceptionKey: string;
      topic: string;
      description: string;
      totalStudents: number;
      activeCount: number;
      reinforcingCount: number;
      masteredCount: number;
    }
  >();

  for (const r of records) {
    const entry = grouped.get(r.misconceptionKey) ?? {
      misconceptionKey: r.misconceptionKey,
      topic: r.topic,
      description: r.description,
      totalStudents: 0,
      activeCount: 0,
      reinforcingCount: 0,
      masteredCount: 0,
    };
    entry.totalStudents += 1;
    if (r.status === "ACTIVE") entry.activeCount += 1;
    else if (r.status === "REINFORCING") entry.reinforcingCount += 1;
    else if (r.status === "MASTERED") entry.masteredCount += 1;
    grouped.set(r.misconceptionKey, entry);
  }

  res.json({
    batch: { id: batch.id, name: batch.name, code: batch.code },
    misconceptions: Array.from(grouped.values()).sort(
      (a, b) => b.totalStudents - a.totalStudents
    ),
  });
});

export default router;
