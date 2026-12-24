import { Router, type Response } from "express";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { add_batch_material_text, delete_batch_material_source } from "../services/memory.js";

const router = Router();

router.use(requireAuth, requireRole("TEACHER"));

const createBatchSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

const addStudentSchema = z.object({
  email: z.string().trim().email().max(255),
});

const materialSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(100_000),
  kind: z.enum(["SYLLABUS", "NOTE", "LINK"]).optional().default("SYLLABUS"),
});
const messageSchema = z.object({ body: z.string().trim().min(1).max(4000) });
const materialSelect = {
  id: true, filename: true, content: true, kind: true,
  uploadedById: true, geniffySourceId: true, uploadedAt: true,
} as const;
const messageSelect = {
  id: true, batchId: true, body: true, createdAt: true, readAt: true,
  sender: { select: { id: true, name: true, role: true } },
  recipient: { select: { id: true, name: true, role: true } },
} as const;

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
  // CP21: unread + latest-message activity per batch, so duplicate
  // same-name batches can't silently hide messages in the unselected one.
  const activity = await Promise.all(batches.map(async (batch) => {
    const [unreadCount, latest] = await Promise.all([
      prisma.batchMessage.count({
        where: { batchId: batch.id, recipientId: req.user!.id, readAt: null },
      }),
      prisma.batchMessage.findFirst({
        where: { batchId: batch.id }, orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
    ]);
    return { unreadCount, lastMessageAt: latest?.createdAt ?? null };
  }));
  res.json({
    batches: batches.map(({ _count, ...batch }, i) => ({
      ...batch,
      studentCount: _count.enrollments,
      ...activity[i],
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

// Syllabus materials: text is stored as a BatchMaterial record and learned
// into the shared batch Geniffy space so tutor questions recall it via
// recall_batch_context. Geniffy failure never loses the record.
router.post("/batches/:batchId/materials", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  const parsed = materialSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Title and syllabus content are required" });
    return;
  }
  if (parsed.data.kind === "LINK" && !/^https?:\/\//i.test(parsed.data.content)) {
    res.status(400).json({ error: "Link materials need an http(s) URL as content" });
    return;
  }
  const material = await prisma.batchMaterial.create({
    data: {
      batchId: batch.id, filename: parsed.data.title,
      content: parsed.data.content, kind: parsed.data.kind,
      uploadedById: req.user!.id,
    },
    select: materialSelect,
  });
  let geniffyStatus: "synced" | "unavailable" | "not_applicable" =
    parsed.data.kind === "SYLLABUS" ? "unavailable" : "not_applicable";
  if (parsed.data.kind !== "SYLLABUS") {
    res.status(201).json({ material, geniffyStatus });
    return;
  }
  try {
    const { geniffySourceId } = await add_batch_material_text(batch.id, parsed.data.title, parsed.data.content);
    await prisma.batchMaterial.update({ where: { id: material.id }, data: { geniffySourceId } });
    material.geniffySourceId = geniffySourceId;
    geniffyStatus = "synced";
  } catch (err) {
    console.warn("[teacher] Geniffy syllabus sync failed; material record kept", err instanceof Error ? err.message : err);
  }
  res.status(201).json({ material, geniffyStatus });
});

router.get("/batches/:batchId/materials", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  const materials = await prisma.batchMaterial.findMany({
    where: { batchId: batch.id },
    select: materialSelect,
    orderBy: { uploadedAt: "desc" },
  });
  res.json({ materials });
});

router.delete("/batches/:batchId/materials/:materialId", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  const material = await prisma.batchMaterial.findFirst({
    where: { id: req.params.materialId, batchId: batch.id },
    select: { id: true, geniffySourceId: true },
  });
  if (!material) {
    res.status(404).json({ error: "Material not found" });
    return;
  }
  if (material.geniffySourceId) {
    try {
      await delete_batch_material_source(batch.id, material.geniffySourceId);
    } catch (err) {
      console.warn("[teacher] Geniffy syllabus delete failed; removing record anyway", err instanceof Error ? err.message : err);
    }
  }
  await prisma.batchMaterial.delete({ where: { id: material.id } });
  res.json({ ok: true });
});

// Announcements (recipientId null) and direct teacher<->student messages.
router.post("/batches/:batchId/announcements", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  const parsed = messageSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Message body is required" }); return; }
  const message = await prisma.batchMessage.create({
    data: { batchId: batch.id, senderId: req.user!.id, recipientId: null, body: parsed.data.body },
    select: messageSelect,
  });
  res.status(201).json({ message });
});

router.post("/batches/:batchId/students/:studentId/messages", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  const parsed = messageSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Message body is required" }); return; }
  const enrolled = await prisma.enrollment.findUnique({
    where: { studentId_batchId: { studentId: req.params.studentId, batchId: batch.id } },
  });
  if (!enrolled) { res.status(404).json({ error: "Student is not in this batch" }); return; }
  const message = await prisma.batchMessage.create({
    data: { batchId: batch.id, senderId: req.user!.id, recipientId: req.params.studentId, body: parsed.data.body },
    select: messageSelect,
  });
  res.status(201).json({ message });
});

router.get("/batches/:batchId/messages", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  const messages = await prisma.batchMessage.findMany({
    where: { batchId: batch.id }, select: messageSelect, orderBy: { createdAt: "asc" },
  });
  res.json({ messages });
});

router.get("/batches/:batchId/students/:studentId/messages", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  const messages = await prisma.batchMessage.findMany({
    where: {
      batchId: batch.id,
      OR: [
        { senderId: req.user!.id, recipientId: req.params.studentId },
        { senderId: req.params.studentId, recipientId: req.user!.id },
      ],
    },
    select: messageSelect, orderBy: { createdAt: "asc" },
  });
  res.json({ messages });
});

router.patch("/batches/:batchId/messages/:messageId/read", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  const { count } = await prisma.batchMessage.updateMany({
    where: { id: req.params.messageId, batchId: batch.id, recipientId: req.user!.id, readAt: null },
    data: { readAt: new Date() },
  });
  res.json({ ok: true, updated: count });
});

export default router;
