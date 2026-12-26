import { prisma } from "../db.js";
import { getAIProvider, type AttemptEvaluation } from "./ai.js";
import { collectMemories, recall, recall_batch_context, remember, recallBriefingAsContext, stripBriefingPromptHeader, space_for } from "./memory.js";
import { withDeadline, withRetry } from "../lib/retry.js";
import { translateTextsWithStatus } from "./translation.js";
import { createHmac, randomUUID, timingSafeEqual } from "crypto";

const MAX_REGENERATION_ATTEMPTS = 3;
const RECENT_QUESTION_LOOKBACK = 5;
const MAX_TOTAL_ATTEMPTS = 4; // 4 total attempts: 1 initial + 3 retries

// Exponential backoff schedule: 30s, 2min, 10min
const RETRY_DELAYS_MS = [30_000, 120_000, 600_000];
const LOCK_TTL_MS = 60_000; // Lock expires after 60 seconds
const LEASE_RENEWAL_INTERVAL_MS = 20_000; // Renew lease every 20 seconds during long operations

/**
 * Generates a stable correctionId using masteryEventId.
 * Format: corr_${misconceptionRecordId}_${masteryEventId}
 */
export function generateCorrectionId(misconceptionRecordId: string, masteryEventId: string): string {
  return `corr_${misconceptionRecordId}_${masteryEventId}`;
}

/**
 * Calculates the next retry delay based on attempt count.
 * Attempt 0 (initial): no delay, process immediately
 * Attempt 1: 30 seconds
 * Attempt 2: 2 minutes
 * Attempt 3: 10 minutes
 * After attempt 3 (4th total): exhausted, no retry
 * Returns delay in milliseconds.
 */
export function calculateNextRetryDelay(attemptCount: number): number | null {
  // attemptCount is 0-indexed, so after 4 attempts (0,1,2,3) we're exhausted
  if (attemptCount >= MAX_TOTAL_ATTEMPTS - 1) {
    return null; // Exhausted - no more retries
  }
  // attemptCount 0 -> first retry (30s), 1 -> second retry (2min), 2 -> third retry (10min)
  return RETRY_DELAYS_MS[attemptCount] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];
}

/**
 * Worker token type for distributed lock ownership.
 */
export type WorkerToken = string;

/**
 * Attempts to acquire a distributed lock on a correction job.
 * Returns the workerToken if lock acquired, null if already locked by another worker.
 */
export async function acquireJobLock(jobId: string): Promise<WorkerToken | null> {
  const now = new Date();
  const lockExpiresAt = new Date(now.getTime() + LOCK_TTL_MS);
  const workerToken = randomUUID();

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
      workerToken,
    },
  });

  if (result.count === 0) {
    return null;
  }

  // Verify we own the lock by reading back
  const job = await prisma.correctionJob.findUnique({
    where: { id: jobId },
    select: { workerToken: true },
  });

  return job?.workerToken === workerToken ? workerToken : null;
}

/**
 * Releases the lock on a correction job.
 * Only releases if the provided workerToken matches the current lock owner.
 * This prevents a worker that lost its lease from releasing another worker's job.
 */
export async function releaseJobLock(jobId: string, workerToken: WorkerToken): Promise<void> {
  await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      workerToken, // Only update if we own the lock
    },
    data: {
      lockExpiresAt: null,
      workerToken: null,
    },
  });
}

/**
 * Renews the lease on a correction job by extending its lock expiration.
 * Returns true if the lease was renewed successfully, false if the lock was lost.
 */
export async function renewLease(jobId: string, workerToken: WorkerToken): Promise<boolean> {
  const now = new Date();
  const newLockExpiresAt = new Date(now.getTime() + LOCK_TTL_MS);

  const result = await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      workerToken, // Only update if we still own the lock
      lockExpiresAt: { gte: now }, // Only renew if lock is still valid
    },
    data: {
      lockExpiresAt: newLockExpiresAt,
    },
  });

  return result.count > 0;
}

/**
 * Checks if a job is exhausted and should not be retried.
 */
export function isJobExhausted(attemptCount: number): boolean {
  return attemptCount >= MAX_TOTAL_ATTEMPTS;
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
        exhaustedAt: null, // Skip exhausted jobs
      },
      orderBy: { attemptCount: "asc" },
    });

    for (const job of jobs) {
      // Skip exhausted jobs
      if (isJobExhausted(job.attemptCount)) continue;

      // Get the misconception record for correction text
      const misconception = await prisma.misconceptionRecord.findUnique({
        where: { id: job.misconceptionRecordId },
        select: { misconceptionKey: true },
      });
      if (!misconception) continue;

       const correctionText = `CorrectionId: ${job.correctionId} | MasteryEventId: ${job.masteryEventId ?? "unknown"} | ` +
         `MisconceptionRecordId: ${job.misconceptionRecordId} | Mastered (${misconception.misconceptionKey}): Corrected via job ${job.id}`;

      try {
        await processCorrectionJob({
          id: job.id,
          correctionId: job.correctionId,
          masteryEventId: job.masteryEventId,
          misconceptionRecordId: job.misconceptionRecordId,
          attemptCount: job.attemptCount,
          geniffySourceId: job.geniffySourceId,
          geniffyMemoryId: job.geniffyMemoryId,
        }, correctionText, new Date());
      } catch {
        // Ignore errors - job will be marked FAILED or exhausted
      }
    }
  }
}

/**
 * Attempts to resolve the Geniffy memory ID from the stored source ID
 * by iterating through the student's memories.
 */
async function resolveGeniffyMemoryId(studentId: string, geniffySourceId: string): Promise<number | null> {
  const mem = space_for(studentId);
  for (const memory of await collectMemories(mem)) {
    if (memory.source?.id === geniffySourceId) return memory.id;
  }
  return null;
}

/**
 * Checks if a correction with the given correctionId has already been applied.
 * This implements idempotency by checking Geniffy memory history.
 */
async function checkCorrectionExists(
  studentId: string,
  correctionId: string
): Promise<boolean> {
  const mem = space_for(studentId);
  for (const memory of await collectMemories(mem)) {
    if (memory.text?.includes(`CorrectionId: ${correctionId}`)) return true;
  }
  return false;
}

/**
 * Executes a Geniffy correction for a mastered misconception.
 * Returns the result or throws on failure.
 * Includes idempotency marker in correction text.
 */
async function executeGeniffyCorrection(
  studentId: string,
  correctionId: string,
  geniffySourceId: string,
  geniffyMemoryId: number | null,
  correctionText: string,
  attemptDate: Date
): Promise<{ geniffySourceId: string; geniffyMemoryId: number | null }> {
  return withRetry(
    () => executeGeniffyCorrectionOnce(studentId, correctionId, geniffySourceId, geniffyMemoryId, correctionText, attemptDate),
    { label: "geniffy-correct" }
  );
}

async function executeGeniffyCorrectionOnce(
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

  // Check for existing correction (idempotency)
  if (await checkCorrectionExists(studentId, correctionId)) {
    // Already corrected - return the source ID to indicate completion
    return {
      geniffySourceId,
      geniffyMemoryId: actualMemoryId,
    };
  }

  // Execute the correction via Geniffy
  const mem = space_for(studentId);
  const correctionResult = await mem.memories.correct(actualMemoryId, correctionText);
  await withRetry(() => mem.sources.wait(correctionResult.source.id), { label: "geniffy-wait" });
  const updatedMemoryId = await resolveGeniffyMemoryId(studentId, correctionResult.source.id);

  return {
    geniffySourceId: correctionResult.source.id,
    geniffyMemoryId: updatedMemoryId ?? correctionResult.id,
  };
}

/**
 * Processes a single correction job.
 * Attempts 1, 2, 3, 4 with delays 0s, 30s, 2min, 10min.
 * After 4th failure, marks as exhausted and never retries.
 */
export async function processCorrectionJob(
  job: {
    id: string;
    correctionId: string;
    masteryEventId?: string | null;
    misconceptionRecordId: string;
    attemptCount: number;
    geniffySourceId: string | null;
    geniffyMemoryId: number | null;
  },
  correctionText: string,
  attemptDate: Date
): Promise<{ completed: boolean; result?: { geniffySourceId: string; geniffyMemoryId: number | null }; error?: string }> {
  try {
    // Increment attempt count (attempt 1 of 4)
    const newAttemptCount = job.attemptCount + 1;
    await prisma.correctionJob.update({
      where: { id: job.id },
      data: {
        attemptCount: newAttemptCount,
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
    await prisma.$transaction([
      prisma.correctionJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          geniffySourceId: result.geniffySourceId,
          geniffyMemoryId: result.geniffyMemoryId,
          errorMessage: null,
        },
      }),
      ...(job.masteryEventId ? [
        prisma.masteryEvent.update({
          where: { id: job.masteryEventId },
          data: {
            geniffySourceId: result.geniffySourceId,
            geniffyMemoryId: result.geniffyMemoryId,
          },
        }),
      ] : []),
    ]);

    return { completed: true, result };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    // Check if we've reached 4 total attempts
    const updatedAttemptCount = job.attemptCount + 1;
    if (isJobExhausted(updatedAttemptCount)) {
      // Mark as exhausted - never retry
      await prisma.correctionJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          exhaustedAt: new Date(),
          nextRetryAt: null,
          errorMessage: `Job exhausted after ${MAX_TOTAL_ATTEMPTS} attempts: ${errorMessage}`,
        },
      });
      return { completed: false, error: `Exhausted: ${errorMessage}` };
    }

    // Calculate next retry delay based on attemptCount
    // After attempt 1: retry in 30s (attempt 2)
    // After attempt 2: retry in 2min (attempt 3)
    // After attempt 3: retry in 10min (attempt 4)
    const retryDelay = RETRY_DELAYS_MS[updatedAttemptCount - 1] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];
    const nextRetryAt = new Date(attemptDate.getTime() + retryDelay);

    // Mark as FAILED for retry
    await prisma.correctionJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        errorMessage,
        nextRetryAt,
      },
    });
    return { completed: false, error: errorMessage };
  }
}

/**
 * Finds an existing correction job by correctionId (for idempotency).
 * Checks Geniffy history for the CorrectionId marker.
 */
async function findExistingCorrectionJobByMarker(
  studentId: string,
  correctionId: string
): Promise<{ jobId: string | null; geniffySourceId: string | null; geniffyMemoryId: number | null } | null> {
  // Check if a job with this correctionId already exists
  const existingJob = await prisma.correctionJob.findUnique({
    where: { correctionId },
    select: { id: true, geniffySourceId: true, geniffyMemoryId: true },
  });

  if (existingJob) {
    return {
      jobId: existingJob.id,
      geniffySourceId: existingJob.geniffySourceId,
      geniffyMemoryId: existingJob.geniffyMemoryId,
    };
  }

  // Check Geniffy history for the marker to verify idempotency
  try {
    const mem = (await import("./memory.js")).space_for(studentId);
    for (const memory of await collectMemories(mem)) {
      if (memory.text?.includes(`CorrectionId: ${correctionId}`)) {
        // Marker found in Geniffy - job was processed, try to find by related logic
        return {
          jobId: null,
          geniffySourceId: memory.source?.id ?? null,
          geniffyMemoryId: memory.id,
        };
      }
    }
  } catch {
    // Ignore errors in idempotency check
  }

  return null;
}

/**
 * Creates a correction job for a mastered misconception with stable correctionId.
 * Returns the job info for tracking.
 */
export async function handleMasteryCorrection(
  studentId: string,
  targetRecord: {
    id: string;
    misconceptionKey: string;
    geniffySourceId: string | null;
    geniffyMemoryId: number | null;
  },
  correctionText: string,
  attemptDate: Date,
  masteryEventId: string
): Promise<{ geniffySourceId: string | null; geniffyMemoryId: number | null; jobId: string | null; jobCorrectionId: string | null }> {
  const correctionId = generateCorrectionId(targetRecord.id, masteryEventId);

  // Check for existing job (idempotency)
  const existing = await findExistingCorrectionJobByMarker(studentId, correctionId);
  if (existing && existing.jobId) {
    return {
      geniffySourceId: existing.geniffySourceId,
      geniffyMemoryId: existing.geniffyMemoryId,
      jobId: existing.jobId,
      jobCorrectionId: correctionId,
    };
  }

  // Create the correction job
  await prisma.correctionJob.create({
    data: {
      misconceptionRecordId: targetRecord.id,
      correctionId,
      status: "PENDING",
      attemptCount: 0,
      geniffySourceId: targetRecord.geniffySourceId,
      geniffyMemoryId: targetRecord.geniffyMemoryId,
      nextRetryAt: new Date(Date.now() + RETRY_DELAYS_MS[0]), // First retry at 30s
    },
  });

  return {
    geniffySourceId: targetRecord.geniffySourceId,
    geniffyMemoryId: targetRecord.geniffyMemoryId,
    jobId: null,
    jobCorrectionId: correctionId,
  };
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
  batchId: string | null,
  topic: string
): Promise<{
  active: Array<{ misconceptionKey: string; description: string; correctTargetedStreak: number }>;
  reinforcing: Array<{ misconceptionKey: string; description: string; correctTargetedStreak: number }>;
  mastered: Array<{ misconceptionKey: string; description: string; correctTargetedStreak: number }>;
  target: { id: string; misconceptionKey: string; description: string; status: string; correctTargetedStreak: number; lastSeenAt: Date } | null;
}> {
  const records = await prisma.misconceptionRecord.findMany({
    where: {
      studentId,
      batchId,
      topic,
    },
    select: {
      id: true,
      misconceptionKey: true,
      description: true,
      status: true,
      correctTargetedStreak: true,
      lastSeenAt: true,
    },
  });

  return {
    // Most recently seen ACTIVE/REINFORCING record: the targeting candidate.
    // Computed here so getNextQuestion needs no second query after recall.
    target: records
      .filter((r) => r.status === "ACTIVE" || r.status === "REINFORCING")
      .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())[0] ?? null,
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


/** CP25 latency helpers -------------------------------------------------- */

/** Opt-in phase timing (MINDTRACK_TIMING_LOG=1). Durations only, no ids/PII. */
export function logTiming(event: string, phases: Record<string, number>): void {
  if (process.env.MINDTRACK_TIMING_LOG !== "1") return;
  const rounded = Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, Math.round(v)]));
  console.info(JSON.stringify({ event, ms: rounded }));
}

/**
 * Batch syllabus context changes rarely (teacher uploads), so cache it
 * briefly instead of paying a Geniffy context call on every question.
 * Student briefing is deliberately NOT cached: it must reflect the attempt
 * the student just submitted (memory proof). TTL env-tunable, 0 disables.
 */
const batchContextCache = new Map<string, { value: string; expiresAt: number }>();
export function _clearBatchContextCacheForTest(): void { batchContextCache.clear(); }
export async function recallBatchContextCached(batchId: string, topic: string): Promise<string> {
  const ttlMs = Number(process.env.MINDTRACK_BATCH_CONTEXT_CACHE_MS ?? 60_000);
  const key = `${batchId}:${topic}`;
  if (Number.isFinite(ttlMs) && ttlMs > 0) {
    const hit = batchContextCache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.value;
  }
  const value = await recall_batch_context(batchId, topic);
  if (value && Number.isFinite(ttlMs) && ttlMs > 0) {
    if (batchContextCache.size >= 200) batchContextCache.delete(batchContextCache.keys().next().value as string);
    batchContextCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }
  return value;
}

/**
 * Soft deadline for fail-soft Geniffy recall on the interactive path.
 * SQLite misconceptions are authoritative for targeting, so after the
 * deadline the question proceeds without historical briefing rather than
 * blocking for the full retry budget. Env-tunable; 0 disables.
 */
export function recallDeadlineMs(): number {
  const v = Number(process.env.MINDTRACK_RECALL_DEADLINE_MS ?? 10_000);
  return Number.isFinite(v) && v >= 0 ? v : 10_000;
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
    originalDescription: string;
    status: string;
    correctTargetedStreak: number;
    lastSeenAt: string;
    masteredAt: string | null;
    currentAttemptId: string | null;
  }>;
  attempts: Array<{
    id: string;
    topic: string;
    questionText: string;
    originalQuestionText: string;
    studentAnswer: string;
    originalStudentAnswer: string;
    studentReasoning: string;
    originalStudentReasoning: string;
    isCorrect: boolean;
    reasoningValid: boolean;
    aiFeedback: string;
    originalAiFeedback: string;
    isTargeted: boolean;
    confidence: AttemptConfidence | null;
    generatedQuestionId: string | null;
    targetMisconceptionId: string | null;
    geniffySourceId: string | null;
    geniffyMemoryId: number | null;
    geniffySyncStatus: string;
    geniffySyncError: string | null;
    createdAt: string;
  }>;
  timeline: Array<{
    id: string;
    type: "INCORRECT_ATTEMPT" | "CORRECT_TARGETED" | "MASTERY_TRANSITION" | "RELAPSE";
    occurredAt: string;
    attemptId: string | null;
    masteryEventId: string | null;
    correctionId: string | null;
    misconceptionKey: string | null;
    status: string | null;
  }>;
  translation: {
    status: "not_needed" | "complete" | "partial" | "unavailable";
    failedKeys: string[];
  };
}

export async function getStudentDashboard(
  studentId: string,
  language: "en" | "bn" = "en"
): Promise<StudentDashboardResult> {
  const [misconceptions, attempts, totalAttempts, masteryEvents] = await Promise.all([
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
    prisma.masteryEvent.findMany({
      where: { misconceptionRecord: { studentId } },
      orderBy: { masteredAt: "asc" },
    }),
  ]);

  const translationItems = [
    ...misconceptions.map((m) => ({ key: `misconception:${m.id}`, text: m.description })),
    ...attempts.flatMap((a) => [
      { key: `attempt:${a.id}:question`, text: a.questionText },
      { key: `attempt:${a.id}:answer`, text: a.studentAnswer },
      { key: `attempt:${a.id}:reasoning`, text: a.studentReasoning },
      { key: `attempt:${a.id}:feedback`, text: a.aiFeedback },
    ]),
  ];
  const translationOutcome = await translateTextsWithStatus(translationItems, language);
  const translations = translationOutcome.texts;
  const display = (key: string, original: string) => translations.get(key) ?? original;
  const latestAttemptByMisconception = new Map<string, string>();
  for (const attempt of attempts) {
    if (attempt.targetMisconceptionId && !latestAttemptByMisconception.has(attempt.targetMisconceptionId)) {
      latestAttemptByMisconception.set(attempt.targetMisconceptionId, attempt.id);
    }
  }
  const timeline = [
    ...attempts.map((attempt) => {
      const failed = !attempt.isCorrect || !attempt.reasoningValid;
      const type = failed
        ? (attempt.targetMisconceptionId && masteryEvents.some((event) =>
          event.misconceptionRecordId === attempt.targetMisconceptionId &&
          event.masteredAt.getTime() < attempt.createdAt.getTime()
        ) ? "RELAPSE" : "INCORRECT_ATTEMPT")
        : (attempt.isTargeted ? "CORRECT_TARGETED" : null);
      return {
        id: `attempt:${attempt.id}`,
        type,
        occurredAt: attempt.createdAt.toISOString(),
        attemptId: attempt.id,
        masteryEventId: null,
        correctionId: null,
        misconceptionKey: null,
        status: null,
      };
    }).filter((event): event is {
      id: string;
      type: "INCORRECT_ATTEMPT" | "CORRECT_TARGETED";
      occurredAt: string;
      attemptId: string;
      masteryEventId: null;
      correctionId: null;
      misconceptionKey: null;
      status: null;
    } => event.type !== null),
    ...masteryEvents.map((event) => ({
      id: `mastery:${event.id}`,
      type: "MASTERY_TRANSITION" as const,
      occurredAt: event.masteredAt.toISOString(),
      attemptId: event.attemptId,
      masteryEventId: event.id,
      correctionId: event.correctionId,
      misconceptionKey: misconceptions.find((m) => m.id === event.misconceptionRecordId)?.misconceptionKey ?? null,
      status: "MASTERED",
    })),
  ].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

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
      description: display(`misconception:${m.id}`, m.description),
      originalDescription: m.description,
      status: m.status,
      correctTargetedStreak: m.correctTargetedStreak,
      lastSeenAt: m.lastSeenAt.toISOString(),
      masteredAt: m.masteredAt ? m.masteredAt.toISOString() : null,
      currentAttemptId: latestAttemptByMisconception.get(m.id) ?? null,
    })),
    attempts: attempts.map((a) => ({
      id: a.id,
      topic: a.topic,
      questionText: display(`attempt:${a.id}:question`, a.questionText),
      originalQuestionText: a.questionText,
      studentAnswer: display(`attempt:${a.id}:answer`, a.studentAnswer),
      originalStudentAnswer: a.studentAnswer,
      studentReasoning: display(`attempt:${a.id}:reasoning`, a.studentReasoning),
      originalStudentReasoning: a.studentReasoning,
      isCorrect: a.isCorrect,
      reasoningValid: a.reasoningValid,
      aiFeedback: display(`attempt:${a.id}:feedback`, a.aiFeedback),
      originalAiFeedback: a.aiFeedback,
      isTargeted: a.isTargeted,
      confidence: a.confidence,
      generatedQuestionId: a.generatedQuestionId,
      targetMisconceptionId: a.targetMisconceptionId,
      geniffySourceId: a.geniffySourceId,
      geniffyMemoryId: a.geniffyMemoryId,
      geniffySyncStatus: a.geniffySyncStatus,
      geniffySyncError: a.geniffySyncError,
      createdAt: a.createdAt.toISOString(),
    })),
    timeline,
    translation: {
      status: translationOutcome.status,
      failedKeys: [...translationOutcome.failedKeys],
    },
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
  originalBriefingUsed: string;
  briefingTranslationFailed: boolean;
}

export interface NextQuestionInput {
  topic?: string;
  subjectId?: string;
  topicId?: string;
  language?: "en" | "bn";
  sandbox?: boolean;
}
interface SandboxQuestion { studentId:string; batchId:string|null; subjectId:string|null; topicId:string|null; topic:string; questionText:string; isTargeted:boolean; targetMisconceptionId:string|null; exp:number }
function sandboxSecret(){return process.env.JWT_SECRET||"mindtrack-sandbox-dev-secret"}
export function createSandboxQuestionId(q:Omit<SandboxQuestion,"exp">):string{
 const payload=Buffer.from(JSON.stringify({...q,exp:Date.now()+2*60*60*1000})).toString("base64url");
 const sig=createHmac("sha256",sandboxSecret()).update(payload).digest("base64url");
 return `sandbox.${payload}.${sig}`;
}
export function parseSandboxQuestionId(id:string):SandboxQuestion|null{
 const parts=id.split("."); if(parts.length!==3||parts[0]!=="sandbox")return null;
 const expected=createHmac("sha256",sandboxSecret()).update(parts[1]).digest("base64url");
 const a=Buffer.from(parts[2]),b=Buffer.from(expected);
 if(a.length!==b.length||!timingSafeEqual(a,b))return null;
 try{const q=JSON.parse(Buffer.from(parts[1],"base64url").toString()) as SandboxQuestion; return q.exp>Date.now()?q:null}catch{return null}
}

/** CP21: subjects usually have no batchId, which silently disabled batch
 * syllabus grounding. Fall back to an enrolled batch that actually has
 * SYLLABUS material, else the most recent enrollment. */
async function enrolledBatchId(studentId: string): Promise<string | null> {
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId }, orderBy: { joinedAt: "desc" }, select: { batchId: true },
  });
  if (!enrollments.length) return null;
  const withSyllabus = await prisma.batchMaterial.findFirst({
    where: { batchId: { in: enrollments.map((e) => e.batchId) }, kind: "SYLLABUS" },
    orderBy: { uploadedAt: "desc" }, select: { batchId: true },
  });
  return withSyllabus?.batchId ?? enrollments[0].batchId;
}

async function resolveTutoringContext(
  studentId: string,
  input: NextQuestionInput
): Promise<{ topic: string; batchId: string | null; subjectId: string | null; topicId: string | null }> {
  if (input.topicId) {
    const topic = await prisma.topic.findFirst({
      where: {
        id: input.topicId,
        ...(input.subjectId ? { subjectId: input.subjectId } : {}),
        subject: { studentId, archivedAt: null },
      },
      select: { id: true, title: true, subjectId: true, subject: { select: { batchId: true } } },
    });
    if (!topic) throw new TutorError(404, "Topic not found");
    return {
      topic: topic.title,
      batchId: topic.subject.batchId ?? await enrolledBatchId(studentId),
      subjectId: topic.subjectId,
      topicId: topic.id,
    };
  }

  if (input.subjectId) {
    const subject = await prisma.subject.findFirst({
      where: { id: input.subjectId, studentId, archivedAt: null },
      select: { batchId: true },
    });
    if (!subject) throw new TutorError(404, "Subject not found");
    if (!input.topic) throw new TutorError(400, "A topic is required");
    const topic = await prisma.topic.findFirst({
      where: { subjectId: input.subjectId, title: input.topic },
      select: { id: true, title: true },
    });
    if (!topic) throw new TutorError(404, "Topic not found");
    return {
      topic: topic.title,
      batchId: subject.batchId ?? await enrolledBatchId(studentId),
      subjectId: input.subjectId,
      topicId: topic.id,
    };
  }

  const enrollment = await prisma.enrollment.findFirst({
    where: { studentId },
    orderBy: { joinedAt: "asc" },
  });
  if (!enrollment) throw new TutorError(400, "Student has no tutoring context");
  if (!input.topic) throw new TutorError(400, "A topic is required");
  return {
    topic: input.topic,
    batchId: enrollment.batchId,
    subjectId: null,
    topicId: null,
  };
}

export async function getNextQuestion(
  studentId: string,
  input: NextQuestionInput | string,
  legacyLanguage: "en" | "bn" = "en"
): Promise<NextQuestionResult> {
  const t0 = performance.now();
  const request = typeof input === "string"
    ? { topic: input, language: legacyLanguage }
    : input;
  const context = await resolveTutoringContext(studentId, request);
  const topic = context.topic;
  const batchId = context.batchId;
  const language = request.language ?? "en";
  const tContext = performance.now();

  // CP25: misconceptions (SQLite, authoritative), student briefing and batch
  // context are independent — fetch all three in parallel. Recalls are
  // fail-soft with a soft deadline: Geniffy down/slow must not kill or hang
  // the question (CP21.1). MASTERED records are excluded from targeting.
  const deadline = recallDeadlineMs();
  const [{ active, reinforcing, target: targetRecord }, studentBriefing, batchContext] = await Promise.all([
    getMisconceptionsByStatus(studentId, batchId, topic),
    withDeadline(recallBriefingAsContext(studentId, topic), deadline, ""),
    batchId ? withDeadline(recallBatchContextCached(batchId, topic), deadline, "") : Promise.resolve(""),
  ]);
  const tRecall = performance.now();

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
  const isTargeted = Boolean(targetRecord);
  const targetMisconceptionId = targetRecord?.id ?? null;

  // CP25: briefing display translation (bn = another Gemini call) depends
  // only on the briefing, so run it in parallel with question generation
  // instead of serially after it. Fail-soft to the honest "unavailable"
  // outcome the UI already handles.
  const briefingKey = "briefingUsed";
  const translatableBriefing = stripBriefingPromptHeader(studentBriefing);
  const briefingOutcomePromise = translateTextsWithStatus(
    [{ key: briefingKey, recordKey: `briefing:${studentId}:${topic}`, text: translatableBriefing }],
    language
  ).catch(() => ({
    texts: new Map([[briefingKey, translatableBriefing]]),
    translatedKeys: new Set<string>(),
    failedKeys: new Set(language === "bn" && translatableBriefing.trim() ? [briefingKey] : []),
    status: (language === "bn" ? "unavailable" : "not_needed") as "unavailable" | "not_needed",
  }));

  const corpusNotes=await prisma.note.findMany({where:{ownerId:studentId,sourceType:"BOARD_CORPUS"},orderBy:{createdAt:"desc"},take:5}).catch(()=>[]);
  const corpusContext=corpusNotes.map(n=>n.contentText.slice(0,30000)).join("\n\n");
  const ai = getAIProvider();
  const generateInput = {
    topic,
    language,
    studentBriefing,
    batchContext:[batchContext,corpusContext].filter(Boolean).join("\n\nUPLOADED BOOK/PYQ CORPUS:\n"),
    activeMisconceptions,
    targetMisconception: targetRecord
      ? {
          misconceptionKey: targetRecord.misconceptionKey,
          description: targetRecord.description,
          status: targetRecord.status as "ACTIVE" | "REINFORCING",
          correctTargetedStreak: targetRecord.correctTargetedStreak,
        }
      : null,
  };
  let generated = await ai.generateQuestion(generateInput);

  // Check for duplicate questions and regenerate if needed
  let attempts = 0;
  while (
    attempts < MAX_REGENERATION_ATTEMPTS &&
    (await isDuplicateQuestion(studentId, targetMisconceptionId, generated.questionText, topic))
  ) {
    attempts++;
    generated = await ai.generateQuestion(generateInput);
  }
  const tGenerate = performance.now();

  // Persist generated question server-side so submission derives targeting
  // exclusively from DB. Topic is the authoritative requested topic, not the
  // model's echo, so later misconception lookups by topic always match.
  // Judge sandbox: signed ephemeral id, nothing persisted.
  const savedQuestion = request.sandbox
    ? { id: createSandboxQuestionId({studentId,batchId,subjectId:context.subjectId,topicId:context.topicId,topic,questionText:generated.questionText,isTargeted,targetMisconceptionId}), topic, questionText: generated.questionText }
    : await prisma.generatedQuestion.create({
      data: { studentId, batchId, subjectId: context.subjectId, topicId: context.topicId, topic, questionText: generated.questionText, isTargeted, targetMisconceptionId },
    });

  const briefingOutcome = await briefingOutcomePromise;
  logTiming("tutor.next_question", {
    context: tContext - t0, recall: tRecall - tContext,
    generate: tGenerate - tRecall, total: performance.now() - t0,
  });

  return {
    questionId: savedQuestion.id,
    questionText: savedQuestion.questionText,
    topic: savedQuestion.topic,
    hints: generated.hints.slice(0, 2),
    isTargeted,
    targetMisconceptionId,
    targetMisconceptionKey: targetRecord?.misconceptionKey ?? generated.targetedMisconceptionKey,
    briefingUsed: briefingOutcome.texts.get(briefingKey) ?? studentBriefing,
    originalBriefingUsed: translatableBriefing,
    briefingTranslationFailed: briefingOutcome.failedKeys.has(briefingKey),
  };
}

export type AttemptConfidence = "SURE" | "UNSURE" | "GUESSING";

export type ConfidenceQuadrant =
  | "confidentMisconception"
  | "unsureWrong"
  | "guessingWrong"
  | "confidentCorrect"
  | "unsureCorrect"
  | "luckyGuess";

/** How the student's stated confidence meets the actual result. */
export function confidenceQuadrant(
  confidence: AttemptConfidence | null | undefined,
  isCorrect: boolean,
  reasoningValid: boolean
): ConfidenceQuadrant | null {
  if (!confidence) return null;
  const success = isCorrect && reasoningValid;
  if (confidence === "SURE") return success ? "confidentCorrect" : "confidentMisconception";
  if (confidence === "UNSURE") return success ? "unsureCorrect" : "unsureWrong";
  return success ? "luckyGuess" : "guessingWrong";
}

export interface SubmitAttemptInput {
  sandbox?: boolean;
  questionId: string;
  studentAnswer: string;
  studentReasoning: string;
  confidence?: AttemptConfidence;
  language?: "en" | "bn";
}

export interface SubmitAttemptResult {
  attemptId: string;
  confidence: AttemptConfidence | null;
  quadrant: ConfidenceQuadrant | null;
  evaluation: AttemptEvaluation;
  misconception: {
    id: string;
    misconceptionKey: string;
    status: string;
    correctTargetedStreak: number;
  } | null;
  sandbox?: boolean;
}

export async function retryAttemptMemory(
  studentId: string,
  attemptId: string
): Promise<{ attemptId: string; geniffySourceId: string | null; geniffyMemoryId: number | null; status: string }> {
  const attempt = await prisma.attempt.findFirst({
    where: { id: attemptId, studentId },
  });
  if (!attempt) throw new TutorError(404, "Attempt not found");
  if (attempt.geniffySyncStatus === "COMPLETED" && attempt.geniffySourceId) {
    return {
      attemptId: attempt.id,
      geniffySourceId: attempt.geniffySourceId,
      geniffyMemoryId: attempt.geniffyMemoryId,
      status: attempt.geniffySyncStatus,
    };
  }

  const text =
    `Date: ${attempt.createdAt.toISOString()} | Topic: ${attempt.topic} | Question: ${attempt.questionText} | ` +
    `Answer: ${attempt.studentAnswer} | Reasoning: ${attempt.studentReasoning} | ` +
    `Result: ${attempt.isCorrect && attempt.reasoningValid ? "Correct" : "Needs review"} | ` +
    `Feedback: ${attempt.aiFeedback} | AttemptId: ${attempt.id} | ` +
    `GeneratedQuestionId: ${attempt.generatedQuestionId ?? "unknown"}` +
    (attempt.targetMisconceptionId ? ` | MisconceptionRecordId: ${attempt.targetMisconceptionId}` : "");

  try {
    const saved = await remember(studentId, {
      text,
      attemptDate: attempt.createdAt,
      attemptId: attempt.id,
    });
    const updated = await prisma.attempt.update({
      where: { id: attempt.id },
      data: {
        geniffySourceId: saved.geniffySourceId,
        geniffyMemoryId: saved.geniffyMemoryId,
        geniffySyncStatus: "COMPLETED",
        geniffySyncError: null,
      },
    });
    return {
      attemptId: updated.id,
      geniffySourceId: updated.geniffySourceId,
      geniffyMemoryId: updated.geniffyMemoryId,
      status: updated.geniffySyncStatus,
    };
  } catch (error) {
    const updated = await prisma.attempt.update({
      where: { id: attempt.id },
      data: {
        geniffySyncStatus: "FAILED",
        geniffySyncError: error instanceof Error ? error.message : String(error),
      },
    });
    return {
      attemptId: updated.id,
      geniffySourceId: updated.geniffySourceId,
      geniffyMemoryId: updated.geniffyMemoryId,
      status: updated.geniffySyncStatus,
    };
  }
}

/**
 * Recomputes real topic progress from persisted attempts linked to this topic.
 * No progress value or last-studied date is fabricated: when there are no
 * linked attempts the previous progress row is left untouched.
 */
async function updateTopicProgressFromAttempt(
  studentId: string,
  topicId: string,
  studiedAt: Date
): Promise<void> {
  const topic = await prisma.topic.findFirst({
    where: { id: topicId, subject: { studentId } },
    select: { id: true },
  });
  if (!topic) return;

  const attempts = await prisma.attempt.findMany({
    where: {
      studentId,
      generatedQuestion: { is: { topicId } },
    },
    orderBy: { createdAt: "asc" },
    select: { isCorrect: true, reasoningValid: true },
  });
  if (attempts.length === 0) return;

  const isSuccess = (attempt: { isCorrect: boolean; reasoningValid: boolean }) =>
    attempt.isCorrect && attempt.reasoningValid;
  const correct = attempts.filter(isSuccess).length;
  const successRate = correct / attempts.length;
  let trailingStreak = 0;
  for (let index = attempts.length - 1; index >= 0 && isSuccess(attempts[index]); index -= 1) {
    trailingStreak += 1;
  }

  const status: "MASTERED" | "IN_PROGRESS" | "NEEDS_REVISION" =
    trailingStreak >= 2 ? "MASTERED" : successRate >= 0.5 ? "IN_PROGRESS" : "NEEDS_REVISION";
  const masteryLevel = Math.round(successRate * 100);
  const existing = await prisma.topicProgress.findUnique({
    where: { studentId_topicId: { studentId, topicId } },
    select: { masteredAt: true },
  });

  await prisma.topicProgress.upsert({
    where: { studentId_topicId: { studentId, topicId } },
    create: {
      studentId,
      topicId,
      status,
      masteryLevel,
      lastStudiedAt: studiedAt,
      masteredAt: status === "MASTERED" ? studiedAt : null,
    },
    update: {
      status,
      masteryLevel,
      lastStudiedAt: studiedAt,
      masteredAt: status === "MASTERED" ? (existing?.masteredAt ?? studiedAt) : null,
    },
  });
}

export async function submitAttempt(
  studentId: string,
  input: SubmitAttemptInput
): Promise<SubmitAttemptResult> {
  const language = input.language ?? "en";
  if (input.sandbox) {
    const q = parseSandboxQuestionId(input.questionId);
    if (!q || q.studentId !== studentId) throw new TutorError(404, "Question not found");
    const [evaluation, sandboxRec] = await Promise.all([
      getAIProvider().evaluateAttempt({topic:q.topic,questionText:q.questionText,studentAnswer:input.studentAnswer,studentReasoning:input.studentReasoning,language}),
      q.targetMisconceptionId
        ? prisma.misconceptionRecord.findFirst({where:{id:q.targetMisconceptionId,studentId}})
        : Promise.resolve(null),
    ]);
    let misconception: SubmitAttemptResult["misconception"] = null;
    if (q.targetMisconceptionId) {
      const rec = sandboxRec;
      if (rec) {
        const ok=evaluation.isCorrect&&evaluation.reasoningValid;
        const streak=ok?rec.correctTargetedStreak+1:0;
        misconception={id:rec.id,misconceptionKey:rec.misconceptionKey,status:ok?(streak>=2?"MASTERED":"REINFORCING"):"ACTIVE",correctTargetedStreak:streak};
      }
    } else if ((!evaluation.isCorrect||!evaluation.reasoningValid)&&evaluation.misconceptionKey) {
      misconception={id:`sandbox-${evaluation.misconceptionKey}`,misconceptionKey:evaluation.misconceptionKey,status:"ACTIVE",correctTargetedStreak:0};
    }
    return {attemptId:`sandbox-${randomUUID()}`,confidence:input.confidence??null,quadrant:confidenceQuadrant(input.confidence,evaluation.isCorrect,evaluation.reasoningValid),evaluation,misconception,sandbox:true};
  }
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

  const tSubmit0 = performance.now();
  const ai = getAIProvider();
  // CP25: the targeted record (if any) is independent of evaluation — fetch
  // it while Gemini grades instead of serially afterwards.
  const [evaluation, prefetchedTargetRecord] = await Promise.all([
    ai.evaluateAttempt({
      topic,
      questionText,
      studentAnswer: input.studentAnswer,
      studentReasoning: input.studentReasoning,
      language,
    }),
    isTargeted && targetMisconceptionId
      ? prisma.misconceptionRecord.findFirst({ where: { id: targetMisconceptionId, studentId, batchId } })
      : Promise.resolve(null),
  ]);
  const tEvaluate = performance.now();

  const attemptDate = new Date();
  const confidenceText = input.confidence
    ? ` | Confidence: ${input.confidence}${input.confidence === "SURE" && (!evaluation.isCorrect || !evaluation.reasoningValid) ? " (confident misconception — prioritise this belief in revision)" : ""}`
    : "";
  const aiProvenanceText = evaluation.aiProvider
    ? ` | AITask: tutor_evaluate | AIProvider: ${evaluation.aiProvider}${evaluation.aiModel ? ` | AIModel: ${evaluation.aiModel}` : ""}`
    : "";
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
      targetMisconceptionId,
      generatedQuestionId: storedQuestion.id,
      confidence: input.confidence ?? null,
      language,
      createdAt: attemptDate,
    },
  });

  // CP25: topic-progress recompute reads attempts (incl. the one just
  // created) and is independent of the Geniffy write below — run in parallel,
  // awaited before returning. Fail-soft as before.
  const topicProgressPromise = storedQuestion.topicId
    ? updateTopicProgressFromAttempt(studentId, storedQuestion.topicId, attemptDate).catch(() => {})
    : Promise.resolve();

  let updatedMisconception: {
    id: string;
    misconceptionKey: string;
    status: string;
    correctTargetedStreak: number;
  } | null = null;
  let attemptGeniffySourceId: string | null = null;
  let attemptGeniffyMemoryId: number | null = null;
  let resolvedTargetMisconceptionId = targetMisconceptionId;
  let memorySyncFailed = false;

  const rememberAttempt = async (text: string) => {
    try {
      const saved = await remember(studentId, {
        text,
        attemptDate,
        attemptId: attempt.id,
        knownNew: true,
      });
      attemptGeniffySourceId = saved.geniffySourceId;
      attemptGeniffyMemoryId = saved.geniffyMemoryId;
      return saved;
    } catch (error) {
      memorySyncFailed = true;
      await prisma.attempt.update({
        where: { id: attempt.id },
        data: {
          geniffySyncStatus: "FAILED",
          geniffySyncError: error instanceof Error ? error.message : String(error),
        },
      });
      return null;
    }
  };

  // Deterministic two-consecutive-correct-answer mastery state machine
  if (isTargeted && targetMisconceptionId) {
    const targetRecord = prefetchedTargetRecord;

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
              masteredAt: null,
              masteryEventId: null,
            },
          });
          updatedMisconception = {
            id: updated.id,
            misconceptionKey: updated.misconceptionKey,
            status: updated.status,
            correctTargetedStreak: updated.correctTargetedStreak,
          };
        } else {
          // Every transition into MASTERED gets a new immutable event and
          // correction identity. A relapse clears the record's current event,
          // so an earlier correction can never be reused.
          const masteryEventId = randomUUID();
          const correctionId = generateCorrectionId(targetRecord.id, masteryEventId);
          await prisma.$transaction([
            prisma.misconceptionRecord.update({
              where: { id: targetRecord.id },
              data: {
                status: "MASTERED",
                correctTargetedStreak: nextStreak,
                masteredAt: attemptDate,
                lastSeenAt: attemptDate,
                masteryEventId,
              },
            }),
            prisma.masteryEvent.create({
              data: {
                id: masteryEventId,
                misconceptionRecordId: targetRecord.id,
                attemptId: attempt.id,
                correctionId,
              },
            }),
            prisma.correctionJob.create({
              data: {
                misconceptionRecordId: targetRecord.id,
                masteryEventId,
                correctionId,
                status: "PENDING",
                attemptCount: 0,
                geniffySourceId: targetRecord.geniffySourceId,
                geniffyMemoryId: targetRecord.geniffyMemoryId,
                nextRetryAt: new Date(Date.now() + RETRY_DELAYS_MS[0]),
              },
            }),
          ]);
          updatedMisconception = {
            id: targetRecord.id,
            misconceptionKey: targetRecord.misconceptionKey,
            status: "MASTERED",
            correctTargetedStreak: nextStreak,
          };
        }
      } else {
        // Targeted attempt failed or invalid reasoning: reset ONLY this misconception's streak
        const memText =
          `Date: ${attemptDate.toISOString()} | Topic: ${topic} | Question: ${questionText} | ` +
          `Incorrect Answer: ${input.studentAnswer} | Reasoning: ${input.studentReasoning} | ` +
          `Misconception: ${targetRecord.misconceptionKey} (${targetRecord.description}) | ` +
          `AttemptId: ${attempt.id} | GeneratedQuestionId: ${storedQuestion.id} | ` +
          `MisconceptionRecordId: ${targetRecord.id}${confidenceText}${aiProvenanceText}`;

        const savedMem = await rememberAttempt(memText);

        const updated = await prisma.misconceptionRecord.update({
          where: { id: targetRecord.id },
          data: {
            status: "ACTIVE",
            correctTargetedStreak: 0,
            lastSeenAt: attemptDate,
            masteredAt: null,
            masteryEventId: null,
            ...(savedMem ? {
              geniffySourceId: savedMem.geniffySourceId,
              geniffyMemoryId: savedMem.geniffyMemoryId ?? targetRecord.geniffyMemoryId,
            } : {}),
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
      `AttemptId: ${attempt.id} | GeneratedQuestionId: ${storedQuestion.id}${confidenceText}${aiProvenanceText}`;

    // CP25: existing-record lookup is independent of the Geniffy write.
    const [savedMem, existingMisconception] = await Promise.all([
      rememberAttempt(memText),
      prisma.misconceptionRecord.findFirst({
        where: { studentId, batchId, misconceptionKey: evaluation.misconceptionKey },
      }),
    ]);

    const misconceptionData = {
      description,
      status: "ACTIVE" as const,
      correctTargetedStreak: 0,
      lastSeenAt: attemptDate,
      masteredAt: null,
      geniffySourceId: savedMem?.geniffySourceId ?? null,
      geniffyMemoryId: savedMem?.geniffyMemoryId ?? null,
      masteryEventId: null,
    };
    const misconceptionCreateData = {
      studentId,
      batchId,
      topic,
      misconceptionKey: evaluation.misconceptionKey,
      ...misconceptionData,
    };
    const upserted = existingMisconception
      ? await prisma.misconceptionRecord.update({
        where: { id: existingMisconception.id },
        data: {
          ...misconceptionData,
          // A failed memory write must not erase the previous Geniffy pointer.
          geniffySourceId: savedMem?.geniffySourceId ?? existingMisconception.geniffySourceId,
          geniffyMemoryId: savedMem?.geniffyMemoryId ?? existingMisconception.geniffyMemoryId,
        },
      })
      : await prisma.misconceptionRecord.create({
        data: misconceptionCreateData,
      });
    resolvedTargetMisconceptionId = upserted.id;
    updatedMisconception = {
      id: upserted.id,
      misconceptionKey: upserted.misconceptionKey,
      status: upserted.status,
      correctTargetedStreak: upserted.correctTargetedStreak,
    };
  }

  if (!attemptGeniffySourceId && !memorySyncFailed) {
    await rememberAttempt(
      `Date: ${attemptDate.toISOString()} | Topic: ${topic} | Question: ${questionText} | ` +
      `Answer: ${input.studentAnswer} | Reasoning: ${input.studentReasoning} | ` +
      `Result: ${evaluation.isCorrect && evaluation.reasoningValid ? "Correct" : "Needs review"} | ` +
      `Feedback: ${evaluation.feedback} | AttemptId: ${attempt.id} | ` +
      `GeneratedQuestionId: ${storedQuestion.id}` +
      (resolvedTargetMisconceptionId ? ` | MisconceptionRecordId: ${resolvedTargetMisconceptionId}` : "") + confidenceText + aiProvenanceText
    );
  }

  await prisma.attempt.update({
    where: { id: attempt.id },
    data: {
      targetMisconceptionId: resolvedTargetMisconceptionId,
      geniffySourceId: attemptGeniffySourceId,
      geniffyMemoryId: attemptGeniffyMemoryId,
      geniffySyncStatus: memorySyncFailed ? "FAILED" : "COMPLETED",
      ...(memorySyncFailed ? {} : { geniffySyncError: null }),
    },
  });

  await topicProgressPromise;
  logTiming("tutor.submit", { evaluate: tEvaluate - tSubmit0, total: performance.now() - tSubmit0 });

  return {
    attemptId: attempt.id,
    confidence: input.confidence ?? null,
    quadrant: confidenceQuadrant(input.confidence, evaluation.isCorrect, evaluation.reasoningValid),
    evaluation,
    misconception: updatedMisconception,
  };
}

export interface MistakeReplayResult {
  replay: {
    attemptId: string;
    topic: string;
    subjectId: string | null;
    topicId: string | null;
    questionText: string;
    studentAnswer: string;
    studentReasoning: string;
    confidence: AttemptConfidence | null;
    misconceptionId: string | null;
    misconceptionKey: string | null;
    misconceptionStatus: string | null;
    createdAt: string;
  } | null;
}

/**
 * The student's own oldest wrong attempt tied to a still-active or
 * reinforcing misconception — replayed verbatim, never fabricated.
 * Returns { replay: null } when there is nothing honest to show.
 */
export async function getMistakeReplay(studentId: string): Promise<MistakeReplayResult> {
  const record = await prisma.misconceptionRecord.findFirst({
    where: { studentId, status: { in: ["ACTIVE", "REINFORCING"] } },
    orderBy: { lastSeenAt: "asc" },
  });

  const wrong = { OR: [{ isCorrect: false }, { reasoningValid: false }] };
  let attempt = record
    ? await prisma.attempt.findFirst({
        where: { studentId, targetMisconceptionId: record.id, ...wrong },
        orderBy: { createdAt: "asc" },
        include: { generatedQuestion: { select: { subjectId: true, topicId: true } } },
      })
    : null;
  if (!attempt && record) {
    attempt = await prisma.attempt.findFirst({
      where: { studentId, topic: record.topic, ...wrong },
      orderBy: { createdAt: "asc" },
      include: { generatedQuestion: { select: { subjectId: true, topicId: true } } },
    });
  }
  if (!attempt) return { replay: null };

  return {
    replay: {
      attemptId: attempt.id,
      topic: attempt.topic,
      subjectId: attempt.generatedQuestion?.subjectId ?? null,
      topicId: attempt.generatedQuestion?.topicId ?? null,
      questionText: attempt.questionText,
      studentAnswer: attempt.studentAnswer,
      studentReasoning: attempt.studentReasoning,
      confidence: attempt.confidence,
      misconceptionId: record?.id ?? attempt.targetMisconceptionId,
      misconceptionKey: record?.misconceptionKey ?? null,
      misconceptionStatus: record?.status ?? null,
      createdAt: attempt.createdAt.toISOString(),
    },
  };
}

export interface RevisionQueueItem { id:string; topic:string; misconceptionKey:string; description:string; status:string; dueAt:string; overdueDays:number }
export function revisionDueAt(status:string,lastSeenAt:Date,masteredAt:Date|null):Date{
 const base=status==="MASTERED"&&masteredAt?masteredAt:lastSeenAt;
 const days=status==="ACTIVE"?0:status==="REINFORCING"?1:7;
 return new Date(base.getTime()+days*86400000);
}
export async function getRevisionQueue(studentId:string,now=new Date()):Promise<{items:RevisionQueueItem[];dueToday:number}>{
 const records=await prisma.misconceptionRecord.findMany({where:{studentId},orderBy:{lastSeenAt:"asc"}});
 const rank:Record<string,number>={ACTIVE:0,REINFORCING:1,MASTERED:2};
 const items=records.map(r=>{const due=revisionDueAt(r.status,r.lastSeenAt,r.masteredAt);return{id:r.id,topic:r.topic,misconceptionKey:r.misconceptionKey,description:r.description,status:r.status,dueAt:due.toISOString(),overdueDays:Math.max(0,Math.floor((now.getTime()-due.getTime())/86400000))}})
  .filter(i=>new Date(i.dueAt)<=now)
  .sort((a,b)=>rank[a.status]-rank[b.status]||b.overdueDays-a.overdueDays);
 return{items,dueToday:items.length};
}

export async function getProgressReport(studentId:string){
 const [user,subjects,attempts,misconceptions,mocks]=await Promise.all([
  prisma.user.findUnique({where:{id:studentId},select:{name:true,email:true,preferredLang:true,createdAt:true}}),
  prisma.subject.findMany({where:{studentId,archivedAt:null},select:{id:true,name:true,academicLevel:true,topics:{select:{title:true,status:true}}},orderBy:{createdAt:"asc"}}),
  prisma.attempt.findMany({where:{studentId},select:{isCorrect:true,reasoningValid:true,topic:true,createdAt:true}}),
  prisma.misconceptionRecord.findMany({where:{studentId},select:{topic:true,misconceptionKey:true,description:true,status:true,correctTargetedStreak:true,lastSeenAt:true,masteredAt:true},orderBy:{lastSeenAt:"desc"}}),
  prisma.mockExam.findMany({where:{studentId,status:"SUBMITTED"},select:{score:true,correctCount:true,questionCount:true,submittedAt:true,subject:{select:{name:true}}},orderBy:{submittedAt:"desc"}}),
 ]);
 const correct=attempts.filter(a=>a.isCorrect&&a.reasoningValid).length;
 return {generatedAt:new Date().toISOString(),student:user,subjects,
  attempts:{total:attempts.length,correct,accuracy:attempts.length?Math.round(correct/attempts.length*100):null},
  misconceptions:{active:misconceptions.filter(m=>m.status==="ACTIVE"),reinforcing:misconceptions.filter(m=>m.status==="REINFORCING"),mastered:misconceptions.filter(m=>m.status==="MASTERED")},
  mockExams:mocks.map(m=>({subject:m.subject.name,score:m.score,correctCount:m.correctCount,questionCount:m.questionCount,percentage:m.questionCount&&m.correctCount!==null?Math.round(m.correctCount/m.questionCount*100):null,submittedAt:m.submittedAt}))};
}

export async function createPhotoQuestion(studentId:string,input:{subjectId:string;topicId:string;mimeType:string;imageBase64:string;language:"en"|"bn";sandbox?:boolean}):Promise<NextQuestionResult>{
 const context=await resolveTutoringContext(studentId,{subjectId:input.subjectId,topicId:input.topicId,language:input.language});
 const ai=getAIProvider(); if(!ai.extractQuestionImage) throw new TutorError(503,"Photo question extraction is unavailable");
 const extracted=await ai.extractQuestionImage({mimeType:input.mimeType,imageBase64:input.imageBase64,language:input.language});
 const questionText=extracted.questionText.slice(0,3000);
 const saved=input.sandbox?{id:createSandboxQuestionId({studentId,batchId:context.batchId,subjectId:context.subjectId,topicId:context.topicId,topic:context.topic,questionText,isTargeted:false,targetMisconceptionId:null})}
  :await prisma.generatedQuestion.create({data:{studentId,batchId:context.batchId,subjectId:context.subjectId,topicId:context.topicId,topic:context.topic,questionText,isTargeted:false,targetMisconceptionId:null}});
 return {questionId:saved.id,questionText,topic:context.topic,hints:[],isTargeted:false,targetMisconceptionId:null,targetMisconceptionKey:null,briefingUsed:"",originalBriefingUsed:"",briefingTranslationFailed:false};
}
