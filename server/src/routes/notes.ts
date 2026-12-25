import { Router } from "express";
import { z } from "zod";
import { createHash } from "node:crypto";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { getAIProvider } from "../services/ai.js";
import { add_ai_memory, add_note_memory, recall_ai_context } from "../services/memory.js";

const router = Router();
router.use(requireAuth);
const lang = z.enum(["en", "bn"]).optional().default("en");
const image = {
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]).optional(),
  imageBase64: z.string().min(100).max(4_200_000).regex(/^[A-Za-z0-9+/=]+$/).optional(),
};
const createSchema = z.object({
  title: z.string().trim().min(1).max(160),
  text: z.string().trim().min(20).max(30000).optional(),
  batchId: z.string().cuid().nullable().optional(),
  language: lang, ...image,
}).refine((v) => Boolean(v.text) !== Boolean(v.imageBase64), { message: "Provide text or one image" });

const parseArr = (s: string): string[] => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
function present<T extends { keyConcepts: string; commonTraps: string; practiceQuestions: string; solutionSteps: string }>(n: T) {
  return { ...n, keyConcepts: parseArr(n.keyConcepts), commonTraps: parseArr(n.commonTraps), practiceQuestions: parseArr(n.practiceQuestions), solutionSteps: parseArr(n.solutionSteps) };
}
async function canAccessBatch(userId: string, batchId: string) {
  const batch = await prisma.batch.findUnique({ where: { id: batchId }, select: { teacherId: true } });
  if (!batch) return false;
  if (batch.teacherId === userId) return true;
  return Boolean(await prisma.enrollment.findUnique({ where: { studentId_batchId: { studentId: userId, batchId } } }));
}
async function safeMemoryContext(userId: string, batchId: string | null, cue: string): Promise<string> {
  try { return await recall_ai_context(userId, batchId, cue); } catch { return ""; }
}

async function writeFlashcardMemory(
  userId: string,
  topic: string,
  source: string,
  cards: Array<{ front: string; topic: string; aiProvider?: string; aiModel?: string }>,
): Promise<void> {
  try {
    await add_ai_memory(
      userId,
      null,
      `Flashcards generated: ${topic}`,
      `Source: ${source}. Cards: ${cards.map((card) => `${card.topic}: ${card.front}`).join("; ")}`,
      { channel: "flashcards", task: "flashcards", provider: cards[0]?.aiProvider, model: cards[0]?.aiModel },
    );
  } catch {
    // Flashcards are already persisted; Geniffy write-back is fail-soft.
  }
}

async function visibleNote(userId: string, id: string) {
  const note = await prisma.note.findUnique({ where: { id } });
  if (!note) return null;
  if (note.ownerId === userId) return note;
  if (note.batchId && await canAccessBatch(userId, note.batchId)) return note;
  return null;
}

router.post("/", async (req, res) => {
  if (req.body?.mimeType === "application/pdf") {
    res.status(400).json({ error: "PDF notes are not supported yet. Upload .txt/.md text or a photo of the page." }); return;
  }
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Add a title and notes text (20+ characters) or a JPEG/PNG/WebP photo under 3 MB." }); return; }
  const { title, text, batchId, language, mimeType, imageBase64 } = parsed.data;
  if (batchId && !(await canAccessBatch(req.user!.id, batchId))) { res.status(403).json({ error: "You are not in that batch." }); return; }
  // Content-hash dedupe: identical re-upload returns cached analysis, zero AI calls.
  const hash = createHash("sha256").update(text ?? imageBase64!).digest("hex");
  const existing = await prisma.note.findUnique({ where: { ownerId_contentHash: { ownerId: req.user!.id, contentHash: hash } } });
  if (existing) { res.json({ note: present(existing), cached: true }); return; }
  const ai = getAIProvider();
  if (!ai.analyzeNotes) { res.status(502).json({ error: "Notes analysis is unavailable right now." }); return; }
  let analysis;
  const memoryContext = await safeMemoryContext(req.user!.id, batchId ?? null, title);
  try { analysis = await ai.analyzeNotes({ text, mimeType, imageBase64, language, memoryContext }); }
  catch { res.status(502).json({ error: "Could not analyze those notes. Try clearer text or photo." }); return; }
  const contentText = text ?? analysis.extractedText ?? "";
  const note = await prisma.note.create({ data: {
    ownerId: req.user!.id, batchId: batchId ?? null, title,
    sourceType: imageBase64 ? "IMAGE" : "TEXT", contentText, contentHash: hash,
    summary: analysis.summary, keyConcepts: JSON.stringify(analysis.keyConcepts),
    commonTraps: JSON.stringify(analysis.commonTraps), practiceQuestions: JSON.stringify(analysis.practiceQuestions),
    extractedQuestion: analysis.extractedQuestion, hint: analysis.hint,
    solutionSteps: JSON.stringify(analysis.solutionSteps), geniffyStatus: "pending",
  } });
  // Geniffy grounding fail-soft: note survives memory outage.
  let geniffyStatus = "synced";
  try {
    await add_note_memory(
      req.user!.id,
      batchId ?? null,
      title,
      `${analysis.summary}\nConcepts: ${analysis.keyConcepts.join(", ")}\nTraps: ${analysis.commonTraps.join("; ")}\nPractice: ${analysis.practiceQuestions.join("; ")}`,
      { task: imageBase64 ? "notes_image" : "notes_text", provider: analysis.aiProvider, model: analysis.aiModel },
    );
  }
  catch { geniffyStatus = "unavailable"; }
  const saved = await prisma.note.update({ where: { id: note.id }, data: { geniffyStatus } });
  res.status(201).json({ note: present(saved), cached: false });
});

router.get("/", async (req, res) => {
  const enrollments = await prisma.enrollment.findMany({ where: { studentId: req.user!.id }, select: { batchId: true } });
  const taught = await prisma.batch.findMany({ where: { teacherId: req.user!.id }, select: { id: true } });
  const batchIds = [...enrollments.map((e) => e.batchId), ...taught.map((b) => b.id)];
  const notes = await prisma.note.findMany({
    where: { OR: [{ ownerId: req.user!.id }, { batchId: { in: batchIds } }] },
    orderBy: { createdAt: "desc" }, take: 50,
  });
  res.json({ notes: notes.map(present) });
});

router.patch("/:id", async (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  if (!title || title.length > 160) { res.status(400).json({ error: "Add a note title up to 160 characters." }); return; }
  const note = await prisma.note.findFirst({ where: { id: req.params.id, ownerId: req.user!.id } });
  if (!note) { res.status(404).json({ error: "Note not found" }); return; }
  const saved = await prisma.note.update({ where: { id: note.id }, data: { title } });
  res.json({ note: present(saved) });
});

router.delete("/:id", async (req, res) => {
  const note = await prisma.note.findFirst({ where: { id: req.params.id, ownerId: req.user!.id } });
  if (!note) { res.status(404).json({ error: "Note not found" }); return; }
  await prisma.note.delete({ where: { id: note.id } });
  res.json({ ok: true });
});

router.post("/:id/flashcards", async (req, res) => {
  const note = await visibleNote(req.user!.id, req.params.id);
  if (!note) { res.status(404).json({ error: "Note not found" }); return; }
  const existing = await prisma.flashcard.findMany({ where: { ownerId: req.user!.id, noteId: note.id }, orderBy: { createdAt: "asc" } });
  if (existing.length) { res.json({ flashcards: existing, cached: true }); return; }
  const ai = getAIProvider();
  if (!ai.generateFlashcards) { res.status(502).json({ error: "Flashcards unavailable right now." }); return; }
  const memoryContext = await safeMemoryContext(req.user!.id, note.batchId, note.title);
  let cards;
  try {
    cards = await ai.generateFlashcards({
      sourceText: `${note.summary}\n${note.contentText}`.slice(0, 12000),
      topic: note.title, count: 8, language: req.body?.language === "bn" ? "bn" : "en", memoryContext,
    });
  } catch { res.status(502).json({ error: "Could not generate flashcards right now. Please retry." }); return; }
  const created = await prisma.$transaction(cards.map((c) => prisma.flashcard.create({
    data: { ownerId: req.user!.id, noteId: note.id, front: c.front, back: c.back, topic: c.topic || note.title, source: "note" },
  })));
  void writeFlashcardMemory(req.user!.id, note.title, "note", cards);
  res.status(201).json({ flashcards: created, cached: false, aiProvider: cards[0]?.aiProvider, aiModel: cards[0]?.aiModel });
});

// Flashcards
router.get("/flashcards/list", async (req, res) => {
  const dueOnly = req.query.due === "1";
  const flashcards = await prisma.flashcard.findMany({
    where: { ownerId: req.user!.id, ...(dueOnly ? { dueAt: { lte: new Date() } } : {}) },
    orderBy: { dueAt: "asc" }, take: 200,
  });
  res.json({ flashcards });
});

const genSchema = z.object({
  source: z.enum(["topic", "misconceptions"]),
  topic: z.string().trim().min(1).max(160).optional(), language: lang,
});
router.post("/flashcards/generate", async (req, res) => {
  const parsed = genSchema.safeParse(req.body);
  if (!parsed.success || (parsed.data.source === "topic" && !parsed.data.topic)) {
    res.status(400).json({ error: "Choose a topic or your misconceptions." }); return;
  }
  let sourceText = parsed.data.topic ?? "";
  let topic = parsed.data.topic ?? "My misconceptions";
  if (parsed.data.source === "misconceptions") {
    const records = await prisma.misconceptionRecord.findMany({
      where: { studentId: req.user!.id, status: { in: ["ACTIVE", "REINFORCING"] } },
      orderBy: { lastSeenAt: "desc" }, take: 8,
    });
    if (!records.length) { res.status(400).json({ error: "No active misconceptions yet. Answer tutor questions first." }); return; }
    sourceText = records.map((r) => `${r.topic}: ${r.description}`).join("\n");
    topic = records[0].topic;
  }
  const ai = getAIProvider();
  if (!ai.generateFlashcards) { res.status(502).json({ error: "Flashcards unavailable right now." }); return; }
  const memoryContext = await safeMemoryContext(req.user!.id, null, topic);
  let cards;
  try {
    cards = await ai.generateFlashcards({ sourceText, topic, count: 8, language: parsed.data.language, memoryContext });
  } catch { res.status(502).json({ error: "Could not generate flashcards right now. Please retry." }); return; }
  const created = await prisma.$transaction(cards.map((c) => prisma.flashcard.create({
    data: { ownerId: req.user!.id, front: c.front, back: c.back, topic: c.topic || topic, source: parsed.data.source },
  })));
  void writeFlashcardMemory(req.user!.id, topic, parsed.data.source, cards);
  res.status(201).json({ flashcards: created, aiProvider: cards[0]?.aiProvider, aiModel: cards[0]?.aiModel });
});

router.patch("/flashcards/:id/review", async (req, res) => {
  const result = req.body?.result;
  if (result !== "know" && result !== "learning") { res.status(400).json({ error: "result must be know or learning" }); return; }
  const card = await prisma.flashcard.findFirst({ where: { id: req.params.id, ownerId: req.user!.id } });
  if (!card) { res.status(404).json({ error: "Flashcard not found" }); return; }
  // Spaced schedule: know -> 1,3,7,14,30d ladder; learning -> tomorrow + lapse.
  const ladder = [1, 3, 7, 14, 30];
  const intervalDays = result === "know"
    ? ladder[Math.min(ladder.indexOf(card.intervalDays) + 1, ladder.length - 1)] ?? 1
    : 1;
  const dueAt = new Date(Date.now() + intervalDays * 86400000);
  const updated = await prisma.flashcard.update({
    where: { id: card.id },
    data: { intervalDays, dueAt, reviews: { increment: 1 }, lapses: result === "learning" ? { increment: 1 } : card.lapses, lastReviewedAt: new Date() },
  });
  // Shared-memory write-back for meaningful review signals only, so routine
  // reviews do not spam Geniffy. Fire-and-forget: review latency stays local.
  if (result === "learning" || intervalDays >= 7) {
    void add_ai_memory(
      req.user!.id,
      null,
      `Flashcard review: ${updated.topic}`,
      `Result: ${result}. Next interval: ${intervalDays} day(s). Card: ${updated.front}`,
      { channel: "flashcard-review", task: "flashcards" },
    ).catch(() => {});
  }
  res.json({ flashcard: updated });
});

export default router;
