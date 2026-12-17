import { prisma } from "../db.js";
import { getAIProvider, type AttemptEvaluation } from "./ai.js";
import { recall, recall_batch_context, remember, recallBriefingAsContext } from "./memory.js";

const MAX_REGENERATION_ATTEMPTS = 3;
const RECENT_QUESTION_LOOKBACK = 5;
const MAX_CORRECTION_RETRIES = 3;

// Exponential backoff schedule: 30s, 2min, 10min
const RETRY_DELAYS_MS = [30_000, 120_000, 600_000];
const LOCK_TTL_MS = 60_000; // Lock expires after 60 seconds

/**
 * Deterministic correctionId for the same mastery event.
 * Uses misconceptionRecordId + a hash of the correction text to ensure same event always generates same ID.
 */
function generateCorrectionId(misconceptionRecordId: string, correctionText: string): string {
  // Simple hash of correction text to make ID deterministic for same event
  let hash = 0;
  for (let i = 0; i < correctionText.length; i++) {
    hash = ((hash << 5) - hash) + correctionText.charCodeAt(i);
    hash |= 0;
  }
  return `corr_${misconceptionRecordId}_${Math.abs(hash)}`;
}

/**
 * Calculates the next retry delay based on attempt count (exponential backoff).
 * Returns delay in milliseconds.
 */
function calculateNextRetryDelay(attemptCount: number): number {
  if (attemptCount < RETRY_DELAYS_MS.length) {
    return RETRY_DELAYS_MS[attemptCount];
  }
  return RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];
}

/**
 * Attempts to acquire a distributed lock on a correction job.
 * Returns true if lock acquired, false if already locked by another worker.
 */
async function acquireJobLock(jobId: string): Promise<boolean> {
  const now = new Date();
  const lockExpiresAt = new Date(now.getTime() + LOCK_TTL_MS);

  const result = await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      OR: [
        { lockExpiresAt: null },
        { lockExpiresAt: { lt: now } },
      ],
    },
    data: {
      lockExpiresAt,
    },
  });

  return result.count > 0;
}

/**
 * Releases the lock on a correction job.
 */
async function releaseJobLock(jobId: string): Promise<void> {
  await prisma.correctionJob.update({
    where: { id: jobId },
    data: { lockExpiresAt: null },
  });
}

/**
 * Creates a correction job for a misconception that has been mastered.
 * Uses deterministic correctionId for idempotency.
 */
async function createCorrectionJob(
  studentId: string,
  misconceptionRecordId: string,
  correctionId: string,
  geniffySourceId: string | null,
  geniffyMemoryId: number | null
): Promise<void> {
  const now = new Date();
  const nextRetryAt = new Date(now.getTime() + RETRY_DELAYS_MS[0]); // First retry at 30s

  await prisma.correctionJob.create({
    data: {
      misconceptionRecordId,
      correctionId,
      status: "PENDING",
      attemptCount: 0,
      geniffySourceId,
      geniffyMemoryId,
      nextRetryAt,
    },
  });
}

/**
 * Process all pending/failed correction jobs for a student synchronously.
 * Used in tests to wait for corrections to complete.
 */
export async function processAllCorrectionJobs(studentId: string): Promise<void> {
  const misconceptionRecords = await prisma.misconceptionRecord.findMany({
    where: { studentId },
    select: { id: true },
  });

  for (const record of misconceptionRecords) {
    const jobs = await prisma.correctionJob.findMany({
      where: {
        misconceptionRecordId: record.id,
        status: { in: ["PENDING", "FAILED"] },
      },
      orderBy: { attemptCount: "asc" },
    });

    for (const job of jobs) {
      if (job.attemptCount >= MAX_CORRECTION_RETRIES) continue;

      // Get the misconception record for correction text
      const record = await prisma.misconceptionRecord.findUnique({
        where: { id: job.misconceptionRecordId },
        select: { misconceptionKey: true },
      });
      if (!record) continue;

      const correctionText = `Mastered (${record.misconceptionKey}): Corrected via job ${job.id}`;

      try {
        await processCorrectionJob(
          {
            id: job.id,
            correctionId: job.correctionId,
            misconceptionRecordId: job.misconceptionRecordId,
            attemptCount: job.attemptCount,
            geniffySourceId: job.geniffySourceId,
            geniffyMemoryId: job.geniffyMemoryId,
          },
          correctionText,
          new Date()
        );
      } catch {
        // Ignore errors - job will be marked FAILED
      }
    }
  }
}

/**
 * Attempts to resolve the Geniffy memory ID from the stored source ID
 * by iterating through the student's memories.
 */
async function resolveGeniffyMemoryId(studentId: string, geniffySourceId: string): Promise<number | null> {
  const mem = (await import("./memory.js")).space_for(studentId);
  for await (const memory of mem.memories.iterate()) {
    if (memory.source?.id === geniffySourceId) {
      return memory.id;
    }
  }
  return null;
}

/**
 * Executes a Geniffy correction for a mastered misconception.
 * Returns the result or throws on failure.
 */
async function executeGeniffyCorrection(
  studentId: string,
  correctionId: string,
  geniffySourceId: string,
  geniffyMemoryId: number | null,
  correctionText: string,
  attemptDate: Date
): Promise<{ geniffySourceId: string; geniffyMemoryId: number | null }> {
  // If we don't have a memory ID, try to resolve it from the source ID
  let actualMemoryId = geniffyMemoryId;
  if (actualMemoryId == null && geniffySourceId) {
    actualMemoryId = await resolveGeniffyMemoryId(studentId, geniffySourceId);
  }

  if (actualMemoryId == null) {
    throw new Error(`Cannot execute Geniffy correction: no memory ID available for correctionId ${correctionId}`);
  }

  // Execute the correction via Geniffy
  const mem = (await import("./memory.js")).space_for(studentId);
  const correctionResult = await mem.memories.correct(actualMemoryId, correctionText);
  await mem.sources.wait(correctionResult.source.id);
  const updatedMemoryId = await resolveGeniffyMemoryId(studentId, correctionResult.source.id);

  return {
    geniffySourceId: correctionResult.source.id,
    geniffyMemoryId: updatedMemoryId ?? correctionResult.id,
  };
}

/**
 * Processes a single correction job.
 * Returns true if the job was completed, false if it should be retried, throws if it should be marked FAILED.
 */
async function processCorrectionJob(
  job: {
    id: string;
    correctionId: string;
    misconceptionRecordId: string;
    attemptCount: number;
    geniffySourceId: string | null;
    geniffyMemoryId: number | null;
  },
  correctionText: string,
  attemptDate: Date
): Promise<{ completed: boolean; result?: { geniffySourceId: string; geniffyMemoryId: number | null }; error?: string }> {
  try {
    // Increment attempt count
    await prisma.correctionJob.update({
      where: { id: job.id },
      data: {
        attemptCount: { increment: 1 },
        lastAttemptAt: new Date(),
      },
    });

    // Get the student ID from the misconception record
    const misconceptionRecord = await prisma.misconceptionRecord.findUnique({
      where: { id: job.misconceptionRecordId },
      select: { studentId: true },
    });

    if (!misconceptionRecord) {
      throw new Error(`Misconception record ${job.misconceptionRecordId} not found`);
    }

    // Execute the Geniffy correction
    const result = await executeGeniffyCorrection(
      misconceptionRecord.studentId,
      job.correctionId,
      job.geniffySourceId ?? "",
      job.geniffyMemoryId ?? null,
      correctionText,
      attemptDate
    );

    // Mark as COMPLETED
    await prisma.correctionJob.update({
      where: { id: job.id },
      data: {
        status: "COMPLETED",
        geniffySourceId: result.geniffySourceId,
        geniffyMemoryId: result.geniffyMemoryId,
        errorMessage: null,
      },
    });

    return { completed: true, result };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    // Check if we should retry
    if (job.attemptCount + 1 < MAX_CORRECTION_RETRIES) {
      // Mark as FAILED for retry
      await prisma.correctionJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          errorMessage,
        },
      });
      return { completed: false, error: errorMessage };
    } else {
      // Max retries reached - mark as permanently FAILED
      await prisma.correctionJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          errorMessage: `Max retries reached: ${errorMessage}`,
        },
      });
      throw error;
    }
  }
}

/**
 * Creates or updates a correction job and attempts to process it immediately.
 * Returns the correction job status and result.
 */
async function handleMasteryCorrection(
  studentId: string,
  targetRecord: {
    id: string;
    misconceptionKey: string;
    geniffySourceId: string | null;
    geniffyMemoryId: number | null;
  },
  correctionText: string,
  attemptDate: Date
): Promise<{ geniffySourceId: string | null; geniffyMemoryId: number | null }> {
  const correctionId = `corr_${targetRecord.id}_${attemptDate.toISOString()}`;

  // Create or find existing correction job (idempotent)
  let correctionJob = await prisma.correctionJob.findUnique({
    where: { correctionId },
  });

  if (!correctionJob) {
    await createCorrectionJob(studentId, targetRecord.id, correctionId, targetRecord.geniffySourceId, targetRecord.geniffyMemoryId);
    correctionJob = (await prisma.correctionJob.findUnique({
      where: { correctionId },
    }))!;
  }

  // If already COMPLETED, just return the stored result
  if (correctionJob.status === "COMPLETED") {
    return {
      geniffySourceId: correctionJob.geniffySourceId,
      geniffyMemoryId: correctionJob.geniffyMemoryId,
    };
  }

  // If PENDING or FAILED, attempt to process
  if (correctionJob.status === "PENDING" || correctionJob.status === "FAILED") {
    const result = await processCorrectionJob(
      {
        id: correctionJob.id,
        correctionId: correctionJob.correctionId,
        misconceptionRecordId: correctionJob.misconceptionRecordId,
        attemptCount: correctionJob.attemptCount,
        geniffySourceId: correctionJob.geniffySourceId,
        geniffyMemoryId: correctionJob.geniffyMemoryId,
      },
      correctionText,
      attemptDate
    );

    if (result.completed) {
      return { geniffySourceId: result.result!.geniffySourceId, geniffyMemoryId: result.result!.geniffyMemoryId };
    }
    // If not completed (needs retry), return null to indicate pending
    // The application mastery status is still updated to MASTERED
    return { geniffySourceId: null, geniffyMemoryId: null };
  }

  // COMPLETED already handled above
  return { geniffySourceId: correctionJob.geniffySourceId, geniffyMemoryId: correctionJob.geniffyMemoryId };
}

function normalizeQuestionText(questionText: string): string {
  return questionText
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[?!.]/g, "")
    .trim();
}

function extractMathExpression(questionText: string): string | null {
  const fractionRegex = /(\d+\/\d+|\d+\s+\d+\/\d+)\s*[\+\-\*\/]\s*(\d+\/\d+|\d+\s+\d+\/\d+)/g;
  const matches = questionText.match(fractionRegex);
  if (matches) {
    return matches.join(" ").toLowerCase().replace(/\s+/g, " ");
  }
  const simpleMathRegex = /(\d+)\s*[\+\-\*\/]\s*(\d+)/g;
  const simpleMatches = questionText.match(simpleMathRegex);
  if (simpleMatches) {
    return simpleMatches.join(" ").toLowerCase().replace(/\s+/g, " ");
  }
  return null;
}

async function isDuplicateQuestion(
  studentId: string,
  targetMisconceptionId: string | null,
  newQuestionText: string,
  topic: string
): Promise<boolean> {
  const recentQuestions = await prisma.generatedQuestion.findMany({
    where: {
      studentId,
      topic,
      ...(targetMisconceptionId ? { targetMisconceptionId } : { isTargeted: false }),
    },
    orderBy: { createdAt: "desc" },
    take: RECENT_QUESTION_LOOKBACK,
    select: { questionText: true },
  });

  const newNormalized = normalizeQuestionText(newQuestionText);
  const newMathExpr = extractMathExpression(newQuestionText);

  for (const recent of recentQuestions) {
    const recentNormalized = normalizeQuestionText(recent.questionText);
    if (newNormalized === recentNormalized) {
      return true;
    }
    if (newMathExpr) {
      const recentMathExpr = extractMathExpression(recent.questionText);
      if (recentMathExpr && newMathExpr === recentMathExpr) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Fetches all misconception records for a student/topic/batch grouped by status.
 * SQLite is the authoritative source for misconception status.
 */
async function getMisconceptionsByStatus(
  studentId: string,
  batchId: string,
  topic: string
): Promise<{
  active: Array<{ misconceptionKey: string; description: string; correctTargetedStreak: number }>;
  reinforcing: Array<{ misconceptionKey: string; description: string; correctTargetedStreak: number }>;
  mastered: Array<{ misconceptionKey: string; description: string; correctTargetedStreak: number }>;
}> {
  const records = await prisma.misconceptionRecord.findMany({
    where: {
      studentId,
      batchId,
      topic,
    },
    select: {
      misconceptionKey: true,
      description: true,
      status: true,
      correctTargetedStreak: true,
    },
  });

  return {
    active: records
      .filter((r) => r.status === "ACTIVE")
      .map((r) => ({
        misconceptionKey: r.misconceptionKey,
        description: r.description,
        correctTargetedStreak: r.correctTargetedStreak,
      })),
    reinforcing: records
      .filter((r) => r.status === "REINFORCING")
      .map((r) => ({
        misconceptionKey: r.misconceptionKey,
        description: r.description,
        correctTargetedStreak: r.correctTargetedStreak,
      })),
    mastered: records
      .filter((r) => r.status === "MASTERED")
      .map((r) => ({
        misconceptionKey: r.misconceptionKey,
        description: r.description,
        correctTargetedStreak: r.correctTargetedStreak,
      })),
  };
}

export class TutorError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface StudentDashboardResult {
  stats: {
    totalAttempts: number;
    activeMisconceptions: number;
    reinforcingMisconceptions: number;
    masteredMisconceptions: number;
  };
  misconceptions: Array<{
    id: string;
    topic: string;
    misconceptionKey: string;
    description: string;
    status: string;
    correctTargetedStreak: number;
    lastSeenAt: string;
    masteredAt: string | null;
  }>;
  attempts: Array<{
    id: string;
    topic: string;
    questionText: string;
    studentAnswer: string;
    studentReasoning: string;
    isCorrect: boolean;
    reasoningValid: boolean;
    aiFeedback: string;
    isTargeted: boolean;
    createdAt: string;
  }>;
}

export async function getStudentDashboard(
  studentId: string
): Promise<StudentDashboardResult> {
  const [misconceptions, attempts, totalAttempts] = await Promise.all([
    prisma.misconceptionRecord.findMany({
      where: { studentId },
      orderBy: { lastSeenAt: "desc" },
    }),
    prisma.attempt.findMany({
      where: { studentId },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
    prisma.attempt.count({ where: { studentId } }),
  ]);

  return {
    stats: {
      totalAttempts,
      activeMisconceptions: misconceptions.filter((m) => m.status === "ACTIVE").length,
      reinforcingMisconceptions: misconceptions.filter((m) => m.status === "REINFORCING").length,
      masteredMisconceptions: misconceptions.filter((m) => m.status === "MASTERED").length,
    },
    misconceptions: misconceptions.map((m) => ({
      id: m.id,
      topic: m.topic,
      misconceptionKey: m.misconceptionKey,
      description: m.description,
      status: m.status,
      correctTargetedStreak: m.correctTargetedStreak,
      lastSeenAt: m.lastSeenAt.toISOString(),
      masteredAt: m.masteredAt ? m.masteredAt.toISOString() : null,
    })),
    attempts: attempts.map((a) => ({
      id: a.id,
      topic: a.topic,
      questionText: a.questionText,
      studentAnswer: a.studentAnswer,
      studentReasoning: a.studentReasoning,
      isCorrect: a.isCorrect,
      reasoningValid: a.reasoningValid,
      aiFeedback: a.aiFeedback,
      isTargeted: a.isTargeted,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export interface NextQuestionResult {
  questionId: string;
  questionText: string;
  topic: string;
  hints: string[];
  isTargeted: boolean;
  targetMisconceptionId: string | null;
  targetMisconceptionKey: string | null;
  briefingUsed: string;
}

export async function getNextQuestion(
  studentId: string,
  topic: string,
  language: "en" | "bn" = "en"
): Promise<NextQuestionResult> {
  const enrollment = await prisma.enrollment.findFirst({
    where: { studentId },
    orderBy: { joinedAt: "asc" },
  });
  if (!enrollment) {
    throw new TutorError(400, "Student is not enrolled in any batch");
  }

  // SQLite is authoritative: fetch all misconceptions grouped by status
  const { active, reinforcing, mastered } = await getMisconceptionsByStatus(
    studentId,
    enrollment.batchId,
    topic
  );

  // Build the authoritative activeMisconceptions list for the AI
  // Only ACTIVE and REINFORCING are candidates for revision targeting
  const activeMisconceptions = [
    ...active.map((m) => ({
      misconceptionKey: m.misconceptionKey,
      description: m.description,
      status: "ACTIVE" as const,
      correctTargetedStreak: m.correctTargetedStreak,
    })),
    ...reinforcing.map((m) => ({
      misconceptionKey: m.misconceptionKey,
      description: m.description,
      status: "REINFORCING" as const,
      correctTargetedStreak: m.correctTargetedStreak,
    })),
  ];

  // Retrieve student memories via Geniffy briefing (historical context only)
  const studentBriefing = await recallBriefingAsContext(studentId, topic);
  const batchContext = await recall_batch_context(enrollment.batchId, topic).catch(
    () => ""
  );

  // Find an active or reinforcing misconception on this topic to target.
  // MASTERED misconceptions are explicitly excluded from targeting.
  const targetRecord = await prisma.misconceptionRecord.findFirst({
    where: {
      studentId,
      batchId: enrollment.batchId,
      topic,
      status: { in: ["ACTIVE", "REINFORCING"] },
    },
    orderBy: { lastSeenAt: "desc" },
  });

  const ai = getAIProvider();
  let generated = await ai.generateQuestion({
    topic,
    language,
    studentBriefing,
    batchContext,
    activeMisconceptions,
    targetMisconception: targetRecord
      ? {
          misconceptionKey: targetRecord.misconceptionKey,
          description: targetRecord.description,
          status: targetRecord.status as "ACTIVE" | "REINFORCING",
          correctTargetedStreak: targetRecord.correctTargetedStreak,
        }
      : null,
  });

  const isTargeted = Boolean(targetRecord);
  const targetMisconceptionId = targetRecord?.id ?? null;

  // Check for duplicate questions and regenerate if needed
  let attempts = 0;
  while (
    attempts < MAX_REGENERATION_ATTEMPTS &&
    (await isDuplicateQuestion(studentId, targetMisconceptionId, generated.questionText, topic))
  ) {
    attempts++;
    generated = await ai.generateQuestion({
      topic,
      language,
      studentBriefing,
      batchContext,
      activeMisconceptions,
      targetMisconception: targetRecord
        ? {
            misconceptionKey: targetRecord.misconceptionKey,
            description: targetRecord.description,
            status: targetRecord.status as "ACTIVE" | "REINFORCING",
            correctTargetedStreak: targetRecord.correctTargetedStreak,
          }
        : null,
    });
  }

  // Persist generated question server-side so submission derives targeting exclusively from DB.
  const savedQuestion = await prisma.generatedQuestion.create({
    data: {
      studentId,
      batchId: enrollment.batchId,
      topic: generated.topic,
      questionText: generated.questionText,
      isTargeted,
      targetMisconceptionId,
    },
  });

  return {
    questionId: savedQuestion.id,
    questionText: savedQuestion.questionText,
    topic: savedQuestion.topic,
    hints: generated.hints,
    isTargeted,
    targetMisconceptionId,
    targetMisconceptionKey: targetRecord?.misconceptionKey ?? generated.targetedMisconceptionKey,
    briefingUsed: studentBriefing,
  };
}

export interface SubmitAttemptInput {
  questionId: string;
  studentAnswer: string;
  studentReasoning: string;
  language?: "en" | "bn";
}

export interface SubmitAttemptResult {
  attemptId: string;
  evaluation: AttemptEvaluation;
  misconception: {
    id: string;
    misconceptionKey: string;
    status: string;
    correctTargetedStreak: number;
  } | null;
}

export async function submitAttempt(
  studentId: string,
  input: SubmitAttemptInput
): Promise<SubmitAttemptResult> {
  const language = input.language ?? "en";

  const storedQuestion = await prisma.generatedQuestion.findUnique({
    where: { id: input.questionId },
  });

  if (!storedQuestion) {
    throw new TutorError(404, "Question not found");
  }

  if (storedQuestion.studentId !== studentId) {
    throw new TutorError(403, "You do not own this question");
  }

  if (storedQuestion.usedAt !== null) {
    throw new TutorError(409, "This question has already been submitted");
  }

  // Atomically claim the question so concurrent/repeated submissions cannot reuse it.
  const claimResult = await prisma.generatedQuestion.updateMany({
    where: {
      id: storedQuestion.id,
      studentId,
      usedAt: null,
    },
    data: { usedAt: new Date() },
  });

  if (claimResult.count === 0) {
    throw new TutorError(409, "This question has already been submitted");
  }

  const { batchId, topic, questionText, isTargeted, targetMisconceptionId } =
    storedQuestion;

  const ai = getAIProvider();
  const evaluation = await ai.evaluateAttempt({
    topic,
    questionText,
    studentAnswer: input.studentAnswer,
    studentReasoning: input.studentReasoning,
    language,
  });

  const attemptDate = new Date();
  let updatedMisconception: {
    id: string;
    misconceptionKey: string;
    status: string;
    correctTargetedStreak: number;
  } | null = null;
  let attemptGeniffySourceId: string | null = null;
  let attemptGeniffyMemoryId: number | null = null;
  let resolvedTargetMisconceptionId = targetMisconceptionId;

  // Deterministic two-consecutive-correct-answer mastery state machine
  if (isTargeted && targetMisconceptionId) {
    const targetRecord = await prisma.misconceptionRecord.findFirst({
      where: {
        id: targetMisconceptionId,
        studentId,
        batchId,
      },
    });

    if (targetRecord) {
      if (evaluation.isCorrect && evaluation.reasoningValid) {
        const nextStreak = targetRecord.correctTargetedStreak + 1;

        if (nextStreak === 1) {
          const updated = await prisma.misconceptionRecord.update({
            where: { id: targetRecord.id },
            data: {
              status: "REINFORCING",
              correctTargetedStreak: 1,
              lastSeenAt: attemptDate,
            },
          });
          updatedMisconception = {
            id: updated.id,
            misconceptionKey: updated.misconceptionKey,
            status: updated.status,
            correctTargetedStreak: updated.correctTargetedStreak,
          };
        } else {
          // Second consecutive correct targeted answer with valid reasoning -> MASTERED
          // Create/update correction job with PENDING/COMPLETED/FAILED tracking
          const correctionText = `Mastered (${targetRecord.misconceptionKey}): Student answered ${questionText} correctly with valid reasoning: ${input.studentReasoning}`;
          const correctionResult = await handleMasteryCorrection(
            studentId,
            {
              id: targetRecord.id,
              misconceptionKey: targetRecord.misconceptionKey,
              geniffySourceId: targetRecord.geniffySourceId,
              geniffyMemoryId: targetRecord.geniffyMemoryId,
            },
            correctionText,
            attemptDate
          );

          // Always update mastery status in SQLite (application is authoritative)
          // Geniffy correction happens asynchronously via correction job
          const correctedSourceId = correctionResult.geniffySourceId ?? targetRecord.geniffySourceId;
          const correctedMemoryId = correctionResult.geniffyMemoryId ?? targetRecord.geniffyMemoryId;

          const updated = await prisma.misconceptionRecord.update({
            where: { id: targetRecord.id },
            data: {
              status: "MASTERED",
              correctTargetedStreak: nextStreak,
              masteredAt: attemptDate,
              lastSeenAt: attemptDate,
              geniffySourceId: correctedSourceId,
              geniffyMemoryId: correctedMemoryId,
            },
          });
          updatedMisconception = {
            id: updated.id,
            misconceptionKey: updated.misconceptionKey,
            status: updated.status,
            correctTargetedStreak: updated.correctTargetedStreak,
          };
        }
      } else {
        // Targeted attempt failed or invalid reasoning: reset ONLY this misconception's streak
        const memText =
          `Date: ${attemptDate.toISOString()} | Topic: ${topic} | Question: ${questionText} | ` +
          `Incorrect Answer: ${input.studentAnswer} | Reasoning: ${input.studentReasoning} | ` +
          `Misconception: ${targetRecord.misconceptionKey} (${targetRecord.description}) | ` +
          `AttemptId: ${input.questionId}`;

        const savedMem = await remember(studentId, {
          text: memText,
          attemptDate,
          attemptId: input.questionId, // deduplicate by question ID
        });
        attemptGeniffySourceId = savedMem.geniffySourceId;
        attemptGeniffyMemoryId = savedMem.geniffyMemoryId;

        const updated = await prisma.misconceptionRecord.update({
          where: { id: targetRecord.id },
          data: {
            status: "ACTIVE",
            correctTargetedStreak: 0,
            lastSeenAt: attemptDate,
            geniffySourceId: savedMem.geniffySourceId,
            geniffyMemoryId: savedMem.geniffyMemoryId ?? targetRecord.geniffyMemoryId,
          },
        });
        updatedMisconception = {
          id: updated.id,
          misconceptionKey: updated.misconceptionKey,
          status: updated.status,
          correctTargetedStreak: updated.correctTargetedStreak,
        };
      }
    }
  } else if ((!evaluation.isCorrect || !evaluation.reasoningValid) && evaluation.misconceptionKey) {
    // Non-targeted attempt diagnosed a misconception: save to Geniffy & reset ONLY that misconceptionKey
    const description =
      evaluation.misconceptionDescription ??
      `Misconception ${evaluation.misconceptionKey} on ${topic}`;

    const memText =
      `Date: ${attemptDate.toISOString()} | Topic: ${topic} | Question: ${questionText} | ` +
      `Incorrect Answer: ${input.studentAnswer} | Reasoning: ${input.studentReasoning} | ` +
      `Misconception: ${evaluation.misconceptionKey} (${description}) | ` +
      `AttemptId: ${input.questionId}`;

    const savedMem = await remember(studentId, {
      text: memText,
      attemptDate,
      attemptId: input.questionId, // deduplicate by question ID
    });
    attemptGeniffySourceId = savedMem.geniffySourceId;
    attemptGeniffyMemoryId = savedMem.geniffyMemoryId;

    const upserted = await prisma.misconceptionRecord.upsert({
      where: {
        studentId_batchId_misconceptionKey: {
          studentId,
          batchId,
          misconceptionKey: evaluation.misconceptionKey,
        },
      },
      update: {
        description,
        status: "ACTIVE",
        correctTargetedStreak: 0,
        lastSeenAt: attemptDate,
        masteredAt: null,
        geniffySourceId: savedMem.geniffySourceId,
        geniffyMemoryId: savedMem.geniffyMemoryId,
      },
      create: {
        studentId,
        batchId,
        topic,
        misconceptionKey: evaluation.misconceptionKey,
        description,
        status: "ACTIVE",
        correctTargetedStreak: 0,
        lastSeenAt: attemptDate,
        geniffySourceId: savedMem.geniffySourceId,
        geniffyMemoryId: savedMem.geniffyMemoryId,
      },
    });

    resolvedTargetMisconceptionId = upserted.id;
    updatedMisconception = {
      id: upserted.id,
      misconceptionKey: upserted.misconceptionKey,
      status: upserted.status,
      correctTargetedStreak: upserted.correctTargetedStreak,
    };
  }

  const attempt = await prisma.attempt.create({
    data: {
      studentId,
      batchId,
      topic,
      questionText,
      studentAnswer: input.studentAnswer,
      studentReasoning: input.studentReasoning,
      isCorrect: evaluation.isCorrect,
      reasoningValid: evaluation.reasoningValid,
      aiFeedback: evaluation.feedback,
      isTargeted,
      targetMisconceptionId: resolvedTargetMisconceptionId,
      language,
      geniffySourceId: attemptGeniffySourceId,
      geniffyMemoryId: attemptGeniffyMemoryId,
      createdAt: attemptDate,
    },
  });

  return {
    attemptId: attempt.id,
    evaluation,
    misconception: updatedMisconception,
  };
}
