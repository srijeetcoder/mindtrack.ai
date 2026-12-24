import { Router, type Response } from "express";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { add_batch_material_text, delete_batch_material_source } from "../services/memory.js";
import { publishBatchMessage, streamBatchEvents } from "../lib/batchEvents.js";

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
const mergeBatchSchema = z.object({ duplicateId: z.string().trim().min(1).max(128) });

/** CP22: duplicate detection ignores case and repeated whitespace. */
export function normalizeBatchName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}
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

  const normalized = normalizeBatchName(parsed.data.name);
  const ownBatches = await prisma.batch.findMany({
    where: { teacherId: req.user!.id },
    select: { id: true, name: true, code: true, createdAt: true, _count: { select: { enrollments: true } } },
    orderBy: { createdAt: "asc" },
  });
  const existing = ownBatches.find((batch) => normalizeBatchName(batch.name) === normalized);
  if (existing) {
    const { _count, ...batch } = existing;
    res.status(409).json({
      error: `You already have a batch named "${existing.name}" (${existing.code}). Open it instead of creating a duplicate.`,
      code: "DUPLICATE_BATCH",
      batch: { ...batch, studentCount: _count.enrollments },
    });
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


// CP22: merge a duplicate same-name batch into a chosen primary batch.
// Everything batch-scoped moves in one transaction, then the duplicate is
// deleted, so split message threads reunite under the primary code.
router.post("/batches/:batchId/merge", async (req, res) => {
  const primary = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!primary) return;
  const parsed = mergeBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a duplicate batch to merge" });
    return;
  }
  if (parsed.data.duplicateId === primary.id) {
    res.status(400).json({ error: "Choose a different duplicate batch to merge" });
    return;
  }
  const duplicate = await getOwnedBatch(parsed.data.duplicateId, req.user!.id, res);
  if (!duplicate) return;
  if (normalizeBatchName(primary.name) !== normalizeBatchName(duplicate.name)) {
    res.status(400).json({ error: "Only duplicate batches with the same name can be merged" });
    return;
  }

  const duplicateSyllabusIds = (await prisma.batchMaterial.findMany({
    where: { batchId: duplicate.id, kind: "SYLLABUS", content: { not: null } },
    select: { id: true },
  })).map((m) => m.id);

  const moved = await prisma.$transaction(async (tx) => {
    const duplicateEnrollments = await tx.enrollment.findMany({
      where: { batchId: duplicate.id },
      select: { studentId: true, joinedAt: true },
    });
    const primaryStudentIds = new Set((await tx.enrollment.findMany({
      where: { batchId: primary.id }, select: { studentId: true },
    })).map((e) => e.studentId));
    let enrollments = 0;
    for (const enrollment of duplicateEnrollments) {
      if (!primaryStudentIds.has(enrollment.studentId)) {
        await tx.enrollment.create({
          data: { studentId: enrollment.studentId, batchId: primary.id, joinedAt: enrollment.joinedAt },
        });
        enrollments += 1;
      }
    }
    await tx.enrollment.deleteMany({ where: { batchId: duplicate.id } });

    // Misconceptions are unique per student+batch+key: move non-conflicting
    // rows, fold conflicting rows into the primary record, and repoint any
    // attempts/questions that targeted the duplicate record.
    const duplicateMisconceptions = await tx.misconceptionRecord.findMany({
      where: { batchId: duplicate.id },
    });
    let misconceptions = 0;
    const rank = { ACTIVE: 0, REINFORCING: 1, MASTERED: 2 } as const;
    for (const record of duplicateMisconceptions) {
      const conflict = await tx.misconceptionRecord.findUnique({
        where: {
          studentId_batchId_misconceptionKey: {
            studentId: record.studentId,
            batchId: primary.id,
            misconceptionKey: record.misconceptionKey,
          },
        },
      });
      if (!conflict) {
        await tx.misconceptionRecord.update({
          where: { id: record.id }, data: { batchId: primary.id },
        });
      } else {
        const keepDuplicateState = rank[record.status] > rank[conflict.status] ||
          (rank[record.status] === rank[conflict.status] &&
            record.correctTargetedStreak > conflict.correctTargetedStreak);
        await tx.attempt.updateMany({
          where: { targetMisconceptionId: record.id },
          data: { targetMisconceptionId: conflict.id },
        });
        await tx.generatedQuestion.updateMany({
          where: { targetMisconceptionId: record.id },
          data: { targetMisconceptionId: conflict.id },
        });
        await tx.misconceptionRecord.update({
          where: { id: conflict.id },
          data: {
            status: keepDuplicateState ? record.status : conflict.status,
            correctTargetedStreak: Math.max(record.correctTargetedStreak, conflict.correctTargetedStreak),
            lastSeenAt: record.lastSeenAt > conflict.lastSeenAt ? record.lastSeenAt : conflict.lastSeenAt,
            masteredAt: conflict.masteredAt ?? record.masteredAt,
          },
        });
        await tx.misconceptionRecord.delete({ where: { id: record.id } });
      }
      misconceptions += 1;
    }

    const [messages, materials, subjects, peerMessages, attempts, generatedQuestions] = await Promise.all([
      tx.batchMessage.updateMany({ where: { batchId: duplicate.id }, data: { batchId: primary.id } }),
      tx.batchMaterial.updateMany({ where: { batchId: duplicate.id }, data: { batchId: primary.id } }),
      tx.subject.updateMany({ where: { batchId: duplicate.id }, data: { batchId: primary.id } }),
      tx.peerMessage.updateMany({ where: { batchId: duplicate.id }, data: { batchId: primary.id } }),
      tx.attempt.updateMany({ where: { batchId: duplicate.id }, data: { batchId: primary.id } }),
      tx.generatedQuestion.updateMany({ where: { batchId: duplicate.id }, data: { batchId: primary.id } }),
    ]);

    await tx.batch.delete({ where: { id: duplicate.id } });
    return {
      enrollments,
      messages: messages.count,
      materials: materials.count,
      subjects: subjects.count,
      peerMessages: peerMessages.count,
      attempts: attempts.count,
      generatedQuestions: generatedQuestions.count,
      misconceptions,
    };
  });

  // Syllabus moved from the duplicate lives in that batch's Geniffy space;
  // re-sync it into the primary space best-effort so tutor grounding follows.
  const syllabus = await prisma.batchMaterial.findMany({
    where: { id: { in: duplicateSyllabusIds }, batchId: primary.id, kind: "SYLLABUS", content: { not: null } },
    select: { id: true, filename: true, content: true },
  });
  let syllabusResynced = 0;
  for (const material of syllabus) {
    if (!material.content) continue;
    try {
      const { geniffySourceId } = await add_batch_material_text(primary.id, material.filename, material.content);
      await prisma.batchMaterial.update({ where: { id: material.id }, data: { geniffySourceId } });
      syllabusResynced += 1;
    } catch {
      // Record is safely merged; grounding sync can be retried by re-adding.
    }
  }

  const merged = await prisma.batch.findUnique({
    where: { id: primary.id },
    select: { id: true, name: true, code: true, createdAt: true, _count: { select: { enrollments: true } } },
  });
  const { _count, ...batch } = merged!;
  res.json({
    ok: true,
    batch: { ...batch, studentCount: _count.enrollments },
    mergedDuplicate: { id: duplicate.id, name: duplicate.name, code: duplicate.code },
    moved: { ...moved, syllabusResynced },
  });
});

router.get("/batches/:batchId/students", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;

  const enrollments = await prisma.enrollment.findMany({
    where: { batchId: batch.id },
    include: {
      student: { select: { id: true, name: true, email: true, profile: { select: { displayName: true, avatarColor: true, visibility: true } } } },
    },
    orderBy: { joinedAt: "asc" },
  });
  res.json({
    batch: { id: batch.id, name: batch.name, code: batch.code },
    students: enrollments.map((e) => {
      const { profile, ...student } = e.student;
      const visible = profile?.visibility !== "PRIVATE";
      return {
        ...student,
        displayName: visible ? profile?.displayName ?? null : null,
        avatarColor: visible ? profile?.avatarColor ?? null : null,
        joinedAt: e.joinedAt,
      };
    }),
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
  publishBatchMessage(message);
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
  publishBatchMessage(message);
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

router.get("/batches/:batchId/events", async (req, res) => {
  const batch = await getOwnedBatch(req.params.batchId, req.user!.id, res);
  if (!batch) return;
  streamBatchEvents(req, res, batch.id);
});

export default router;
