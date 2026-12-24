import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  TutorError,
  getNextQuestion,
  getMistakeReplay,
  getStudentDashboard,
  submitAttempt,
  getRevisionQueue,
  getProgressReport,
  createPhotoQuestion,
} from "../services/tutor.js";
import { submitTeachBack } from "../services/teachBack.js";
import { isJudgeDemoEmail } from "../services/judgeDemo.js";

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

router.get("/progress-report", async (req,res)=>{try{res.json(await getProgressReport(req.user!.id))}catch{res.status(400).json({error:"Failed to load progress report"})}});
router.get("/revision-queue", async (req,res)=>{try{res.json(await getRevisionQueue(req.user!.id))}catch{res.status(400).json({error:"Failed to load revision queue"})}});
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
        sandbox: isJudgeDemoEmail(req.user!.email),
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
    const result = await submitAttempt(req.user!.id, {...parsed.data, sandbox: isJudgeDemoEmail(req.user!.email)});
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
    const result = await submitTeachBack(req.user!.id, {...parsed.data, sandbox: isJudgeDemoEmail(req.user!.email)});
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


const photoSchema=z.object({subjectId:z.string().cuid(),topicId:z.string().cuid(),mimeType:z.enum(["image/jpeg","image/png","image/webp"]),imageBase64:z.string().min(100).max(4_200_000).regex(/^[A-Za-z0-9+/=]+$/),language:z.enum(["en","bn"]).optional().default("en")});
router.post("/extract-question",async(req,res)=>{
 const parsed=photoSchema.safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:"Invalid image upload. Use a JPEG, PNG or WebP photo under 3 MB."});return}
 try{res.status(201).json(await createPhotoQuestion(req.user!.id,{...parsed.data,sandbox:isJudgeDemoEmail(req.user!.email)}))}
 catch(err){if(err instanceof TutorError){res.status(err.statusCode).json({error:err.message});return}res.status(502).json({error:"Could not read a question from that photo. Try a clearer image."})}
});
export default router;
