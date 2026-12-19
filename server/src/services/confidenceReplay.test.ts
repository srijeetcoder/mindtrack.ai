import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Geniffy } from "geniffy";
import { prisma } from "../db.js";
import { hashPassword } from "../lib/auth.js";
import { _setAIProviderForTest } from "./ai.js";
import { _setGeniffyClientForTest } from "./memory.js";
import { confidenceQuadrant, getMistakeReplay, submitAttempt } from "./tutor.js";

describe("Confidence Check + Mistake Replay (mocked Gemini + Geniffy)", () => {
  const suffix = Date.now();
  let studentId = "";
  let otherId = "";
  const addMock = vi.fn().mockResolvedValue({ id: "src_conf_1" });

  function installMocks() {
    _setGeniffyClientForTest({
      space: () => ({
        memories: {
          add: addMock,
          iterate: async function* () { /* no prior memories */ },
        },
        sources: { wait: vi.fn().mockResolvedValue({ id: "src_conf_1", status: "learned" }) },
      }),
    } as unknown as Geniffy);
    _setAIProviderForTest({
      generateQuestion: vi.fn(),
      evaluateTeachBack: vi.fn(),
      evaluateAttempt: vi.fn().mockResolvedValue({
        isCorrect: false,
        reasoningValid: false,
        misconceptionKey: "fractions_add_denominators",
        misconceptionDescription: "Adds denominators directly.",
        feedback: "Not quite — denominators name the piece size.",
      }),
    });
  }

  beforeAll(async () => {
    const passwordHash = await hashPassword("Password123!");
    const student = await prisma.user.create({
      data: { email: `conf_${suffix}@mindtrack.test`, name: "Conf", passwordHash, role: "STUDENT" },
    });
    studentId = student.id;
    const other = await prisma.user.create({
      data: { email: `conf_other_${suffix}@mindtrack.test`, name: "Other", passwordHash, role: "STUDENT" },
    });
    otherId = other.id;
  });

  afterEach(() => {
    _setAIProviderForTest(null);
    _setGeniffyClientForTest(null);
    vi.clearAllMocks();
    addMock.mockResolvedValue({ id: "src_conf_1" });
  });

  afterAll(async () => {
    for (const id of [studentId, otherId]) {
      await prisma.attempt.deleteMany({ where: { studentId: id } });
      await prisma.generatedQuestion.deleteMany({ where: { studentId: id } });
      await prisma.misconceptionRecord.deleteMany({ where: { studentId: id } });
    }
    await prisma.user.deleteMany({ where: { id: { in: [studentId, otherId] } } });
    await prisma.$disconnect();
  });

  it("maps every confidence/result pair to its quadrant", () => {
    expect(confidenceQuadrant("SURE", false, false)).toBe("confidentMisconception");
    expect(confidenceQuadrant("SURE", true, true)).toBe("confidentCorrect");
    expect(confidenceQuadrant("UNSURE", false, true)).toBe("unsureWrong");
    expect(confidenceQuadrant("UNSURE", true, true)).toBe("unsureCorrect");
    expect(confidenceQuadrant("GUESSING", true, true)).toBe("luckyGuess");
    expect(confidenceQuadrant("GUESSING", false, false)).toBe("guessingWrong");
    expect(confidenceQuadrant(null, false, false)).toBeNull();
    expect(confidenceQuadrant(undefined, true, true)).toBeNull();
  });

  it("replay is empty before any mistake, and never leaks another student's", async () => {
    expect(await getMistakeReplay(studentId)).toEqual({ replay: null });
    expect(await getMistakeReplay(otherId)).toEqual({ replay: null });
  });

  it("stores SURE confidence, returns the quadrant, and remembers it in Geniffy text", async () => {
    installMocks();
    const question = await prisma.generatedQuestion.create({
      data: { studentId, topic: "Fractions", questionText: "What is 1/2 + 1/3?" },
    });
    const result = await submitAttempt(studentId, {
      questionId: question.id,
      studentAnswer: "2/5",
      studentReasoning: "I added the tops and the bottoms.",
      confidence: "SURE",
      language: "en",
    });
    expect(result.confidence).toBe("SURE");
    expect(result.quadrant).toBe("confidentMisconception");

    const attempt = await prisma.attempt.findUnique({ where: { id: result.attemptId } });
    expect(attempt?.confidence).toBe("SURE");

    const remembered = addMock.mock.calls.map((call) => String(call[0]?.text ?? "")).join("\n");
    expect(remembered).toContain("Confidence: SURE");
    expect(remembered).toContain("confident misconception");
  });

  it("replay returns the student's exact old wrong answer; other student still sees none", async () => {
    const { replay } = await getMistakeReplay(studentId);
    expect(replay).not.toBeNull();
    expect(replay?.questionText).toBe("What is 1/2 + 1/3?");
    expect(replay?.studentAnswer).toBe("2/5");
    expect(replay?.confidence).toBe("SURE");
    expect(replay?.misconceptionKey).toBe("fractions_add_denominators");
    expect(replay?.misconceptionStatus).toBe("ACTIVE");

    expect(await getMistakeReplay(otherId)).toEqual({ replay: null });
  });

  it("attempt without confidence stores null and no quadrant", async () => {
    installMocks();
    const question = await prisma.generatedQuestion.create({
      data: { studentId, topic: "Fractions", questionText: "What is 1/4 + 1/4?" },
    });
    const result = await submitAttempt(studentId, {
      questionId: question.id,
      studentAnswer: "2/8",
      studentReasoning: "Added tops and bottoms again.",
      language: "en",
    });
    expect(result.confidence).toBeNull();
    expect(result.quadrant).toBeNull();
    const attempt = await prisma.attempt.findUnique({ where: { id: result.attemptId } });
    expect(attempt?.confidence).toBeNull();
  });
});
