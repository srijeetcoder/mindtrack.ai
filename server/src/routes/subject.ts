import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { prisma } from "../db.js";
import { getAIProvider, syllabusAnalysisSchema } from "../services/ai.js";
import { add_ai_memory, recall_ai_context } from "../services/memory.js";

const router = Router();
router.use(requireAuth, requireRole("STUDENT"));

const subjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  academicLevel: z.string().trim().max(100).optional(),
  preferredLang: z.enum(["en", "bn"]).optional().default("en"),
  learningGoal: z.string().trim().max(2000).optional(),
  batchId: z.string().trim().min(1).max(64).optional(),
});
const createSubjectSchema = subjectSchema.extend({
  topics: z.array(z.object({ title: z.string().trim().min(1).max(200), learningOrder: z.number().int().nonnegative().optional() })).max(100).optional(),
});
const updateSubjectSchema = subjectSchema.partial().omit({ batchId: true }).extend({
  visibility: z.enum(["PRIVATE", "SHARED", "PUBLIC"]).optional(),
  archivedAt: z.coerce.date().nullable().optional(),
});
const topicSchema = z.object({
  parentTopicId: z.string().cuid().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  difficulty: z.string().trim().max(50).optional(),
  keyConcepts: z.string().max(10000).optional(),
  prerequisites: z.string().max(10000).optional(),
  learningObjectives: z.string().max(10000).optional(),
  estimatedMinutes: z.number().int().positive().optional(),
  learningOrder: z.number().int().nonnegative().optional(),
});
const updateTopicSchema = topicSchema.partial().extend({
  parentTopicId: z.string().cuid().nullable().optional(),
  status: z.enum(["NOT_STARTED", "IN_PROGRESS", "NEEDS_REVISION", "COMPLETED", "MASTERED"]).optional(),
});
const reorderSchema = z.object({
  topicOrders: z.array(z.object({ id: z.string().cuid(), learningOrder: z.number().int().nonnegative() })).min(1),
});
const resourceSchema = z.object({
  type: z.enum(["PDF", "DOCX", "TXT", "NOTE", "LINK"]),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  fileUrl: z.string().url().refine((u) => /^https?:\/\//i.test(u), "Only http(s) URLs are allowed").optional(),
  content: z.string().max(100000).optional(),
  originalFilename: z.string().max(255).optional(),
  fileSize: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
});
const analyzeSchema = z.object({
  text: z.string().trim().min(20).max(50000),
  language: z.enum(["en", "bn"]).optional().default("en"),
});
const confirmSchema = z.object({
  subject: subjectSchema.omit({ batchId: true }),
  topics: z.array(z.object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(2000).optional(),
    difficulty: z.string().max(50).optional(),
    keyConcepts: z.array(z.string().max(200)).default([]),
    prerequisites: z.array(z.string().max(200)).default([]),
    learningObjectives: z.array(z.string().max(500)).default([]),
    learningOrder: z.number().int().nonnegative(),
    subtopics: z.array(z.object({ title: z.string().trim().min(1).max(200) })).default([]),
  })).max(100),
});

async function ownedSubject(id: string, studentId: string, includeArchived = false) {
  return prisma.subject.findFirst({
    where: { id, studentId, ...(includeArchived ? {} : { archivedAt: null }) },
  });
}

interface SubjectProgress {
  attempts: number;
  correctAttempts: number;
  percent: number | null;
  lastStudiedAt: string | null;
  studiedTopics: number;
}

/**
 * Computes real subject progress from persisted attempts and topic progress.
 * `percent` is null when the student has no attempts yet so the client never
 * has to display a fabricated 0% or invented last-studied date.
 */
async function attachSubjectProgress<T extends { id: string }>(
  subjects: T[],
  studentId: string
): Promise<Array<T & { progress: SubjectProgress }>> {
  const subjectIds = subjects.map((subject) => subject.id);
  if (subjectIds.length === 0) return [];

  const topics = await prisma.topic.findMany({
    where: { subjectId: { in: subjectIds } },
    select: { id: true, subjectId: true },
  });
  const topicToSubject = new Map(topics.map((topic) => [topic.id, topic.subjectId]));
  const stats = new Map<string, {
    attempts: number;
    correctAttempts: number;
    lastStudiedAt: Date | null;
    studiedTopics: Set<string>;
  }>();
  for (const subjectId of subjectIds) {
    stats.set(subjectId, { attempts: 0, correctAttempts: 0, lastStudiedAt: null, studiedTopics: new Set() });
  }

  const topicIds = topics.map((topic) => topic.id);
  if (topicIds.length > 0) {
    const [attempts, progressRows] = await Promise.all([
      prisma.attempt.findMany({
        where: {
          studentId,
          generatedQuestion: { is: { topicId: { in: topicIds } } },
        },
        select: {
          isCorrect: true,
          reasoningValid: true,
          createdAt: true,
          generatedQuestion: { select: { topicId: true } },
        },
      }),
      prisma.topicProgress.findMany({
        where: { studentId, topicId: { in: topicIds } },
        select: { topicId: true, lastStudiedAt: true, updatedAt: true },
      }),
    ]);

    for (const attempt of attempts) {
      const topicId = attempt.generatedQuestion?.topicId;
      if (!topicId) continue;
      const subjectId = topicToSubject.get(topicId);
      if (!subjectId) continue;
      const entry = stats.get(subjectId)!;
      entry.attempts += 1;
      if (attempt.isCorrect && attempt.reasoningValid) entry.correctAttempts += 1;
      if (!entry.lastStudiedAt || attempt.createdAt > entry.lastStudiedAt) {
        entry.lastStudiedAt = attempt.createdAt;
      }
      entry.studiedTopics.add(topicId);
    }

    for (const row of progressRows) {
      const subjectId = topicToSubject.get(row.topicId);
      if (!subjectId) continue;
      const entry = stats.get(subjectId)!;
      const studiedAt = row.lastStudiedAt ?? row.updatedAt;
      if (!entry.lastStudiedAt || studiedAt > entry.lastStudiedAt) {
        entry.lastStudiedAt = studiedAt;
      }
      if (row.lastStudiedAt) entry.studiedTopics.add(row.topicId);
    }
  }

  return subjects.map((subject) => {
    const entry = stats.get(subject.id)!;
    return {
      ...subject,
      progress: {
        attempts: entry.attempts,
        correctAttempts: entry.correctAttempts,
        percent: entry.attempts > 0 ? Math.round((entry.correctAttempts / entry.attempts) * 100) : null,
        lastStudiedAt: entry.lastStudiedAt ? entry.lastStudiedAt.toISOString() : null,
        studiedTopics: entry.studiedTopics.size,
      },
    };
  });
}

router.post("/analyze", async (req, res) => {
  const parsed = analyzeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid syllabus input", details: parsed.error.flatten() });
  try {
    const provider = getAIProvider();
    if (!("analyzeSyllabus" in provider) || typeof provider.analyzeSyllabus !== "function") {
      return res.status(503).json({ error: "Syllabus analysis is not available" });
    }
    const memoryContext = await recall_ai_context(req.user!.id, null, parsed.data.text.slice(0, 120)).catch(() => "");
    const result = await provider.analyzeSyllabus(parsed.data.text, parsed.data.language, { memoryContext });
    const validated = syllabusAnalysisSchema.safeParse(result);
    if (!validated.success) return res.status(502).json({ error: "AI curriculum output failed validation" });
    return res.json({ proposal: validated.data, requiresConfirmation: true });
  } catch {
    return res.status(502).json({ error: "Unable to analyze syllabus right now. Please retry." });
  }
});

router.post("/confirm", async (req, res) => {
  const parsed = confirmSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid confirmed curriculum", details: parsed.error.flatten() });
  const subject = await prisma.$transaction(async (tx) => {
    const created = await tx.subject.create({ data: { ...parsed.data.subject, studentId: req.user!.id } });
    for (const [index, item] of parsed.data.topics.entries()) {
      const parent = await tx.topic.create({
        data: {
          subjectId: created.id, title: item.title, description: item.description, difficulty: item.difficulty,
          keyConcepts: JSON.stringify(item.keyConcepts), prerequisites: JSON.stringify(item.prerequisites),
          learningObjectives: JSON.stringify(item.learningObjectives), learningOrder: item.learningOrder ?? index,
        },
      });
      if (item.subtopics.length) {
        await tx.topic.createMany({
          data: item.subtopics.map((subtopic, subIndex) => ({
            subjectId: created.id, parentTopicId: parent.id, title: subtopic.title, learningOrder: subIndex,
          })),
        });
      }
    }
    return created;
  });
  void add_ai_memory(
      req.user!.id,
      null,
      `Curriculum confirmed: ${subject.name}`,
      `Topics: ${parsed.data.topics.map((topic) => topic.title).join(", ")}`,
      { channel: "curriculum", task: "syllabus_analysis" },
    ).catch(() => {
      // Subject/topics are persisted; Geniffy write-back is fail-soft.
    });
  return res.status(201).json(subject);
});

router.post("/", async (req, res) => {
  const parsed = createSubjectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid subject data", details: parsed.error.flatten() });
  const { topics = [], ...subjectData } = parsed.data;
  if (subjectData.batchId) {
    const enrolled = await prisma.enrollment.findFirst({ where: { batchId: subjectData.batchId, studentId: req.user!.id } });
    if (!enrolled) return res.status(403).json({ error: "You are not enrolled in that batch" });
  }
  // Atomic: subject + manual topics in one transaction. Previously the
  // client made sequential calls and a topic failure left an orphan subject
  // behind a generic error (the Add Subject screenshot bug).
  const subject = await prisma.$transaction(async (tx) => {
    const created = await tx.subject.create({ data: { ...subjectData, studentId: req.user!.id } });
    if (topics.length) {
      await tx.topic.createMany({
        data: topics.map((topic, index) => ({
          subjectId: created.id,
          title: topic.title,
          learningOrder: topic.learningOrder ?? index,
        })),
      });
    }
    return tx.subject.findUniqueOrThrow({
      where: { id: created.id },
      include: { topics: { orderBy: { learningOrder: "asc" } } },
    });
  });
  return res.status(201).json(subject);
});

router.get("/", async (req, res) => {
  const subjects = await prisma.subject.findMany({
    where: { studentId: req.user!.id, archivedAt: null },
    include: { topics:{orderBy:{learningOrder:"asc"},take:1}, _count: { select: { topics: true } } },
    orderBy: { updatedAt: "desc" },
  });
  return res.json(await attachSubjectProgress(subjects, req.user!.id));
});

router.get("/:id", async (req, res) => {
  const subject = await prisma.subject.findFirst({
    where: { id: req.params.id, studentId: req.user!.id, archivedAt: null },
    include: {
      topics: { orderBy: { learningOrder: "asc" }, include: { children: true, progress: { where: { studentId: req.user!.id } } } },
      resources: { orderBy: { uploadedAt: "desc" } },
      studyPlans: { select: { id: true, name: true, status: true } },
    },
  });
  if (!subject) return res.status(404).json({ error: "Subject not found" });
  const [withProgress] = await attachSubjectProgress([subject], req.user!.id);
  return res.json(withProgress);
});

router.patch("/:id", async (req, res) => {
  const parsed = updateSubjectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid subject data", details: parsed.error.flatten() });
  if (!(await ownedSubject(req.params.id, req.user!.id))) return res.status(404).json({ error: "Subject not found" });
  return res.json(await prisma.subject.update({ where: { id: req.params.id }, data: parsed.data }));
});

router.post("/:id/archive", async (req, res) => {
  if (!(await ownedSubject(req.params.id, req.user!.id))) return res.status(404).json({ error: "Subject not found" });
  return res.json(await prisma.subject.update({ where: { id: req.params.id }, data: { archivedAt: new Date() } }));
});

router.delete("/:id", async (req, res) => {
  if (!(await ownedSubject(req.params.id, req.user!.id, true))) return res.status(404).json({ error: "Subject not found" });
  await prisma.subject.delete({ where: { id: req.params.id } });
  return res.json({ success: true });
});

router.post("/:subjectId/topics", async (req, res) => {
  const parsed = topicSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid topic data", details: parsed.error.flatten() });
  if (!(await ownedSubject(req.params.subjectId, req.user!.id))) return res.status(404).json({ error: "Subject not found" });
  if (parsed.data.parentTopicId && !(await prisma.topic.findFirst({ where: { id: parsed.data.parentTopicId, subjectId: req.params.subjectId } }))) {
    return res.status(400).json({ error: "Parent topic not found" });
  }
  const last = await prisma.topic.findFirst({ where: { subjectId: req.params.subjectId }, orderBy: { learningOrder: "desc" }, select: { learningOrder: true } });
  const topic = await prisma.topic.create({ data: { ...parsed.data, subjectId: req.params.subjectId, learningOrder: parsed.data.learningOrder ?? (last?.learningOrder ?? -1) + 1 } });
  return res.status(201).json(topic);
});

router.get("/:subjectId/topics", async (req, res) => {
  if (!(await ownedSubject(req.params.subjectId, req.user!.id))) return res.status(404).json({ error: "Subject not found" });
  return res.json(await prisma.topic.findMany({
    where: { subjectId: req.params.subjectId, parentTopicId: null },
    include: { children: { include: { children: true }, orderBy: { learningOrder: "asc" } }, progress: { where: { studentId: req.user!.id } } },
    orderBy: { learningOrder: "asc" },
  }));
});

router.get("/:subjectId/topics/:topicId", async (req, res) => {
  const topic = await prisma.topic.findFirst({
    where: { id: req.params.topicId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id, archivedAt: null } },
    include: { children: true, progress: { where: { studentId: req.user!.id } }, resources: true },
  });
  if (!topic) return res.status(404).json({ error: "Topic not found" });
  return res.json(topic);
});

router.patch("/:subjectId/topics/:topicId", async (req, res) => {
  const parsed = updateTopicSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid topic data", details: parsed.error.flatten() });
  const topic = await prisma.topic.findFirst({ where: { id: req.params.topicId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id, archivedAt: null } } });
  if (!topic) return res.status(404).json({ error: "Topic not found" });
  if (parsed.data.parentTopicId === topic.id) return res.status(400).json({ error: "A topic cannot be its own parent" });
  if (parsed.data.parentTopicId && !(await prisma.topic.findFirst({ where: { id: parsed.data.parentTopicId, subjectId: req.params.subjectId } }))) {
    return res.status(400).json({ error: "Parent topic not found" });
  }
  return res.json(await prisma.topic.update({ where: { id: topic.id }, data: parsed.data }));
});

router.delete("/:subjectId/topics/:topicId", async (req, res) => {
  const topic = await prisma.topic.findFirst({ where: { id: req.params.topicId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } } });
  if (!topic) return res.status(404).json({ error: "Topic not found" });
  await prisma.topic.delete({ where: { id: topic.id } });
  return res.json({ success: true });
});

router.post("/:subjectId/topics/reorder", async (req, res) => {
  const parsed = reorderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid topic orders", details: parsed.error.flatten() });
  const ids = parsed.data.topicOrders.map((item) => item.id);
  const owned = await prisma.topic.findMany({ where: { id: { in: ids }, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } }, select: { id: true } });
  if (owned.length !== ids.length) return res.status(400).json({ error: "One or more topics not found or not owned" });
  await prisma.$transaction(parsed.data.topicOrders.map((item) => prisma.topic.update({ where: { id: item.id }, data: { learningOrder: item.learningOrder } })));
  return res.json({ success: true });
});

router.get("/:subjectId/progress", async (req, res) => {
  if (!(await ownedSubject(req.params.subjectId, req.user!.id))) return res.status(404).json({ error: "Subject not found" });
  return res.json(await prisma.topicProgress.findMany({ where: { studentId: req.user!.id, topic: { subjectId: req.params.subjectId } }, include: { topic: true }, orderBy: { updatedAt: "desc" } }));
});

router.post("/:subjectId/resources", async (req, res) => {
  const parsed = resourceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid resource data", details: parsed.error.flatten() });
  if (!(await ownedSubject(req.params.subjectId, req.user!.id))) return res.status(404).json({ error: "Subject not found" });
  return res.status(201).json(await prisma.subjectResource.create({ data: { ...parsed.data, subjectId: req.params.subjectId, uploadedBy: req.user!.id } }));
});

router.get("/:subjectId/resources", async (req, res) => {
  if (!(await ownedSubject(req.params.subjectId, req.user!.id))) return res.status(404).json({ error: "Subject not found" });
  return res.json(await prisma.subjectResource.findMany({ where: { subjectId: req.params.subjectId }, orderBy: { uploadedAt: "desc" } }));
});

router.delete("/:subjectId/resources/:resourceId", async (req, res) => {
  const resource = await prisma.subjectResource.findFirst({ where: { id: req.params.resourceId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } } });
  if (!resource) return res.status(404).json({ error: "Resource not found" });
  await prisma.subjectResource.delete({ where: { id: resource.id } });
  return res.json({ success: true });
});

export default router;
