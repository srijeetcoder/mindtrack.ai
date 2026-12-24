import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { generateStudyPlan, serializeStudyPlan, dailySessionMinutes, validateRescheduleDate, calendarDateToUtc, dateOnly } from "../services/studyPlan.js";
import { add_ai_memory, recall_ai_context } from "../services/memory.js";

async function safeMemoryContext(userId: string, cue: string): Promise<string> {
  try { return await recall_ai_context(userId, null, cue); } catch { return ""; }
}

async function writePlanMemory(userId: string, subjectName: string, output: Awaited<ReturnType<typeof generateStudyPlan>>): Promise<void> {
  try {
    await add_ai_memory(
      userId,
      null,
      `Study plan generated: ${output.title}`,
      `Subject: ${subjectName}. Exam: ${output.examDate}. Sessions: ${output.sessions.length}. Topics: ${[...new Set(output.sessions.map((session) => session.topic))].join(", ")}`,
      { channel: "study-plan", task: "study_plan", provider: output.aiProvider, model: output.aiModel },
    );
  } catch {
    // Plan is persisted in Prisma; Geniffy write-back is fail-soft.
  }
}

const router = Router();
router.use(requireAuth, requireRole("STUDENT"));

const generateSchema = z.object({
  subjectId: z.string().cuid(),
  examDate: z.coerce.date(),
  topics: z.array(z.string().trim().min(1)).min(1).max(50),
  dailyHours: z.number().positive().max(16).default(2),
  notes: z.string().max(3000).optional(),
}).superRefine((value, ctx) => {
  if (value.examDate <= new Date()) ctx.addIssue({ code: "custom", path: ["examDate"], message: "Exam date must be in the future" });
});

router.post("/generate", async (req, res) => {
  const parsed = generateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid study plan details", details: parsed.error.flatten() });
  const subject = await prisma.subject.findFirst({ where: { id: parsed.data.subjectId, studentId: req.user!.id, archivedAt: null }, include: { topics: true } });
  if (!subject) return res.status(404).json({ error: "Subject not found" });
  try {
    const memoryContext = await safeMemoryContext(req.user!.id, subject.name);
    const output = await generateStudyPlan({ ...parsed.data, subjectName: subject.name, academicLevel: subject.academicLevel, memoryContext });
    const plan = await prisma.studyPlan.create({
      data: {
        studentId: req.user!.id, subjectId: subject.id, name: output.title, examDate: parsed.data.examDate,
        targetDate: parsed.data.examDate, preparationStartDate: calendarDateToUtc(output.preparationStartDate), topicsText: parsed.data.topics.join(", "),
        dailyHours: parsed.data.dailyHours, notes: parsed.data.notes, preferredLang: subject.preferredLang,
        sessions: { create: output.sessions.map((session) => ({ sessionDate: new Date(`${session.date}T12:00:00.000Z`), title: session.title, topic: session.topic, objectives: JSON.stringify(session.objectives), durationMinutes: session.durationMinutes, sessionType: session.sessionType, instructions: session.instructions, activities: JSON.stringify(session.activities) })) },
      },
      include: { subject: true, sessions: { orderBy: { sessionDate: "asc" } } },
    });
    void writePlanMemory(req.user!.id, subject.name, output);
    res.status(201).json(plan);
  } catch (error) {
    console.warn("[study-plan] generation failed:", error instanceof Error ? error.name : "unknown"); res.status(502).json({ error: "Study plan generation failed. Please retry." });
  }
});

router.get("/", async (req, res) => {
  res.json(await prisma.studyPlan.findMany({ where: { studentId: req.user!.id }, include: { subject: true, sessions: { orderBy: { sessionDate: "asc" } } }, orderBy: { updatedAt: "desc" } }));
});

router.get("/:id", async (req, res) => {
  const plan = await serializeStudyPlan(req.params.id, req.user!.id);
  if (!plan) return res.status(404).json({ error: "Study plan not found" });
  res.json(plan);
});

router.post("/:id/regenerate", async (req, res) => {
  const plan = await prisma.studyPlan.findFirst({ where: { id: req.params.id, studentId: req.user!.id }, include: { subject: true, sessions: true } });
  if (!plan || !plan.examDate) return res.status(404).json({ error: "Study plan not found" });
  const outstanding = (plan.topicsText ?? "").split(",").map((topic) => topic.trim()).filter(Boolean);
  try {
    const memoryContext = await safeMemoryContext(req.user!.id, plan.subject.name);
    const output = await generateStudyPlan({ subjectName: plan.subject.name, academicLevel: plan.subject.academicLevel, examDate: plan.examDate, topics: outstanding, dailyHours: plan.dailyHours ?? 2, notes: plan.notes ?? undefined, memoryContext });
    await prisma.$transaction(async (tx) => {
      const current = await tx.studyPlan.findFirst({ where: { id: plan.id, studentId: req.user!.id }, include: { sessions: true } });
      if (!current) throw new Error("Study plan was removed during regeneration");
      const keyFor = (session: { sessionDate: Date | string; topic: string; title: string }) => `${session.sessionDate instanceof Date ? session.sessionDate.toISOString().slice(0, 10) : session.sessionDate.slice(0, 10)}|${session.topic.toLowerCase()}|${session.title.toLowerCase()}`;
      const outputKeys = new Set(output.sessions.map((session) => `${session.date}|${session.topic.toLowerCase()}|${session.title.toLowerCase()}`));
      const existingKeys = new Set(current.sessions.map(keyFor));
      const additions = output.sessions.filter((session) => {
        const key = `${session.date}|${session.topic.toLowerCase()}|${session.title.toLowerCase()}`;
        return !existingKeys.has(key);
      });
      const obsoletePending = current.sessions.filter((session) => session.status !== "COMPLETED" && !outputKeys.has(keyFor(session)));
      const retained = current.sessions.filter((session) => !obsoletePending.some((obsolete) => obsolete.id === session.id));
      if (obsoletePending.length) await tx.studySession.deleteMany({ where: { id: { in: obsoletePending.map((session) => session.id) } } });
      const totals = dailySessionMinutes([...retained, ...additions.map((session) => ({ sessionDate: session.date, durationMinutes: session.durationMinutes }))]);
      for (const minutes of totals.values()) if (minutes > (current.dailyHours ?? 2) * 60) throw new Error("Regenerated plan exceeds the daily study-hours limit");
      await tx.studySession.createMany({ data: additions.map((session) => ({ studyPlanId: current.id, sessionDate: calendarDateToUtc(session.date), title: session.title, topic: session.topic, objectives: JSON.stringify(session.objectives), durationMinutes: session.durationMinutes, sessionType: session.sessionType, instructions: session.instructions, activities: JSON.stringify(session.activities) })) });
    });
    void writePlanMemory(req.user!.id, plan.subject.name, output);
    res.json(await serializeStudyPlan(plan.id, req.user!.id));
  } catch (error) { console.warn("[study-plan] regeneration failed:", error instanceof Error ? error.name : "unknown"); res.status(502).json({ error: "Study plan regeneration failed. Please retry." }); }
});

router.patch("/:id/sessions/:sessionId", async (req, res) => {
  const body = z.object({ status: z.enum(["PENDING", "COMPLETED", "MISSED"]).optional(), sessionDate: z.coerce.date().optional() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Invalid session update" });
  const session = await prisma.studySession.findFirst({ where: { id: req.params.sessionId, studyPlanId: req.params.id, studyPlan: { studentId: req.user!.id } } });
  if (!session) return res.status(404).json({ error: "Session not found" });
  const plan = await prisma.studyPlan.findUnique({ where: { id: session.studyPlanId }, select: { examDate: true, dailyHours: true } });
  if (body.data.sessionDate && plan?.examDate) {
    try { validateRescheduleDate(body.data.sessionDate, new Date(), plan.examDate); }
    catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : "Invalid session date" }); }
    const siblings = await prisma.studySession.findMany({ where: { studyPlanId: session.studyPlanId, id: { not: session.id }, sessionDate: { gte: new Date(`${body.data.sessionDate.toISOString().slice(0, 10)}T00:00:00.000Z`), lt: new Date(`${body.data.sessionDate.toISOString().slice(0, 10)}T23:59:59.999Z`) } }, select: { sessionDate: true, durationMinutes: true } });
    if (dailySessionMinutes([...siblings, { sessionDate: body.data.sessionDate, durationMinutes: session.durationMinutes }]).get(body.data.sessionDate.toISOString().slice(0, 10))! > (plan.dailyHours ?? 2) * 60) return res.status(400).json({ error: "Rescheduling exceeds the daily study-hours limit" });
  }
  const normalizedSessionDate = body.data.sessionDate ? calendarDateToUtc(dateOnly(body.data.sessionDate)) : undefined;
  const updated = await prisma.studySession.update({ where: { id: session.id }, data: { ...body.data, ...(normalizedSessionDate ? { sessionDate: normalizedSessionDate } : {}), completedAt: body.data.status === "COMPLETED" ? new Date() : body.data.status ? null : undefined, rescheduledFrom: body.data.sessionDate ? session.sessionDate : undefined } });
  res.json(updated);
});

export default router;
