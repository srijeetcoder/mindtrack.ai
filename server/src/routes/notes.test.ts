import { afterAll, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import type { Geniffy } from "geniffy";
import { prisma } from "../db.js";
import authRouter from "./auth.js";
import notesRouter from "./notes.js";
import { _setAIProviderForTest, fallbackProviders, type AIProvider } from "../services/ai.js";
import { _setGeniffyClientForTest } from "../services/memory.js";

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use("/api/auth", authRouter);
app.use("/api/notes", notesRouter);

describe("CP29 notes AI + flashcards + picture", () => {
  const suffix = Date.now();
  const emails = { a: `notes_a_${suffix}@mindtrack.test`, b: `notes_b_${suffix}@mindtrack.test` };
  const password = "Password123!";
  const tok: Record<string, string> = {};
  let noteId = ""; let cardId = "";
  const analyze = vi.fn(async (_input: { memoryContext?: string }) => ({
    summary: "Fractions need common denominators.", keyConcepts: ["LCM"],
    commonTraps: ["Adding denominators"], practiceQuestions: ["1/2+1/3?"],
    extractedText: "1/2 + 1/3", extractedQuestion: "1/2 + 1/3 = ?",
    hint: "Find a common denominator.", solutionSteps: ["LCM is 6", "3/6+2/6=5/6"],
    aiProvider: "cerebras", aiModel: "cerebras-test-model",
  }));
  const generateFlashcards = vi.fn(async ({ count }: { count: number; memoryContext?: string }) =>
    Array.from({ length: count }, (_, i) => ({
      front: `Q${i}`, back: `A${i}`, topic: "Fractions",
      aiProvider: "groq", aiModel: "groq-test-model",
    })));
  const geniffyAdd = vi.fn(async () => ({ id: "src1" }));
  const geniffyBriefing = vi.fn(async () => "Student previously added denominators directly.");
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  afterAll(async () => {
    _setAIProviderForTest(null); _setGeniffyClientForTest(null);
    await prisma.user.deleteMany({ where: { email: { in: Object.values(emails) } } });
    await prisma.$disconnect();
  });

  it("setup + mocked AI/Geniffy", async () => {
    _setAIProviderForTest({
      generateQuestion: vi.fn(), evaluateAttempt: vi.fn(), analyzeNotes: analyze,
      generateFlashcards,
    } as unknown as AIProvider);
    _setGeniffyClientForTest({
      space: () => ({
        briefing: geniffyBriefing,
        context: vi.fn(async () => "Batch context: use LCD."),
        memories: { add: geniffyAdd },
        sources: { wait: vi.fn(async () => ({})) },
      }),
    } as unknown as Geniffy);
    for (const [k, email] of Object.entries(emails)) {
      const res = await request(app).post("/api/auth/register").send({ email, name: k, password });
      expect(res.status).toBe(201); tok[k] = res.body.token;
    }
  });

  it("analyzes text, dedupes by hash with no second AI call, PDF honest 400", async () => {
    const body = { title: "Fractions", text: "Adding fractions needs a common denominator, never add denominators directly." };
    const res = await request(app).post("/api/notes").set(auth(tok.a)).send(body);
    expect(res.status).toBe(201); noteId = res.body.note.id;
    expect(res.body.note.summary).toContain("common denominators");
    expect(res.body.note.geniffyStatus).toBe("synced");
    expect(analyze.mock.calls[0][0].memoryContext).toContain("previously added denominators");
    expect(geniffyAdd).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining("AITask: notes_text | AIProvider: cerebras | AIModel: cerebras-test-model"),
      labels: expect.objectContaining({ channel: "notes-analysis", provider: "cerebras" }),
    }));
    const again = await request(app).post("/api/notes").set(auth(tok.a)).send(body);
    expect(again.body.cached).toBe(true); expect(analyze).toHaveBeenCalledTimes(1);
    const pdf = await request(app).post("/api/notes").set(auth(tok.a))
      .send({ title: "x", mimeType: "application/pdf", imageBase64: "a".repeat(200) });
    expect(pdf.status).toBe(400); expect(pdf.body.error).toContain("PDF");
  });

  it("picture analysis + flashcards cache + spaced review + authz", async () => {
    const pic = await request(app).post("/api/notes").set(auth(tok.a))
      .send({ title: "Photo", mimeType: "image/png", imageBase64: Buffer.alloc(200, 1).toString("base64") });
    expect(pic.status).toBe(201);
    expect(pic.body.note.extractedQuestion).toContain("1/2");
    expect(pic.body.note.solutionSteps.length).toBe(2);
    const cards = await request(app).post(`/api/notes/${noteId}/flashcards`).set(auth(tok.a)).send({});
    expect(cards.status).toBe(201); expect(cards.body.flashcards).toHaveLength(8);
    expect(cards.body).toMatchObject({ aiProvider: "groq", aiModel: "groq-test-model" });
    expect(generateFlashcards.mock.calls[0][0].memoryContext).toContain("previously added denominators");
    await vi.waitFor(() => {
      expect(geniffyAdd).toHaveBeenCalledWith(expect.objectContaining({
        text: expect.stringContaining("AITask: flashcards | AIProvider: groq | AIModel: groq-test-model"),
        labels: expect.objectContaining({ channel: "flashcards", provider: "groq" }),
      }));
    });
    cardId = cards.body.flashcards[0].id;
    const cached = await request(app).post(`/api/notes/${noteId}/flashcards`).set(auth(tok.a)).send({});
    expect(cached.body.cached).toBe(true);
    const outsider = await request(app).post(`/api/notes/${noteId}/flashcards`).set(auth(tok.b)).send({});
    expect(outsider.status).toBe(404);
    const review = await request(app).patch(`/api/notes/flashcards/${cardId}/review`).set(auth(tok.a)).send({ result: "know" });
    expect(review.body.flashcard.intervalDays).toBe(1);
    const review2 = await request(app).patch(`/api/notes/flashcards/${cardId}/review`).set(auth(tok.a)).send({ result: "know" });
    expect(review2.body.flashcard.intervalDays).toBe(3);
    const otherReview = await request(app).patch(`/api/notes/flashcards/${cardId}/review`).set(auth(tok.b)).send({ result: "know" });
    expect(otherReview.status).toBe(404);
  });

  it("renames and deletes only the owner's saved note", async () => {
    const outsiderRename = await request(app).patch(`/api/notes/${noteId}`).set(auth(tok.b)).send({ title: "Nope" });
    expect(outsiderRename.status).toBe(404);
    const renamed = await request(app).patch(`/api/notes/${noteId}`).set(auth(tok.a)).send({ title: "Fractions revision" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.note.title).toBe("Fractions revision");
    expect(renamed.body.note.contentText).toContain("common denominator");
    const outsiderDelete = await request(app).delete(`/api/notes/${noteId}`).set(auth(tok.b));
    expect(outsiderDelete.status).toBe(404);
    const deleted = await request(app).delete(`/api/notes/${noteId}`).set(auth(tok.a));
    expect(deleted.status).toBe(200);
    const list = await request(app).get("/api/notes").set(auth(tok.a));
    expect(list.body.notes.some((n: { id: string }) => n.id === noteId)).toBe(false);
  });

  it("fallback providers inactive without key+model env", () => {
    const keys = [
      "GROQ_API_KEY", "GROQ_MODEL", "GROQ_VISION_MODEL",
      "CEREBRAS_API_KEY", "CEREBRAS_MODEL",
      "OPENROUTER_API_KEY", "OPENROUTER_MODEL", "OPENROUTER_VISION_MODEL",
      "MISTRAL_API_KEY", "MISTRAL_MODEL", "MISTRAL_VISION_MODEL",
      "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_MODEL",
      "GITHUB_MODELS_TOKEN", "GITHUB_MODELS_MODEL",
    ] as const;
    const previous = new Map(keys.map((key) => [key, process.env[key]]));
    for (const key of keys) delete process.env[key];
    try {
      expect(fallbackProviders()).toEqual([]);
    } finally {
      for (const [key, value] of previous) {
        if (value !== undefined) process.env[key] = value;
      }
    }
  });
});
