import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Geniffy, Memory } from "geniffy";
import app from "../index.js";
import { prisma } from "../db.js";
import { hashPassword, signAuthToken } from "../lib/auth.js";
import { _setAIProviderForTest, type AIProvider } from "../services/ai.js";
import { _setGeniffyClientForTest } from "../services/memory.js";
import {
  processAllCorrectionJobs,
  generateCorrectionId,
  calculateNextRetryDelay,
  isJobExhausted,
  acquireJobLock,
  releaseJobLock,
  type WorkerToken,
} from "../services/tutor.js";
import {
  startWorker,
  stopWorker,
  recoverJobs,
  isWorkerRunning,
  hasActiveJobs,
} from "../services/worker.js";

function makeAsyncGenerator(items: Memory[]) {
  return async function* () {
    for (const item of items) {
      yield item;
    }
  };
}

describe("Tutor, Server-Side Question Tracking, Mastery & Isolation APIs (Mocked Geniffy & AI)", () => {
  const suffix = Date.now();
  let studentAId = "";
  let studentAToken = "";
  let studentBId = "";
  let studentBToken = "";
  let teacherOwnerId = "";
  let teacherOwnerToken = "";
  let teacherOtherId = "";
  let teacherOtherToken = "";
  let batchId = "";
  let standaloneStudentId = "";

  const briefingMock = vi.fn();
  const contextMock = vi.fn();
  const addMock = vi.fn();
  const waitMock = vi.fn();
  const correctMock = vi.fn();
  const deleteMock = vi.fn();
  const iterateMock = vi.fn();
  const forgetSpaceMock = vi.fn();
  const spaceSpy = vi.fn();

  beforeAll(async () => {
    const passwordHash = await hashPassword("Password123!");

    const teacherOwner = await prisma.user.create({
      data: { email: `t_owner_${suffix}@mindtrack.test`, name: "Owner Teacher", passwordHash, role: "TEACHER" },
    });
    teacherOwnerId = teacherOwner.id;
    teacherOwnerToken = signAuthToken({ userId: teacherOwner.id, role: "TEACHER" });

    const teacherOther = await prisma.user.create({
      data: { email: `t_other_${suffix}@mindtrack.test`, name: "Other Teacher", passwordHash, role: "TEACHER" },
    });
    teacherOtherId = teacherOther.id;
    teacherOtherToken = signAuthToken({ userId: teacherOther.id, role: "TEACHER" });

    const batch = await prisma.batch.create({
      data: {
        name: `Batch ${suffix}`,
        code: `B-${suffix}`,
        geniffySpace: `batch_${suffix}`,
        teacherId: teacherOwner.id,
      },
    });
    batchId = batch.id;

    const studentA = await prisma.user.create({
      data: { email: `stu_a_${suffix}@mindtrack.test`, name: "Aarav Test", passwordHash, role: "STUDENT" },
    });
    studentAId = studentA.id;
    studentAToken = signAuthToken({ userId: studentA.id, role: "STUDENT" });

    const studentB = await prisma.user.create({
      data: { email: `stu_b_${suffix}@mindtrack.test`, name: "Riya Test", passwordHash, role: "STUDENT" },
    });
    studentBId = studentB.id;
    studentBToken = signAuthToken({ userId: studentB.id, role: "STUDENT" });

    await prisma.enrollment.createMany({
      data: [
        { studentId: studentA.id, batchId: batch.id },
        { studentId: studentB.id, batchId: batch.id },
      ],
    });
  });

  afterEach(() => {
    _setAIProviderForTest(null);
    _setGeniffyClientForTest(null);
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await prisma.generatedQuestion.deleteMany({ where: { batchId } });
    await prisma.attempt.deleteMany({ where: { batchId } });
    await prisma.misconceptionRecord.deleteMany({ where: { batchId } });
    await prisma.enrollment.deleteMany({ where: { batchId } });
    await prisma.batch.deleteMany({ where: { id: batchId } });
    await prisma.user.deleteMany({
      where: { id: { in: [studentAId, studentBId, standaloneStudentId, teacherOwnerId, teacherOtherId].filter(Boolean) } },
    });
    await prisma.$disconnect();
  });

  function installMocks(aiImpl: Partial<AIProvider>) {
    briefingMock.mockResolvedValue("Student previously added denominators directly.");
    contextMock.mockResolvedValue("Context: adds denominators on fractions.");
    addMock.mockResolvedValue({ id: "src_frac_1" });
    waitMock.mockResolvedValue({ id: "src_frac_1", status: "learned" });
    correctMock.mockResolvedValue({ id: 77, corrected: true, source: { id: "src_corr_1" } });
    deleteMock.mockResolvedValue(undefined);
    forgetSpaceMock.mockResolvedValue(undefined);
    iterateMock.mockImplementation(
      makeAsyncGenerator([
        {
          id: 77,
          text: "Adds denominators on 1/2 + 1/3",
          kind: "detail",
          status: "current",
          source: { id: "src_frac_1", kind: "note", title: "Attempt" },
        },
        {
          id: 88,
          text: "Mastered fractions_add_denominators",
          kind: "detail",
          status: "current",
          source: { id: "src_corr_1", kind: "note", title: "Correction" },
        },
      ])
    );

    spaceSpy.mockImplementation((spaceName: string) => ({
      spaceName,
      briefing: briefingMock,
      context: contextMock,
      memories: {
        add: addMock,
        correct: correctMock,
        delete: deleteMock,
        iterate: iterateMock,
      },
      sources: { wait: waitMock },
    }));

    _setGeniffyClientForTest({
      space: spaceSpy,
      forgetSpace: forgetSpaceMock,
    } as unknown as Geniffy);

    _setAIProviderForTest({
      generateQuestion: aiImpl.generateQuestion ?? vi.fn(),
      evaluateAttempt: aiImpl.evaluateAttempt ?? vi.fn(),
    });
  }

  it("allows a newly registered student with a private subject and no batch enrollment to tutor", async () => {
    const email = `new_student_${suffix}@mindtrack.test`;
    const register = await request(app).post("/api/auth/register").send({
      email,
      name: "New Student",
      password: "Password123!",
    });
    expect(register.status).toBe(201);
    standaloneStudentId = register.body.user.id;
    const token = register.body.token as string;

    const subjectResponse = await request(app)
      .post("/api/subjects")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Mathematics", learningGoal: "Understand fractions" });
    expect(subjectResponse.status).toBe(201);

    const topicResponse = await request(app)
      .post(`/api/subjects/${subjectResponse.body.id}/topics`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Fractions" });
    expect(topicResponse.status).toBe(201);

    installMocks({
      generateQuestion: vi.fn().mockResolvedValue({
        topic: "Fractions",
        questionText: "What is 1/2 + 1/3?",
        hints: ["Find a common denominator."],
        targetedMisconceptionKey: null,
      }),
      evaluateAttempt: vi.fn().mockResolvedValue({
        isCorrect: false,
        reasoningValid: false,
        misconceptionKey: "fractions_add_denominators",
        misconceptionDescription: "Adds denominators directly.",
        feedback: "Use a common denominator.",
      }),
    });

    const question = await request(app)
      .get(`/api/tutor/next-question?subjectId=${subjectResponse.body.id}&topicId=${topicResponse.body.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(question.status).toBe(200);

    const submit = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${token}`)
      .send({
        questionId: question.body.questionId,
        studentAnswer: "2/5",
        studentReasoning: "Add the top and bottom numbers.",
      });
    expect(submit.status).toBe(201);
    expect(submit.body.misconception.misconceptionKey).toBe("fractions_add_denominators");

    const [attempt, misconception, enrollments] = await Promise.all([
      prisma.attempt.findUnique({ where: { id: submit.body.attemptId } }),
      prisma.misconceptionRecord.findFirst({ where: { studentId: standaloneStudentId } }),
      prisma.enrollment.count({ where: { studentId: standaloneStudentId } }),
    ]);
    expect(attempt?.batchId).toBeNull();
    expect(misconception?.batchId).toBeNull();
    expect(enrollments).toBe(0);
    expect(attempt?.generatedQuestionId).toBe(question.body.questionId);
    expect(attempt?.geniffySyncStatus).toBe("COMPLETED");
    expect(attempt?.geniffySourceId).toBe("src_frac_1");
    expect(attempt?.geniffyMemoryId).toBe(77);

    const rememberedText = addMock.mock.calls.at(-1)?.[0]?.text as string;
    expect(rememberedText).toContain(`AttemptId: ${attempt!.id}`);
    expect(rememberedText).toContain(`GeneratedQuestionId: ${question.body.questionId}`);
    expect(rememberedText).not.toContain("GeneratedQuestionId: unknown");

    const subjectList = await request(app)
      .get("/api/subjects")
      .set("Authorization", `Bearer ${token}`);
    expect(subjectList.status).toBe(200);
    expect(subjectList.body[0].progress).toMatchObject({
      attempts: 1,
      correctAttempts: 0,
      percent: 0,
      studiedTopics: 1,
    });
    expect(typeof subjectList.body[0].progress.lastStudiedAt).toBe("string");
    const topicProgress = await prisma.topicProgress.findUnique({
      where: { studentId_topicId: { studentId: standaloneStudentId, topicId: topicResponse.body.id } },
    });
    expect(topicProgress?.status).toBe("NEEDS_REVISION");
    expect(topicProgress?.lastStudiedAt).toBeInstanceOf(Date);
  });

  it("runs full Fractions workflow with server-tracked questionIds: diagnose -> briefing -> 1/2 REINFORCING -> unrelated fail does not reset -> 2/2 MASTERED + memories.correct", async () => {
    const evaluateMock = vi
      .fn()
      // 1. Initial Fractions misconception: 1/2 + 1/3 = 2/5
      .mockResolvedValueOnce({
        isCorrect: false,
        reasoningValid: false,
        misconceptionKey: "fractions_add_denominators",
        misconceptionDescription: "Adds numerators and denominators directly.",
        feedback: "Find a common denominator instead of adding denominators.",
      })
      // 2. Targeted Q1: correct with valid reasoning -> REINFORCING (1/2)
      .mockResolvedValueOnce({
        isCorrect: true,
        reasoningValid: true,
        misconceptionKey: null,
        misconceptionDescription: null,
        feedback: "Great! Common denominator 4 gives 3/4.",
      })
      // 3. Unrelated Python Loops failure -> must NOT reset fractions_add_denominators
      .mockResolvedValueOnce({
        isCorrect: false,
        reasoningValid: false,
        misconceptionKey: "python_off_by_one",
        misconceptionDescription: "Off by one in range().",
        feedback: "range(5) stops at 4.",
      })
      // 4. Targeted Q2: correct with valid reasoning -> MASTERED (2/2)
      .mockResolvedValueOnce({
        isCorrect: true,
        reasoningValid: true,
        misconceptionKey: null,
        misconceptionDescription: null,
        feedback: "Mastered! You consistently use common denominators.",
      });

    const generateMock = vi
      .fn()
      .mockResolvedValueOnce({
        questionText: "What is 1/2 + 1/3?",
        topic: "Fractions",
        hints: [],
        targetedMisconceptionKey: null,
      })
      .mockResolvedValueOnce({
        questionText: "What is 1/4 + 1/2?",
        topic: "Fractions",
        hints: ["Find the LCD of 4 and 2."],
        targetedMisconceptionKey: "fractions_add_denominators",
      })
      .mockResolvedValueOnce({
        questionText: "What does range(5) end at?",
        topic: "Python",
        hints: [],
        targetedMisconceptionKey: null,
      })
      .mockResolvedValueOnce({
        questionText: "What is 2/3 + 1/6?",
        topic: "Fractions",
        hints: ["Convert 2/3 to sixths."],
        targetedMisconceptionKey: "fractions_add_denominators",
      });

    installMocks({ evaluateAttempt: evaluateMock, generateQuestion: generateMock });

    // Step 1: Generate initial Fractions question & submit 1/2 + 1/3 = 2/5
    const q1 = await request(app)
      .get("/api/tutor/next-question?topic=Fractions")
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(q1.status).toBe(200);
    expect(q1.body.questionId).toBeTypeOf("string");
    expect(q1.body.isTargeted).toBe(false);

    const step1 = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentAToken}`)
      .send({
        questionId: q1.body.questionId,
        studentAnswer: "2/5",
        studentReasoning: "I added 1+1=2 on top and 2+3=5 on the bottom.",
      });

    expect(step1.status).toBe(201);
    expect(step1.body.misconception.misconceptionKey).toBe("fractions_add_denominators");
    expect(step1.body.misconception.status).toBe("ACTIVE");
    expect(step1.body.misconception.correctTargetedStreak).toBe(0);
    expect(addMock).toHaveBeenCalledTimes(1);
    const misconceptionId = step1.body.misconception.id as string;

    // Step 2: Get next targeted question (must call briefing())
    const q2 = await request(app)
      .get("/api/tutor/next-question?topic=Fractions")
      .set("Authorization", `Bearer ${studentAToken}`);

    expect(q2.status).toBe(200);
    expect(briefingMock).toHaveBeenCalledWith({ cue: "Fractions" });
    expect(q2.body.isTargeted).toBe(true);
    expect(q2.body.targetMisconceptionId).toBe(misconceptionId);

    // Step 3: 1st targeted correct answer -> REINFORCING (1/2), NO memories.correct()
    const step3 = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentAToken}`)
      .send({
        questionId: q2.body.questionId,
        studentAnswer: "3/4",
        studentReasoning: "1/2 is 2/4, so 1/4 + 2/4 = 3/4.",
      });

    expect(step3.status).toBe(201);
    expect(step3.body.misconception.status).toBe("REINFORCING");
    expect(step3.body.misconception.correctTargetedStreak).toBe(1);
    expect(correctMock).not.toHaveBeenCalled();

    // Step 4: Unrelated Python question failure -> fractions_add_denominators stays REINFORCING (1/2)
    const q3 = await request(app)
      .get("/api/tutor/next-question?topic=Python")
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(q3.status).toBe(200);
    expect(q3.body.isTargeted).toBe(false);

    const step4 = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentAToken}`)
      .send({
        questionId: q3.body.questionId,
        studentAnswer: "5",
        studentReasoning: "I thought it includes 5.",
      });
    expect(step4.status).toBe(201);

    const fracRecordAfterUnrelated = await prisma.misconceptionRecord.findUnique({
      where: { id: misconceptionId },
    });
    expect(fracRecordAfterUnrelated?.status).toBe("REINFORCING");
    expect(fracRecordAfterUnrelated?.correctTargetedStreak).toBe(1);

    // Step 5: 2nd targeted correct answer -> MASTERED (2/2) + memories.correct(77, ...)
    const q4 = await request(app)
      .get("/api/tutor/next-question?topic=Fractions")
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(q4.status).toBe(200);
    expect(q4.body.isTargeted).toBe(true);

    const step5 = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentAToken}`)
      .send({
        questionId: q4.body.questionId,
        studentAnswer: "5/6",
        studentReasoning: "2/3 equals 4/6, plus 1/6 equals 5/6.",
      });

    expect(step5.status).toBe(201);
    expect(step5.body.misconception.status).toBe("MASTERED");
    expect(step5.body.misconception.correctTargetedStreak).toBe(2);

    // Process correction jobs to complete the Geniffy correction
    await processAllCorrectionJobs(studentAId);
    expect(correctMock).toHaveBeenCalledTimes(1);
    expect(correctMock.mock.calls[0][0]).toBe(77);
  });

  it("rejects forged targetMisconceptionId/isTargeted, another student's questionId, and repeated submissions", async () => {
    const rec = await prisma.misconceptionRecord.create({
      data: {
        studentId: studentBId,
        batchId,
        topic: "Fractions",
        misconceptionKey: `fractions_forged_${suffix}`,
        description: "Adds denominators",
        status: "REINFORCING",
        correctTargetedStreak: 1,
        geniffySourceId: "src_b_forged",
        geniffyMemoryId: 77,
      },
    });

    // Generate a non-targeted Python question for Student B
    installMocks({
      generateQuestion: vi.fn().mockResolvedValue({
        questionText: "What is len([1,2])?",
        topic: "Python",
        hints: [],
        targetedMisconceptionKey: null,
      }),
      evaluateAttempt: vi.fn().mockResolvedValue({
        isCorrect: true,
        reasoningValid: true,
        misconceptionKey: null,
        misconceptionDescription: null,
        feedback: "Correct!",
      }),
    });

    const qPython = await request(app)
      .get("/api/tutor/next-question?topic=Python")
      .set("Authorization", `Bearer ${studentBToken}`);
    expect(qPython.status).toBe(200);
    expect(qPython.body.isTargeted).toBe(false);

    // 1. Forged targetMisconceptionId & isTargeted: true on a non-targeted question -> ignored!
    const forgedSubmit = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentBToken}`)
      .send({
        questionId: qPython.body.questionId,
        studentAnswer: "2",
        studentReasoning: "List has 2 elements.",
        isTargeted: true,
        targetMisconceptionId: rec.id,
      });
    expect(forgedSubmit.status).toBe(201);
    expect(forgedSubmit.body.misconception).toBeNull();

    const recAfterForged = await prisma.misconceptionRecord.findUnique({ where: { id: rec.id } });
    expect(recAfterForged?.status).toBe("REINFORCING");
    expect(recAfterForged?.correctTargetedStreak).toBe(1);
    expect(correctMock).not.toHaveBeenCalled();

    // 2. Repeated submission of the same questionId -> 409 Conflict
    const repeatedSubmit = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentBToken}`)
      .send({
        questionId: qPython.body.questionId,
        studentAnswer: "2",
        studentReasoning: "List has 2 elements.",
      });
    expect(repeatedSubmit.status).toBe(409);

    // 3. Another student's questionId -> 403 Forbidden
    const qStudentA = await request(app)
      .get("/api/tutor/next-question?topic=Python")
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(qStudentA.status).toBe(200);

    const stolenSubmit = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentBToken}`)
      .send({
        questionId: qStudentA.body.questionId,
        studentAnswer: "2",
        studentReasoning: "Trying to submit Student A's question.",
      });
    expect(stolenSubmit.status).toBe(403);
  });

  it("resets streak ONLY when targeted attempt fails or reasoning is invalid", async () => {
    const rec = await prisma.misconceptionRecord.create({
      data: {
        studentId: studentBId,
        batchId,
        topic: "Fractions",
        misconceptionKey: `fractions_reset_${suffix}`,
        description: "Adds denominators",
        status: "REINFORCING",
        correctTargetedStreak: 1,
        geniffySourceId: "src_b_1",
        geniffyMemoryId: 77,
      },
    });

    installMocks({
      generateQuestion: vi.fn().mockResolvedValue({
        questionText: "What is 1/2 + 1/4?",
        topic: "Fractions",
        hints: [],
        targetedMisconceptionKey: rec.misconceptionKey,
      }),
      evaluateAttempt: vi.fn().mockResolvedValue({
        isCorrect: true,
        reasoningValid: false, // lucky guess with invalid reasoning
        misconceptionKey: "fractions_add_denominators",
        misconceptionDescription: "Reasoning still invalid",
        feedback: "Your explanation is incorrect.",
      }),
    });

    const targetedQ = await request(app)
      .get("/api/tutor/next-question?topic=Fractions")
      .set("Authorization", `Bearer ${studentBToken}`);
    expect(targetedQ.status).toBe(200);
    expect(targetedQ.body.isTargeted).toBe(true);

    const res = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentBToken}`)
      .send({
        questionId: targetedQ.body.questionId,
        studentAnswer: "3/4",
        studentReasoning: "Just guessed 3/4",
      });

    expect(res.status).toBe(201);
    expect(res.body.misconception.status).toBe("ACTIVE");
    expect(res.body.misconception.correctTargetedStreak).toBe(0);
  });

  it("enforces student-to-student memory isolation and memory deletion endpoints", async () => {
    installMocks({});

    const memRes = await request(app)
      .get(`/api/memory?studentId=${studentAId}&q=What%20do%20you%20remember%3F`)
      .set("Authorization", `Bearer ${studentBToken}`);

    expect(memRes.status).toBe(200);
    expect(spaceSpy).toHaveBeenCalledWith(`student_${studentBId}`);
    expect(spaceSpy).not.toHaveBeenCalledWith(`student_${studentAId}`);
    expect(contextMock).toHaveBeenCalledWith("What do you remember?");

    const delOne = await request(app)
      .delete("/api/memory/77")
      .set("Authorization", `Bearer ${studentBToken}`);
    expect(delOne.status).toBe(200);
    expect(deleteMock).toHaveBeenCalledWith(77);

    const forgetMe = await request(app)
      .delete("/api/memory/forget-me")
      .set("Authorization", `Bearer ${studentBToken}`);
    expect(forgetMe.status).toBe(200);
    expect(forgetSpaceMock).toHaveBeenCalledWith(`student_${studentBId}`);

    const deletedUser = await prisma.user.findUnique({ where: { id: studentBId } });
    expect(deletedUser).toBeNull();
  });

  it("enforces teacher role and batch ownership on teacher endpoints", async () => {
    const studentTry = await request(app)
      .get(`/api/teacher/batches/${batchId}/misconceptions`)
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(studentTry.status).toBe(403);

    const otherTeacherTry = await request(app)
      .get(`/api/teacher/batches/${batchId}/misconceptions`)
      .set("Authorization", `Bearer ${teacherOtherToken}`);
    expect(otherTeacherTry.status).toBe(403);

    const ownerTry = await request(app)
      .get(`/api/teacher/batches/${batchId}/misconceptions`)
      .set("Authorization", `Bearer ${teacherOwnerToken}`);
    expect(ownerTry.status).toBe(200);
    expect(ownerTry.body.batch.id).toBe(batchId);
    expect(Array.isArray(ownerTry.body.misconceptions)).toBe(true);
  });

  it("prevents duplicate math expressions in consecutive targeted revision questions", async () => {
    // Create a REINFORCING misconception with streak=1 (one correct answer so far)
    const rec = await prisma.misconceptionRecord.create({
      data: {
        studentId: studentAId,
        batchId,
        topic: "Fractions",
        misconceptionKey: `fractions_duplicate_${suffix}`,
        description: "Adds denominators",
        status: "REINFORCING",
        correctTargetedStreak: 1,
        geniffySourceId: "src_dup_1",
        geniffyMemoryId: 77,
      },
    });

    // First call returns duplicate math expression, second call returns different one
    const generateMock = vi
      .fn()
      // First getNextQuestion call - returns 1/4 + 1/2
      .mockResolvedValueOnce({
        questionText: "What is 1/4 + 1/2?",
        topic: "Fractions",
        hints: ["Find the LCD of 4 and 2."],
        targetedMisconceptionKey: rec.misconceptionKey,
      })
      // Second getNextQuestion call - first attempt returns duplicate (1/4 + 1/2)
      .mockResolvedValueOnce({
        questionText: "What is 1/4 + 1/2?",
        topic: "Fractions",
        hints: ["Find the LCD of 4 and 2."],
        targetedMisconceptionKey: rec.misconceptionKey,
      })
      // Second getNextQuestion call - second attempt (regeneration) returns different
      .mockResolvedValueOnce({
        questionText: "What is 2/3 + 1/6?",
        topic: "Fractions",
        hints: ["Convert 2/3 to sixths."],
        targetedMisconceptionKey: rec.misconceptionKey,
      });

    const evaluateMock = vi
      .fn()
      // First submit: correct answer but INVALID reasoning -> resets to ACTIVE
      .mockResolvedValueOnce({
        isCorrect: true,
        reasoningValid: false,
        misconceptionKey: "fractions_add_denominators",
        misconceptionDescription: "Invalid reasoning",
        feedback: "Your explanation is incorrect.",
      })
      // Second submit: correct with valid reasoning
      .mockResolvedValueOnce({
        isCorrect: true,
        reasoningValid: true,
        misconceptionKey: null,
        misconceptionDescription: null,
        feedback: "Great!",
      });

    // Override briefingMock before installMocks sets it
    briefingMock.mockResolvedValue("Student previously added denominators directly.");
    installMocks({
      generateQuestion: generateMock,
      evaluateAttempt: evaluateMock,
    });

    // Step 1: Get first targeted question
    const q1 = await request(app)
      .get("/api/tutor/next-question?topic=Fractions")
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(q1.status).toBe(200);
    expect(q1.body.isTargeted).toBe(true);
    expect(q1.body.questionText).toBe("What is 1/4 + 1/2?");
    expect(q1.body.targetMisconceptionId).toBe(rec.id);

    // Step 2: Submit correct answer but with INVALID reasoning -> resets to ACTIVE
    // This keeps the misconception targetable for the next question
    const step1 = await request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentAToken}`)
      .send({
        questionId: q1.body.questionId,
        studentAnswer: "3/4",
        studentReasoning: "Just guessed",
      });
    expect(step1.status).toBe(201);
    expect(step1.body.misconception.status).toBe("ACTIVE");
    expect(step1.body.misconception.correctTargetedStreak).toBe(0);

    // Step 3: Get second targeted question - should detect duplicate and regenerate
    const q2 = await request(app)
      .get("/api/tutor/next-question?topic=Fractions")
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(q2.status).toBe(200);
    expect(q2.body.isTargeted).toBe(true);
    // The duplicate (1/4 + 1/2) should be detected and regenerated to 2/3 + 1/6
    expect(q2.body.questionText).toBe("What is 2/3 + 1/6?");
    expect(q2.body.questionText).not.toBe("What is 1/4 + 1/2?");

    // Verify generateQuestion was called 3 times (1st call + duplicate + regeneration)
    expect(generateMock).toHaveBeenCalledTimes(3);
  });

  it("excludes mastered misconceptions from active revision questions", async () => {
    // Create a MASTERED misconception
    const masteredRec = await prisma.misconceptionRecord.create({
      data: {
        studentId: studentAId,
        batchId,
        topic: "Fractions",
        misconceptionKey: `fractions_mastered_${suffix}`,
        description: "Adds denominators",
        status: "MASTERED",
        correctTargetedStreak: 2,
        masteredAt: new Date(),
        lastSeenAt: new Date(),
        geniffySourceId: "src_mastered_1",
        geniffyMemoryId: 88,
        masteryEventId: "mastery_event_existing",
      },
    });

    // Also create an ACTIVE misconception on the same topic
    const activeRec = await prisma.misconceptionRecord.create({
      data: {
        studentId: studentAId,
        batchId,
        topic: "Fractions",
        misconceptionKey: `fractions_active_${suffix}`,
        description: "Multiplies denominators",
        status: "ACTIVE",
        correctTargetedStreak: 0,
        geniffySourceId: "src_active_1",
        geniffyMemoryId: 99,
      },
    });

    const generateMock = vi
      .fn()
      .mockResolvedValue({
        questionText: "What is 1/2 * 1/3?",
        topic: "Fractions",
        hints: [],
        targetedMisconceptionKey: activeRec.misconceptionKey,
      });

    installMocks({
      generateQuestion: generateMock,
      evaluateAttempt: vi.fn().mockResolvedValue({
        isCorrect: true,
        reasoningValid: true,
        misconceptionKey: null,
        misconceptionDescription: null,
        feedback: "Correct!",
      }),
    });

    // Get next question - should target the ACTIVE one, not the MASTERED one
    const q = await request(app)
      .get("/api/tutor/next-question?topic=Fractions")
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(q.status).toBe(200);
    expect(q.body.isTargeted).toBe(true);
    expect(q.body.targetMisconceptionId).toBe(activeRec.id);
    expect(q.body.targetMisconceptionId).not.toBe(masteredRec.id);
    expect(q.body.targetMisconceptionKey).toBe(activeRec.misconceptionKey);
  });

  it("preserves mastery history and creates a fresh event after relapse and re-mastery", async () => {
    const topic = `Fractions recurrence ${suffix}`;
    const misconceptionKey = `fractions_recurrence_${suffix}`;
    const generateMock = vi.fn()
      .mockResolvedValueOnce({ questionText: "Recurrence diagnostic", topic, hints: [], targetedMisconceptionKey: null })
      .mockResolvedValueOnce({ questionText: "Recurrence targeted one", topic, hints: [], targetedMisconceptionKey: misconceptionKey })
      .mockResolvedValueOnce({ questionText: "Recurrence targeted two", topic, hints: [], targetedMisconceptionKey: misconceptionKey })
      .mockResolvedValueOnce({ questionText: "Recurrence relapse", topic, hints: [], targetedMisconceptionKey: null })
      .mockResolvedValueOnce({ questionText: "Recurrence targeted three", topic, hints: [], targetedMisconceptionKey: misconceptionKey })
      .mockResolvedValueOnce({ questionText: "Recurrence targeted four", topic, hints: [], targetedMisconceptionKey: misconceptionKey });
    const evaluateMock = vi.fn()
      .mockResolvedValueOnce({
        isCorrect: false,
        reasoningValid: false,
        misconceptionKey,
        misconceptionDescription: "Adds fraction numerators and denominators directly.",
        feedback: "Use a common denominator.",
      })
      .mockResolvedValueOnce({ isCorrect: true, reasoningValid: true, misconceptionKey: null, misconceptionDescription: null, feedback: "Good revision one." })
      .mockResolvedValueOnce({ isCorrect: true, reasoningValid: true, misconceptionKey: null, misconceptionDescription: null, feedback: "Good revision two." })
      .mockResolvedValueOnce({
        isCorrect: false,
        reasoningValid: false,
        misconceptionKey,
        misconceptionDescription: "Adds fraction numerators and denominators directly.",
        feedback: "The original mistake reappeared.",
      })
      .mockResolvedValueOnce({ isCorrect: true, reasoningValid: true, misconceptionKey: null, misconceptionDescription: null, feedback: "Good revision three." })
      .mockResolvedValueOnce({ isCorrect: true, reasoningValid: true, misconceptionKey: null, misconceptionDescription: null, feedback: "Mastered again." });

    installMocks({ generateQuestion: generateMock, evaluateAttempt: evaluateMock });

    const submit = async (questionId: string, answer: string) => request(app)
      .post("/api/tutor/submit")
      .set("Authorization", `Bearer ${studentAToken}`)
      .send({ questionId, studentAnswer: answer, studentReasoning: "I found a common denominator and showed each step." });
    const next = async () => request(app)
      .get(`/api/tutor/next-question?topic=${encodeURIComponent(topic)}`)
      .set("Authorization", `Bearer ${studentAToken}`);

    const q1 = await next();
    expect((await submit(q1.body.questionId, "2/5")).status).toBe(201);
    const q2 = await next();
    expect((await submit(q2.body.questionId, "3/4")).body.misconception.status).toBe("REINFORCING");
    const q3 = await next();
    expect((await submit(q3.body.questionId, "5/6")).body.misconception.status).toBe("MASTERED");
    await processAllCorrectionJobs(studentAId);

    const firstMastery = await prisma.misconceptionRecord.findFirst({
      where: { studentId: studentAId, topic, misconceptionKey },
    });
    expect(firstMastery?.status).toBe("MASTERED");
    expect(firstMastery?.masteryEventId).toBeTruthy();
    const firstEventId = firstMastery!.masteryEventId!;
    const firstJob = await prisma.correctionJob.findFirst({ where: { misconceptionRecordId: firstMastery!.id } });
    expect(firstJob?.status).toBe("COMPLETED");

    const q4 = await next();
    expect((await submit(q4.body.questionId, "2/5")).body.misconception.status).toBe("ACTIVE");
    const afterRelapse = await prisma.misconceptionRecord.findUnique({ where: { id: firstMastery!.id } });
    expect(afterRelapse?.masteryEventId).toBeNull();
    expect(afterRelapse?.masteredAt).toBeNull();
    expect(afterRelapse?.correctTargetedStreak).toBe(0);

    const q5 = await next();
    expect((await submit(q5.body.questionId, "3/4")).body.misconception.status).toBe("REINFORCING");
    const q6 = await next();
    expect((await submit(q6.body.questionId, "5/6")).body.misconception.status).toBe("MASTERED");
    await processAllCorrectionJobs(studentAId);

    const [finalRecord, events, jobs, attempts, dashboard] = await Promise.all([
      prisma.misconceptionRecord.findUnique({ where: { id: firstMastery!.id } }),
      prisma.masteryEvent.findMany({ where: { misconceptionRecordId: firstMastery!.id }, orderBy: { masteredAt: "asc" } }),
      prisma.correctionJob.findMany({ where: { misconceptionRecordId: firstMastery!.id }, orderBy: { createdAt: "asc" } }),
      prisma.attempt.count({ where: { studentId: studentAId, topic } }),
      import("../services/tutor.js").then(({ getStudentDashboard }) => getStudentDashboard(studentAId)),
    ]);
    expect(finalRecord?.status).toBe("MASTERED");
    expect(finalRecord?.masteryEventId).toBe(events[1]?.id);
    expect(events).toHaveLength(2);
    expect(events[0]?.id).toBe(firstEventId);
    expect(events[0]?.id).not.toBe(events[1]?.id);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]?.correctionId).not.toBe(jobs[1]?.correctionId);
    expect(jobs.every((job) => job.status === "COMPLETED")).toBe(true);
    expect(attempts).toBe(6);
    expect(dashboard.misconceptions.find((record) => record.id === finalRecord?.id)?.status).toBe("MASTERED");
    expect(dashboard.timeline.some((event) => event.type === "RELAPSE")).toBe(true);

    await prisma.generatedQuestion.deleteMany({ where: { studentId: studentAId, topic } });
    await prisma.attempt.deleteMany({ where: { studentId: studentAId, topic } });
    await prisma.misconceptionRecord.deleteMany({ where: { studentId: studentAId, topic } });
  });
});

// Milestone 3.5 specific tests - imports already at top
describe("Milestone 3.5: Stable masteryEventId and correctionId", () => {
  const suffix = Date.now() + "-m35";

  it("generates stable correctionId from misconceptionRecordId and masteryEventId", () => {
    const misconceptionRecordId = "miscon_123";
    const masteryEventId = "event_abc";

    const correctionId = generateCorrectionId(misconceptionRecordId, masteryEventId);

    expect(correctionId).toBe(`corr_${misconceptionRecordId}_${masteryEventId}`);
  });

  it("generates different correctionIds for different masteryEventIds", () => {
    const misconceptionRecordId = "miscon_123";

    const id1 = generateCorrectionId(misconceptionRecordId, "event_1");
    const id2 = generateCorrectionId(misconceptionRecordId, "event_2");

    expect(id1).not.toBe(id2);
    expect(id1).toBe("corr_miscon_123_event_1");
    expect(id2).toBe("corr_miscon_123_event_2");
  });
});

describe("Milestone 3.5: Retry timing and exhaustion", () => {
  it("calculates correct retry delays for 4 total attempts", () => {
    // After attempt 1 (initial), next retry delay is 30s
    expect(calculateNextRetryDelay(0)).toBe(30_000);
    // After attempt 2 (first failure), next retry at 2min
    expect(calculateNextRetryDelay(1)).toBe(120_000);
    // After attempt 3 (second failure), next retry at 10min
    expect(calculateNextRetryDelay(2)).toBe(600_000);
    // After attempt 4 (third failure), exhausted - no more retries
    expect(calculateNextRetryDelay(3)).toBeNull();
  });

  it("detects exhausted jobs after 4 attempts", () => {
    // attemptCount 0-3: not exhausted (we can still retry)
    expect(isJobExhausted(0)).toBe(false);
    expect(isJobExhausted(1)).toBe(false);
    expect(isJobExhausted(2)).toBe(false);
    expect(isJobExhausted(3)).toBe(false);
    // attemptCount 4+: exhausted (4 attempts done)
    expect(isJobExhausted(4)).toBe(true);
    expect(isJobExhausted(5)).toBe(true);
  });
});
