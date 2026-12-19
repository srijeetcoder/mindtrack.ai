import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  TutorError,
  getNextQuestion,
  getMistakeReplay,
  getStudentDashboard,
  submitAttempt,
} from "../services/tutor.js";
import { submitTeachBack } from "../services/teachBack.js";

const router = Router();

router.use(requireAuth, requireRole("STUDENT"));

router.get("/dashboard", async (req, res) => {
  const language = req.query.language === "bn" ? "bn" : "en";
  try {
    const result = await getStudentDashboard(req.user!.id, language);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load dashboard";
    res.status(400).json({ error: message });
  }
});

const nextQuestionQuerySchema = z.object({
  topic: z.string().trim().min(1).max(100).optional(),
  subjectId: z.string().cuid().optional(),
  topicId: z.string().cuid().optional(),
  language: z.enum(["en", "bn"]).optional().default("en"),
}).refine((value) => Boolean(value.topicId || value.topic), {
  message: "A topic or topicId is required",
});

// Client supplies ONLY questionId, answer, reasoning, and language.
// isTargeted and targetMisconceptionId are never accepted from the client.
const submitBodySchema = z.object({
  questionId: z.string().trim().min(1),
  studentAnswer: z.string().trim().min(1).max(1000),
  studentReasoning: z.string().trim().min(1).max(3000),
  confidence: z.enum(["SURE", "UNSURE", "GUESSING"]).optional(),
  language: z.enum(["en", "bn"]).optional().default("en"),
});

router.get("/replay", async (req, res) => {
  try {
    res.json(await getMistakeReplay(req.user!.id));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load mistake replay";
    res.status(400).json({ error: message });
  }
});

router.get("/next-question", async (req, res) => {
  const parsed = nextQuestionQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters", details: parsed.error.flatten() });
    return;
  }

  try {
    const result = await getNextQuestion(
      req.user!.id,
      {
        topic: parsed.data.topic,
        subjectId: parsed.data.subjectId,
        topicId: parsed.data.topicId,
        language: parsed.data.language,
      }
    );
    res.json(result);
  } catch (err) {
    if (err instanceof TutorError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : "Failed to generate question";
    res.status(400).json({ error: message });
  }
});

router.post("/submit", async (req, res) => {
  const parsed = submitBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid submission payload", details: parsed.error.flatten() });
    return;
  }

  try {
    const result = await submitAttempt(req.user!.id, parsed.data);
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof TutorError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : "Failed to evaluate attempt";
    res.status(400).json({ error: message });
  }
});

const teachBackBodySchema = z.object({
  misconceptionId: z.string().trim().min(1),
  explanation: z.string().trim().min(20).max(3000),
  language: z.enum(["en", "bn"]).optional().default("en"),
});

router.post("/teach-back", async (req, res) => {
  const parsed = teachBackBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid teach-back payload", details: parsed.error.flatten() });
    return;
  }
  try {
    const result = await submitTeachBack(req.user!.id, parsed.data);
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof TutorError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : "Failed to evaluate teach-back";
    res.status(400).json({ error: message });
  }
});

export default router;
