import express from "express";
import request from "supertest";
import { NotFoundError, type Geniffy } from "geniffy";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../db.js";
import { hashPassword, signAuthToken } from "../lib/auth.js";
import mockExamRouter from "../routes/mockExam.js";
import { _setGeniffyClientForTest } from "./memory.js";
import { syncMockExamMemory } from "./mockExamMemory.js";

/** Stateful in-memory Geniffy space double with the SDK 0.8.0 shapes. */
class FakeSpace {
  addCalls = 0;
  waitCalls: string[] = [];
  waitStatus: "learned" | "failed" | "waiting" = "learned";
  waitGate: Promise<void> | null = null;
  addError: Error | null = null;
  private nextMemoryId = 100;
  private sources = new Map<string, { id: string; status: string; external_id: string }>();
  private memories: Array<{
    id: number;
    text: string;
    kind: string;
    status: string;
    source: { id: string; kind: string; title: string };
  }> = [];

  memoriesApi = {
    add: vi.fn(async (input: { text: string; externalId?: string }) => {
      this.addCalls += 1;
      if (this.addError) throw this.addError;
      const externalId = input.externalId ?? `anon_${this.addCalls}`;
      const existing = this.sources.get(externalId);
      if (existing) return existing;
      const source = { id: `src_${externalId}`, status: "reading", external_id: externalId };
      this.sources.set(externalId, source);
      this.memories.push({
        id: this.nextMemoryId++,
        text: input.text,
        kind: "detail",
        status: "current",
        source: { id: source.id, kind: "note", title: "Mock exam" },
      });
      return source;
    }),
    iterate: () => {
      const items = [...this.memories];
      return (async function* () {
        for (const item of items) yield item;
      })();
    },
  };

  sourcesApi = {
    get: vi.fn(async (ref: { externalId: string }) => {
      const source = this.sources.get(ref.externalId);
      if (!source) throw new NotFoundError("no such source", { status: 404 });
      return source;
    }),
    wait: vi.fn(async (id: string) => {
      this.waitCalls.push(id);
      if (this.waitGate) await this.waitGate;
      return { id, status: this.waitStatus, error: this.waitStatus === "learned" ? null : "boom" };
    }),
  };

  seedMemory(text: string, sourceId: string, externalId?: string) {
    if (externalId) {
      this.sources.set(externalId, { id: sourceId, status: "learned", external_id: externalId });
    }
    const memory = {
      id: this.nextMemoryId++,
      text,
      kind: "detail",
      status: "current",
      source: { id: sourceId, kind: "note", title: "Mock exam" },
    };
    this.memories.push(memory);
    return memory;
  }

  asSpace() {
    return { memories: this.memoriesApi, sources: this.sourcesApi };
  }
}

// Timing-sensitive lease tests share the test DB with parallel suites;
// allow headroom so load-related slowness is not reported as a failure.
vi.setConfig({ testTimeout: 20_000 });

const app = express();
app.use(express.json());
app.use("/api/mock-exams", mockExamRouter);

let studentId = "";
let otherStudentId = "";
let studentToken = "";
let otherToken = "";
let teacherToken = "";
const userIds: string[] = [];
let fake: FakeSpace;

async function makeExam(overrides: Record<string, unknown> = {}) {
  const subject = await prisma.subject.create({
    data: { studentId, name: "Mathematics" },
  });
  const exam = await prisma.mockExam.create({
    data: {
      studentId,
      subjectId: subject.id,
      questionCount: 2,
      durationMinutes: 15,
      difficulty: "EASY",
      status: "SUBMITTED",
      submittedAt: new Date(),
      score: 50,
      correctCount: 1,
      incorrectCount: 1,
      questions: {
        create: [
          {
            position: 0,
            topic: "Fractions",
            questionText: "1/2 + 1/3 = ?",
            options: JSON.stringify(["2/5", "5/6", "1/6", "2/6"]),
            correctAnswer: "5/6",
            explanation: "Common denominator 6.",
            difficulty: "EASY",
          },
          {
            position: 1,
            topic: "Algebra",
            questionText: "x + 2 = 5, x = ?",
            options: JSON.stringify(["1", "2", "3", "4"]),
            correctAnswer: "3",
            explanation: "Subtract 2.",
            difficulty: "EASY",
          },
        ],
      },
      ...overrides,
    },
    include: { questions: true },
  });
  await prisma.mockExamResponse.createMany({
    data: [
      { mockExamId: exam.id, questionId: exam.questions[0].id, selectedAnswer: "2/5", isCorrect: false },
      { mockExamId: exam.id, questionId: exam.questions[1].id, selectedAnswer: "3", isCorrect: true },
    ],
  });
  return exam;
}

async function waitForStatus(examId: string, status: string) {
  for (let i = 0; i < 50; i++) {
    const exam = await prisma.mockExam.findUnique({ where: { id: examId } });
    if (exam?.geniffySyncStatus === status) return exam;
    await new Promise((r) => setTimeout(r, 100));
  }
  return prisma.mockExam.findUnique({ where: { id: examId } });
}

describe("Mock Exam Geniffy synchronisation reliability", () => {
  beforeAll(async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const mk = async (label: string, role: "STUDENT" | "TEACHER") =>
      prisma.user.create({
        data: {
          email: `mock-sync-${label}-${suffix}@test.local`,
          name: label,
          passwordHash: await hashPassword("Password123!"),
          role,
        },
      });
    const student = await mk("student", "STUDENT");
    const other = await mk("other", "STUDENT");
    const teacher = await mk("teacher", "TEACHER");
    studentId = student.id;
    otherStudentId = other.id;
    userIds.push(student.id, other.id, teacher.id);
    studentToken = signAuthToken({ userId: student.id, role: "STUDENT" });
    otherToken = signAuthToken({ userId: other.id, role: "STUDENT" });
    teacherToken = signAuthToken({ userId: teacher.id, role: "TEACHER" });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  afterEach(() => {
    _setGeniffyClientForTest(null);
  });

  function installFake() {
    fake = new FakeSpace();
    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue(fake.asSpace()),
    } as unknown as Geniffy);
    return fake;
  }

  it("waits for source processing, persists ids, and creates no tutoring side effects", async () => {
    installFake();
    const exam = await makeExam();
    const attemptsBefore = await prisma.attempt.count({ where: { studentId } });
    const misconceptionsBefore = await prisma.misconceptionRecord.count({ where: { studentId } });
    const masteryBefore = await prisma.masteryEvent.count({ where: { misconceptionRecord: { studentId } } });

    const status = await syncMockExamMemory(exam.id, studentId);

    expect(status).toBe("SYNCED");
    expect(fake.addCalls).toBe(1);
    expect(fake.memoriesApi.add).toHaveBeenCalledWith(
      expect.objectContaining({
        externalId: `mock_exam_${exam.id}`,
        text: expect.stringContaining(`[MockExamId: ${exam.id}]`),
      })
    );
    expect(fake.waitCalls).toEqual([`src_mock_exam_${exam.id}`]);
    const saved = await prisma.mockExam.findUniqueOrThrow({ where: { id: exam.id } });
    expect(saved.geniffySyncStatus).toBe("SYNCED");
    expect(saved.geniffySourceId).toBe(`src_mock_exam_${exam.id}`);
    expect(saved.geniffyMemoryId).toBe("100");
    expect(saved.geniffySyncedAt).not.toBeNull();
    expect(await prisma.attempt.count({ where: { studentId } })).toBe(attemptsBefore);
    expect(await prisma.misconceptionRecord.count({ where: { studentId } })).toBe(misconceptionsBefore);
    expect(await prisma.masteryEvent.count({ where: { misconceptionRecord: { studentId } } })).toBe(masteryBefore);
  });

  it("marks FAILED (exam intact) when processing fails, then recovers by externalId without a second add", async () => {
    installFake();
    fake.waitStatus = "failed";
    const exam = await makeExam();

    expect(await syncMockExamMemory(exam.id, studentId)).toBe("FAILED");
    const failed = await prisma.mockExam.findUniqueOrThrow({ where: { id: exam.id } });
    expect(failed.status).toBe("SUBMITTED");
    expect(failed.score).toBe(50);
    expect(failed.geniffySyncStatus).toBe("FAILED");
    expect(failed.geniffySyncError).toContain("not learned");

    fake.waitStatus = "learned";
    expect(await syncMockExamMemory(exam.id, studentId)).toBe("SYNCED");
    expect(fake.addCalls).toBe(1);
    const saved = await prisma.mockExam.findUniqueOrThrow({ where: { id: exam.id } });
    expect(saved.geniffySourceId).toBe(`src_mock_exam_${exam.id}`);
    expect(saved.geniffyMemoryId).toBe("100");
  });

  it("deduplicates after persistence failure by recovering the exact marker memory", async () => {
    installFake();
    const exam = await makeExam({ geniffySyncStatus: "FAILED", geniffySyncError: "db write failed" });
    const seeded = fake.seedMemory(
      `[MockExamId: ${exam.id}] Historical examination evidence only`,
      "src_legacy_1"
    );

    expect(await syncMockExamMemory(exam.id, studentId)).toBe("SYNCED");
    expect(fake.addCalls).toBe(0);
    expect(fake.waitCalls).toEqual(["src_legacy_1"]);
    const saved = await prisma.mockExam.findUniqueOrThrow({ where: { id: exam.id } });
    expect(saved.geniffySourceId).toBe("src_legacy_1");
    expect(saved.geniffyMemoryId).toBe(String(seeded.id));
  });

  it("reclaims an abandoned lease but respects an active lease", async () => {
    installFake();
    const abandoned = await makeExam({
      geniffySyncStatus: "SYNCING",
      geniffySyncStartedAt: new Date(Date.now() - 10 * 60_000),
    });
    expect(await syncMockExamMemory(abandoned.id, studentId)).toBe("SYNCED");
    expect(fake.addCalls).toBe(1);

    const active = await makeExam({
      geniffySyncStatus: "SYNCING",
      geniffySyncStartedAt: new Date(),
    });
    expect(await syncMockExamMemory(active.id, studentId)).toBe("SYNCING");
    expect(fake.addCalls).toBe(1);
  });

  it("allows only one of two concurrent syncs to write to Geniffy", async () => {
    installFake();
    let release!: () => void;
    fake.waitGate = new Promise<void>((r) => (release = r));
    const exam = await makeExam();

    const first = syncMockExamMemory(exam.id, studentId);
    const second = syncMockExamMemory(exam.id, studentId);
    await new Promise((r) => setTimeout(r, 150));
    release();
    const results = await Promise.all([first, second]);

    expect(results.sort()).toEqual(["SYNCED", "SYNCING"]);
    expect(fake.addCalls).toBe(1);
  });

  it("renews the lease by heartbeat so a slow worker is not reclaimed", async () => {
    installFake();
    let release!: () => void;
    fake.waitGate = new Promise<void>((r) => (release = r));
    const exam = await makeExam();

    const slow = syncMockExamMemory(exam.id, studentId, { leaseMs: 1_000, heartbeatMs: 100 });
    await new Promise((r) => setTimeout(r, 1_400));
    const contender = await syncMockExamMemory(exam.id, studentId, { leaseMs: 1_000 });
    expect(contender).toBe("SYNCING");
    release();
    expect(await slow).toBe("SYNCED");
    expect(fake.addCalls).toBe(1);
  });

  it("prevents an expired old worker from overwriting a newer worker's result", async () => {
    installFake();
    let release!: () => void;
    fake.waitGate = new Promise<void>((r) => (release = r));
    const exam = await makeExam();

    const oldWorker = syncMockExamMemory(exam.id, studentId, {
      leaseMs: 60,
      heartbeatMs: 60_000,
    });
    await new Promise((r) => setTimeout(r, 150));
    // Simulate the old worker stalling past its lease, then a newer worker.
    await prisma.mockExam.update({
      where: { id: exam.id },
      data: { geniffySyncStartedAt: new Date(Date.now() - 10_000) },
    });
    fake.waitGate = null;
    expect(
      await syncMockExamMemory(exam.id, studentId, { leaseMs: 60, heartbeatMs: 60_000 })
    ).toBe("SYNCED");
    const afterNew = await prisma.mockExam.findUniqueOrThrow({ where: { id: exam.id } });

    release();
    expect(await oldWorker).toBe("SYNCING");
    const afterOld = await prisma.mockExam.findUniqueOrThrow({ where: { id: exam.id } });
    expect(afterOld.geniffySyncStatus).toBe("SYNCED");
    expect(afterOld.geniffySourceId).toBe(afterNew.geniffySourceId);
    expect(afterOld.geniffySyncedAt?.getTime()).toBe(afterNew.geniffySyncedAt?.getTime());
    expect(fake.addCalls).toBe(1);
  });

  it("retry endpoint reports the real outcome and enforces ownership and role", async () => {
    installFake();
    const exam = await makeExam({ geniffySyncStatus: "FAILED" });

    const unauth = await request(app).post(`/api/mock-exams/${exam.id}/memory/retry`);
    expect(unauth.status).toBe(401);

    const teacher = await request(app)
      .post(`/api/mock-exams/${exam.id}/memory/retry`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(teacher.status).toBe(403);

    const crossStudent = await request(app)
      .post(`/api/mock-exams/${exam.id}/memory/retry`)
      .set("Authorization", `Bearer ${otherToken}`);
    expect(crossStudent.status).toBe(404);
    expect(fake.addCalls).toBe(0);

    const ok = await request(app)
      .post(`/api/mock-exams/${exam.id}/memory/retry`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("SYNCED");
    expect(ok.body.geniffySyncStatus).toBe("SYNCED");
    expect(ok.body.geniffySourceId).toBe(`src_mock_exam_${exam.id}`);
  });

  it("retry endpoint reports FAILED when Geniffy fails, preserving the exam", async () => {
    installFake();
    fake.addError = new Error("Geniffy unavailable");
    const exam = await makeExam({ geniffySyncStatus: "FAILED" });

    const res = await request(app)
      .post(`/api/mock-exams/${exam.id}/memory/retry`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("FAILED");
    expect(res.body.geniffySyncError).toContain("Geniffy unavailable");
    const saved = await prisma.mockExam.findUniqueOrThrow({ where: { id: exam.id } });
    expect(saved.status).toBe("SUBMITTED");
    expect(saved.score).toBe(50);
  });

  it("manual submission triggers synchronisation", async () => {
    installFake();
    const exam = await makeExam({
      status: "IN_PROGRESS",
      submittedAt: null,
      score: null,
      correctCount: null,
      incorrectCount: null,
    });
    const res = await request(app)
      .post(`/api/mock-exams/${exam.id}/submit`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(res.status).toBe(200);
    const saved = await waitForStatus(exam.id, "SYNCED");
    expect(saved?.geniffySyncStatus).toBe("SYNCED");
    expect(fake.addCalls).toBe(1);
  });

  it("server-side expiry finalisation triggers synchronisation", async () => {
    installFake();
    const exam = await makeExam({
      status: "IN_PROGRESS",
      submittedAt: null,
      score: null,
      correctCount: null,
      incorrectCount: null,
      startedAt: new Date(Date.now() - 16 * 60_000),
    });
    const res = await request(app)
      .get(`/api/mock-exams/${exam.id}`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("SUBMITTED");
    const saved = await waitForStatus(exam.id, "SYNCED");
    expect(saved?.geniffySyncStatus).toBe("SYNCED");
    expect(fake.addCalls).toBe(1);
    expect(otherStudentId).not.toBe(studentId);
  });
});
