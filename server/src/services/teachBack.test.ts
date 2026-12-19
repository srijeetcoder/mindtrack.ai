import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Geniffy } from "geniffy";
import { prisma } from "../db.js";
import { hashPassword } from "../lib/auth.js";
import { _setAIProviderForTest, type TeachBackEvaluation } from "./ai.js";
import { _setGeniffyClientForTest } from "./memory.js";
import { submitTeachBack } from "./teachBack.js";

describe("Teach It Back (mocked Gemini + Geniffy)", () => {
  const suffix = Date.now();
  let studentId = "";
  let otherId = "";
  let recordId = "";
  const addMock = vi.fn().mockResolvedValue({ id: "src_teach_1" });

  function installAi(evaluation: TeachBackEvaluation) {
    _setGeniffyClientForTest({
      space: () => ({
        memories: {
          add: addMock,
          iterate: async function* () { /* no prior memories */ },
        },
        sources: { wait: vi.fn().mockResolvedValue({ id: "src_teach_1", status: "learned" }) },
      }),
    } as unknown as Geniffy);
    _setAIProviderForTest({
      generateQuestion: vi.fn(),
      evaluateAttempt: vi.fn(),
      evaluateTeachBack: vi.fn().mockResolvedValue(evaluation),
    });
  }

  beforeAll(async () => {
    const passwordHash = await hashPassword("Password123!");
    const student = await prisma.user.create({
      data: { email: `teach_${suffix}@mindtrack.test`, name: "Teach", passwordHash, role: "STUDENT" },
    });
    studentId = student.id;
    const other = await prisma.user.create({
      data: { email: `teach_other_${suffix}@mindtrack.test`, name: "Other", passwordHash, role: "STUDENT" },
    });
    otherId = other.id;
    const record = await prisma.misconceptionRecord.create({
      data: {
        studentId,
        topic: "Fractions",
        misconceptionKey: "fractions_add_denominators",
        description: "Adds denominators directly.",
        status: "ACTIVE",
        correctTargetedStreak: 0,
      },
    });
    recordId = record.id;
  });

  afterEach(() => {
    _setAIProviderForTest(null);
    _setGeniffyClientForTest(null);
    vi.clearAllMocks();
    addMock.mockResolvedValue({ id: "src_teach_1" });
  });

  afterAll(async () => {
    await prisma.correctionJob.deleteMany({ where: { misconceptionRecord: { studentId } } });
    await prisma.masteryEvent.deleteMany({ where: { misconceptionRecord: { studentId } } });
    await prisma.attempt.deleteMany({ where: { studentId } });
    await prisma.misconceptionRecord.deleteMany({ where: { studentId } });
    await prisma.user.deleteMany({ where: { id: { in: [studentId, otherId] } } });
    await prisma.$disconnect();
  });

  it("rejects another student's misconception", async () => {
    installAi({ verdict: "STRONG", feedback: "Great.", missing: null });
    await expect(
      submitTeachBack(otherId, { misconceptionId: recordId, explanation: "x".repeat(30), language: "en" })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("SHAKY verdict remembers but does not move mastery", async () => {
    installAi({ verdict: "SHAKY", feedback: "Still adding bottoms.", missing: "Common denominator." });
    const result = await submitTeachBack(studentId, {
      misconceptionId: recordId,
      explanation: "You just add the tops and the bottoms together, that is how fractions work.",
      language: "en",
    });
    expect(result.evaluation.verdict).toBe("SHAKY");
    expect(result.misconception.status).toBe("ACTIVE");
    expect(result.misconception.correctTargetedStreak).toBe(0);
    expect(result.memorySaved).toBe(true);
    expect(addMock).toHaveBeenCalled();
  });

  it("two STRONG teach-backs walk ACTIVE -> REINFORCING -> MASTERED", async () => {
    installAi({ verdict: "STRONG", feedback: "Clear teaching.", missing: null });
    const first = await submitTeachBack(studentId, {
      misconceptionId: recordId,
      explanation: "Fractions need equal-sized pieces, so find a common denominator first, then add numerators.",
      language: "en",
    });
    expect(first.misconception.status).toBe("REINFORCING");
    expect(first.misconception.correctTargetedStreak).toBe(1);

    const second = await submitTeachBack(studentId, {
      misconceptionId: recordId,
      explanation: "Like 1/2 + 1/3: rewrite as 3/6 + 2/6 = 5/6 because sixths are the same size pieces.",
      language: "en",
    });
    expect(second.misconception.status).toBe("MASTERED");
    expect(second.misconception.correctTargetedStreak).toBe(2);

    const events = await prisma.masteryEvent.findMany({ where: { misconceptionRecordId: recordId } });
    expect(events).toHaveLength(1);
    const jobs = await prisma.correctionJob.findMany({ where: { misconceptionRecordId: recordId } });
    expect(jobs).toHaveLength(1);
  });

  it("already-mastered idea returns 409", async () => {
    installAi({ verdict: "STRONG", feedback: "Great.", missing: null });
    await expect(
      submitTeachBack(studentId, { misconceptionId: recordId, explanation: "x".repeat(30), language: "en" })
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
