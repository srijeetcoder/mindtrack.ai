import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { executeForgetMe } from "../services/erasure.js";
import { forget, parseMemoryProvenance, recall } from "../services/memory.js";
import { getStudentDashboard, retryAttemptMemory, TutorError } from "../services/tutor.js";
import { translateTextsWithStatus } from "../services/translation.js";
import { isJudgeDemoEmail } from "../services/judgeDemo.js";

const router = Router();

router.use(requireAuth, requireRole("STUDENT"));

const inspectQuerySchema = z.object({
  q: z.string().trim().min(1).max(300).optional().default("What do you remember?"),
});

const memoryIdParamSchema = z.coerce.number().int().positive();
const attemptIdParamSchema = z.string().trim().min(1);

router.get("/", async (req, res) => {
  const parsed = inspectQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters" });
    return;
  }

  try {
    const language = req.query.language === "bn" ? "bn" : "en";
    // Fail-soft: a fresh student may have no Geniffy space yet, or Geniffy
    // may be unavailable locally (missing key / network). Never 502 the
    // whole page — return local learning status with an explicit status.
    const [recallResult, dashboardResult] = await Promise.allSettled([
      recall(req.user!.id, parsed.data.q, "inspect"),
      getStudentDashboard(req.user!.id, language),
    ]);
    const sanitize = (err: unknown) =>
      (err instanceof Error ? `${err.name}: ${err.message}` : "unknown error")
        .replace(/[A-Za-z0-9_-]{24,}/g, "[redacted]").slice(0, 300);
    let memoryStatus: "ok" | "empty" | "unavailable" = "ok";
    if (recallResult.status === "rejected") {
      memoryStatus = "unavailable";
      console.warn("[memory] Geniffy inspect unavailable for student space:", sanitize(recallResult.reason));
    }
    if (dashboardResult.status === "rejected") {
      console.warn("[memory] local dashboard unavailable:", sanitize(dashboardResult.reason));
    }
    const result = recallResult.status === "fulfilled"
      ? recallResult.value
      : { context: "", memories: [] };
    if (memoryStatus === "ok" && result.memories.length === 0) memoryStatus = "empty";
    const dashboard = dashboardResult.status === "fulfilled"
      ? dashboardResult.value
      : { misconceptions: [], timeline: [], translation: { status: "unavailable" as const, failedKeys: [] as string[] } };
    const outcome = await translateTextsWithStatus([
      { key: "context", recordKey: `memory-context:${req.user!.id}`, text: result.context },
      ...result.memories.map((memory) => ({
        key: `memory:${memory.id}`,
        recordKey: `memory:${memory.id}`,
        text: memory.text ?? "",
      })),
    ], language);
    const failedKeys = [...new Set([...dashboard.translation.failedKeys, ...outcome.failedKeys])];
    const translationStatus = language !== "bn"
      ? "not_needed"
      : failedKeys.length === 0
        ? "complete"
        : outcome.status === "unavailable" && dashboard.translation.status === "unavailable"
          ? "unavailable"
          : "partial";
    res.json({
      context: outcome.texts.get("context") ?? result.context,
      originalContext: result.context,
      memories: result.memories.map((memory) => ({
        ...memory,
        text: outcome.texts.get(`memory:${memory.id}`) ?? memory.text,
        originalText: memory.text,
        provenance: parseMemoryProvenance(memory.text ?? ""),
      })),
      memoryStatus,
      currentLearningStatus: dashboard.misconceptions,
      learningTimeline: dashboard.timeline,
      translation: {
        status: translationStatus,
        failedKeys,
      },
    });
  } catch (err) {
    console.warn("[memory] inspect failed:", err instanceof Error ? err.name : "unknown");
    res.status(502).json({ error: "Failed to retrieve memories" });
  }
});

// Registered before /:id so "forget-me" is not parsed as an integer memory ID.
router.delete("/forget-me", async (req, res) => {
  if (isJudgeDemoEmail(req.user!.email)) {
    res.status(403).json({ error: "Forget Me is disabled for the Judge Demo account." });
    return;
  }
  try {
    const result = await executeForgetMe(prisma, req.user!.id);
    res.json(result);
  } catch (err) {
    console.warn("[memory] forget-me failed:", err instanceof Error ? err.name : "unknown");
    res.status(502).json({ error: "Forget me erasure failed" });
  }
});

router.delete("/:id", async (req, res) => {
  if (isJudgeDemoEmail(req.user!.email)) {
    res.status(403).json({ error: "Memory deletion is disabled for the Judge Demo account." });
    return;
  }
  const parsedId = memoryIdParamSchema.safeParse(req.params.id);
  if (!parsedId.success) {
    res.status(400).json({ error: "Memory ID must be a positive integer" });
    return;
  }

  try {
    await forget(req.user!.id, { memoryId: parsedId.data });
    res.json({ deleted: true, memoryId: parsedId.data });
  } catch (err) {
    console.warn("[memory] delete failed:", err instanceof Error ? err.name : "unknown");
    res.status(502).json({ error: "Failed to delete memory" });
  }
});

router.post("/sync/:attemptId", async (req, res) => {
  const parsedId = attemptIdParamSchema.safeParse(req.params.attemptId);
  if (!parsedId.success) {
    res.status(400).json({ error: "Attempt ID is required" });
    return;
  }
  try {
    res.json(await retryAttemptMemory(req.user!.id, parsedId.data));
  } catch (err) {
    if (err instanceof TutorError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    console.warn("[memory] sync failed:", err instanceof Error ? err.name : "unknown");
    res.status(502).json({ error: "Failed to synchronize attempt memory" });
  }
});

export default router;
