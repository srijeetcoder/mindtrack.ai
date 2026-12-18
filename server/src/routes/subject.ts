import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { prisma } from "../db.js";

const router = Router();

router.use(requireAuth, requireRole("STUDENT"));

// Validation schemas
const createSubjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  academicLevel: z.string().max(100).optional(),
  preferredLang: z.enum(["en", "bn"]).optional().default("en"),
  learningGoal: z.string().max(2000).optional(),
  batchId: z.string().cuid().optional(),
});

const updateSubjectSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  academicLevel: z.string().max(100).optional(),
  preferredLang: z.enum(["en", "bn"]).optional(),
  learningGoal: z.string().max(2000).optional(),
  visibility: z.enum(["PRIVATE", "SHARED", "PUBLIC"]).optional(),
});

const createTopicSchema = z.object({
  parentTopicId: z.string().cuid().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  difficulty: z.string().max(50).optional(),
  keyConcepts: z.string().optional(),
  prerequisites: z.string().optional(),
  learningObjectives: z.string().optional(),
  estimatedMinutes: z.number().int().positive().optional(),
  learningOrder: z.number().int().nonnegative().optional(),
});

const updateTopicSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  difficulty: z.string().max(50).optional(),
  keyConcepts: z.string().optional(),
  prerequisites: z.string().optional(),
  learningObjectives: z.string().optional(),
  estimatedMinutes: z.number().int().positive().optional(),
  learningOrder: z.number().int().nonnegative().optional(),
  status: z.enum(["NOT_STARTED", "IN_PROGRESS", "NEEDS_REVISION", "COMPLETED", "MASTERED"]).optional(),
  parentTopicId: z.string().cuid().nullable().optional(),
  learningOrder: z.number().int().nonnegative().optional(),
  estimatedMinutes: z.number().int().positive().optional(),
  difficulty: z.string().max(50).optional(),
  keyConcepts: z.string().optional(),
  prerequisites: z.string().optional(),
  learningObjectives: z.string().optional(),
});

const createResourceSchema = z.object({
  type: z.enum(["PDF", "DOCX", "TXT", "NOTE", "LINK"]),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  fileUrl: z.string().url().optional(),
  content: z.string().optional(),
  originalFilename: z.string().optional(),
  fileSize: z.number().int().positive().optional(),
  mimeType: z.string().optional(),
});

const updateSubjectSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  academicLevel: z.string().max(100).optional(),
  preferredLang: z.enum(["en", "bn"]).optional(),
  learningGoal: z.string().max(2000).optional(),
  visibility: z.enum(["PRIVATE", "SHARED", "PUBLIC"]).optional(),
});

const router = Router();

router.use(requireAuth, requireRole("STUDENT"));

// Subject CRUD
router.post("/", async (req, res) => {
  const parsed = createSubjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid subject data", details: parsed.error.flatten() });
  }

  const subject = await prisma.subject.create({
    data: {
      ...parsed.data,
      studentId: req.user!.id,
    },
  });

  res.status(201).json(subject);
});

router.get("/", async (req, res) => {
  const subjects = await prisma.subject.findMany({
    where: { studentId: req.user!.id },
    include: {
      _count: { select: { topics: true } },
      studyPlans: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  res.json(subjects);
});

router.get("/:id", async (req, res) => {
  const subject = await prisma.subject.findFirst({
    where: { id: req.params.id, studentId: req.user!.id },
    include: {
      topics: {
        include: {
          children: { select: { id: true, title: true, status: true, learningOrder: true } },
          progress: { where: { studentId: req.user!.id }, select: { status: true, masteryLevel: true } },
        },
        resources: true,
        studyPlans: { select: { id: true, name: true, status: true } },
      },
    });
  });

  if (!subject) {
    return res.status(404).json({ error: "Subject not found" });
  }

  res.json(subject);
});

router.patch("/:id", async (req, res) => {
  const parsed = updateSubjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid subject data", details: parsed.error.flatten() });
  }

  const subject = await prisma.subject.findFirst({
    where: { id: req.params.id, studentId: req.user!.id },
  });

  if (!subject) {
    return res.status(404).json({ error: "Subject not found" });
  }

  const updated = await prisma.subject.update({
    where: { id: req.params.id },
    data: parsed.data,
  });

  res.json(updated);
});

router.delete("/:id", async (req, res) => {
  const subject = await prisma.subject.findFirst({
    where: { id: req.params.id, studentId: req.user!.id },
  });

  if (!subject) {
    return res.status(404).json({ error: "Subject not found" });
  }

  await prisma.subject.delete({ where: { id: req.params.id } });
  res.json({ success: true });
});

// Topic CRUD
router.post("/:subjectId/topics", async (req, res) => {
  const parsed = createTopicSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid topic data", details: parsed.error.flatten() });
  }

  const subject = await prisma.subject.findFirst({
    where: { id: req.params.subjectId, studentId: req.user!.id },
  });

  if (!subject) {
    return res.status(404).json({ error: "Subject not found" });
  }

  const maxOrder = await prisma.topic.findFirst({
    where: { subjectId: req.params.subjectId },
    orderBy: { learningOrder: "desc" },
    select: { learningOrder: true },
  });

  const topic = await prisma.topic.create({
    data: {
      ...parsed.data,
      subjectId: req.params.subjectId,
      learningOrder: parsed.data.learningOrder ?? (maxOrder?.learningOrder ?? 0) + 1,
    },
  });

  res.status(201).json(topic);
});

router.get("/:subjectId/topics", async (req, res) => {
  const subject = await prisma.subject.findFirst({
    where: { id: req.params.subjectId, studentId: req.user!.id },
  });

  if (!subject) {
    return res.status(404).json({ error: "Subject not found" });
  }

  const topics = await prisma.topic.findMany({
    where: { subjectId: req.params.subjectId, parentTopicId: null },
    include: {
      children: {
        include: { children: { select: { id: true, title: true, status: true, learningOrder: true } } },
      },
      orderBy: { learningOrder: "asc" },
    });
  });

  res.json(topics);
});

router.get("/:subjectId/topics/:topicId", async (req, res) => {
  const topic = await prisma.topic.findFirst({
    where: {
      id: req.params.topicId,
      subjectId: req.params.subjectId,
      subject: { studentId: req.user!.id },
    },
    include: {
      children: {
        include: { children: true, progress: { where: { studentId: req.user!.id }, select: { status: true, masteryLevel: true } } },
      },
      progress: { where: { studentId: req.user!.id } },
      resources: true,
    },
  });

  if (!topic) {
    return res.status(404).json({ error: "Topic not found" });
  }

  res.json(topic);
});

router.patch("/:subjectId/topics/:topicId", async (req, res) => {
  const parsed = updateTopicSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid topic data", details: parsed.error.flatten() });
  }

  const topic = await prisma.topic.findFirst({
    where: { id: req.params.topicId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } },
  });

  if (!topic) {
    return res.status(404).json({ error: "Topic not found" });
  }

  const data = { ...parsed.data };
  if (data.parentTopicId === "") data.parentTopicId = null;

  const updated = await prisma.topic.update({
    where: { id: req.params.topicId },
    data,
  });

  res.json(updated);
});

router.delete("/:subjectId/topics/:topicId", async (req, res) => {
  const topic = await prisma.topic.findFirst({
    where: { id: req.params.topicId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } },
  });

  if (!topic) {
    return res.status(404).json({ error: "Topic not found" });
  }

  await prisma.topic.delete({ where: { id: req.params.topicId } });
  res.json({ success: true });
});

// Topic ordering
router.post("/:subjectId/topics/reorder", async (req, res) => {
  const { topicOrders } = z.object({
    topicOrders: z.array(z.object({ id: z.string().cuid(), learningOrder: z.number().int().nonnegative() })),
  }).safeParse(req.body);

  if (!topicOrders.success) {
    return res.status(400).json({ error: "Invalid topic orders", details: topicOrders.error.flatten() });
  }

  const topics = await prisma.topic.findMany({
    where: { id: { in: topicOrders.data.topicOrders.map(t => t.id) }, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } },
    select: { id: true },
  );

  if (topics.length !== topicOrders.data.topicOrders.length) {
    return res.status(400).json({ error: "One or more topics not found or not owned" });
  }

  await prisma.$transaction(
    topicOrders.data.topicOrders.map(t =>
      prisma.topic.update({ where: { id: t.id }, data: { learningOrder: t.learningOrder } })
    )
  );

  res.json({ success: true });
});

// Subject Resources
router.post("/:subjectId/resources", async (req, res) => {
  const parsed = createResourceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid resource data", details: parsed.error.flatten() });
  }

  const subject = await prisma.subject.findFirst({
    where: { id: req.params.subjectId, studentId: req.user!.id },
  });

  if (!subject) {
    return res.status(404).json({ error: "Subject not found" });
  }

  const resource = await prisma.subjectResource.create({
    data: {
      ...parsed.data,
      subjectId: req.params.subjectId,
      uploadedBy: req.user!.id,
    },
  });

  res.status(201).json(resource);
});

router.get("/:subjectId/resources", async (req, res) => {
  const subject = await prisma.subject.findFirst({
    where: { id: req.params.subjectId, studentId: req.user!.id },
  });

  if (!subject) {
    return res.status(404).json({ error: "Subject not found" });
  }

  const resources = await prisma.subjectResource.findMany({
    where: { subjectId: req.params.subjectId },
    orderBy: { uploadedAt: "desc" },
  });

  res.json(resources);
});

router.get("/:subjectId/resources/:resourceId", async (req, res) => {
  const resource = await prisma.subjectResource.findFirst({
    where: { id: req.params.resourceId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } },
  });

  if (!resource) {
    return res.status(404).json({ error: "Resource not found" });
  }

  res.json(resource);
});

router.patch("/:subjectId/resources/:resourceId", async (req, res) => {
  const resource = await prisma.subjectResource.findFirst({
    where: { id: req.params.resourceId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } },
  });

  if (!resource) {
    return res.status(404).json({ error: "Resource not found" });
  }

  const updateData = req.body;
  const updated = await prisma.subjectResource.update({
    where: { id: req.params.resourceId },
    data: updateData,
  });

  res.json(updated);
});

router.delete("/:subjectId/resources/:resourceId", async (req, res) => {
  const resource = await prisma.subjectResource.findFirst({
    where: { id: req.params.resourceId, subjectId: req.params.subjectId, subject: { studentId: req.user!.id } },
  });

  if (!resource) {
    return res.status(404).json({ error: "Resource not found" });
  }

  await prisma.subjectResource.delete({ where: { id: req.params.resourceId } });
  res.json({ success: true });
});

export default router;