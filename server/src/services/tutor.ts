import { prisma } from "../db.js";
import { getAIProvider, type AttemptEvaluation } from "./ai.js";
import { recall, recall_batch_context, remember, recallBriefingAsContext } from "./memory.js";

const MAX_REGENERATION_ATTEMPTS = 3;
const RECENT_QUESTION_LOOKBACK = 5;
const MAX_CORRECTION_RETRIES = 3;

// Exponential backoff schedule: 30s, 2min, 10min (4 total attempts: initial + 3 retries)
const RETRY_DELAYS_MS = [30_000, 120_000, 600_000];
const LOCK_TTL_MS = 60_000; // Lock expires after 60 seconds
const LEASE_RENEWAL_INTERVAL_MS = 20_000; // Renew lease every 20 seconds during long operations

/**
 * Deterministic correctionId for the same mastery event.
 * Uses misconceptionRecordId + masteryEventId for stable identity.
 * This ensures the same mastery event always generates the same correctionId.
 */
function generateCorrectionId(misconceptionRecordId: string, masteryEventId: string): string {
  return `corr_${misconceptionRecordId}_${masteryEventId}`;
}

/**
 * Calculates the next retry delay based on attempt count (exponential backoff).
 * attemptCount = 0 (initial) -> 30s
 * attemptCount = 1 (first retry) -> 30s
 * attemptCount = 2 (second retry) -> 2min
 * attemptCount = 2 (third retry) -> 10min
 * Returns delay in milliseconds.
 */
function calculateNextRetryDelay(attemptCount: number): number {
  if (attemptCount < RETRY_DELAYS_MS.length) {
    return RETRY_DELAYS_MS[attemptCount];
  }
  return RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];
}

/**
 * Generates a unique worker token for this acquisition attempt.
 */
function generateWorkerToken(): string {
  return `worker_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;
}

/**
 * Attempts to acquire a distributed lock on a correction job.
 * Returns worker token if lock acquired, null if already locked by another worker.
 */
async function acquireJobLock(jobId: string, workerToken: string): Promise<string | null> {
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
      workerToken,
    },
  });

  return result.count > 0 ? workerToken : null;
}

/**
 * Renews the lease on a correction job if the worker still owns the lock.
 * Returns true if lease renewed, false if lock lost.
 */
async function renewJobLock(jobId: string, workerToken: string): Promise<boolean> {
  const result = await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      workerToken,
      lockExpiresAt: { gt: new Date() }, // Only renew if still valid
    },
    data: {
      lockExpiresAt: new Date(Date.now() + LOCK_TTL_MS),
    },
  });
  return result.count > 0;
}

/**
 * Releases the lock on a correction job only if the token matches.
 * Returns true if lock was released, false if token didn't match.
 */
async function releaseJobLock(jobId: string, workerToken: string): Promise<boolean> {
  const result = await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      workerToken,
    },
    data: { lockExpiresAt: null, workerToken: null },
  });
  return result.count > 0;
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
 * Process all pending/failed correction jobs globally (for background worker).
 * Processes PENDING jobs and FAILED jobs whose nextRetryAt is due.
 */
export async function processAllCorrectionJobsGlobal(): Promise<void> {
  const now = new Date();

  // Find all PENDING jobs, plus FAILED jobs whose nextRetryAt is due
  const jobs = await prisma.correctionJob.findMany({
    where: {
      status: { in: ["PENDING", "FAILED"] },
      OR: [
        { status: "PENDING" },
        {
          status: "FAILED",
          nextRetryAt: { lte: now }
        },
      ],
    },
    orderBy: { attemptCount: "asc" },
    take: 50, // Limit batch size
  });

  for (const job of jobs) {
    if (job.attemptCount >= MAX_CORRECTION_RETRIES) continue;

    // Get the misconception record for correction text
    const record = await prisma.misconceptionRecord.findUnique({
      where: { id: job.misconceptionRecordId },
      select: { misconceptionKey: true, studentId: true },
    });
    if (!record) continue;

    const correctionText = `Mastered (${record.misconceptionKey}): Corrected via background worker job ${job.id}`;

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
      // Ignore errors - job will be marked FAILED by processCorrectionJob
    }
  }
}

// Re-export MAX_CORRECTION_RETRIES for use in tests
export const MAX_CORRECTION_RETRIES_EXP = MAX_CORRECTION_RETRIES;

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
 * Includes reconciliation check to prevent duplicate corrections.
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

  // RECONCILIATION: Check if this correction was already applied by checking Geniffy history
  // If the correctionId marker already exists in Geniffy, the correction was already applied
  const mem = (await import("./memory.js")).space_for(studentId);
  for await (const memory of mem.memories.iterate()) {
    if (memory.text?.includes(`CorrectionId: ${correctionId}`)) {
      // Already applied - treat as success
      return {
        geniffySourceId: memory.source?.id ?? geniffySourceId,
        geniffyMemoryId: memory.id,
      };
    }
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
 * Attempts to acquire a distributed lock on a correction job.
 * Returns worker token if lock acquired, null if already locked by another worker.
 */
async function acquireJobLock(jobId: string, workerToken: string): Promise<string | null> {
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
      workerToken,
    },
  });

  return result.count > 0 ? workerToken : null;
}

/**
 * Renews the lease on a correction job if the worker still owns the lock.
 * Returns true if lease renewed, false if lock lost.
 */
async function renewJobLock(jobId: string, workerToken: string): Promise<boolean> {
  const result = await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      workerToken,
      lockExpiresAt: { gt: new Date() }, // Only renew if still valid
    },
    data: {
      lockExpiresAt: new Date(Date.now() + LOCK_TTL_MS),
    },
  });
  return result.count > 0;
}

/**
 * Releases the lock on a correction job only if the token matches.
 * Returns true if lock was released, false if token didn't match.
 */
async function releaseJobLock(jobId: string, workerToken: string): Promise<boolean> {
  const result = await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      workerToken,
    },
    data: { lockExpiresAt: null, workerToken: null },
  });
  return result.count > 0;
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
 * Process all pending/failed correction jobs globally (for background worker).
 * Processes PENDING jobs and FAILED jobs whose nextRetryAt is due.
 */
export async function processAllCorrectionJobsGlobal(): Promise<void> {
  const now = new Date();

  // Find all PENDING jobs, plus FAILED jobs whose nextRetryAt is due
  const jobs = await prisma.correctionJob.findMany({
    where: {
      status: { in: ["PENDING", "FAILED"] },
      OR: [
        { status: "PENDING" },
        {
          status: "FAILED",
          nextRetryAt: { lte: now }
        },
      ],
    },
    orderBy: { attemptCount: "asc" },
    take: 50, // Limit batch size
  });

  for (const job of jobs) {
    if (job.attemptCount >= MAX_CORRECTION_RETRIES) continue;

    // Get the misconception record for correction text
    const record = await prisma.misconceptionRecord.findUnique({
      where: { id: job.misconceptionRecordId },
      select: { misconceptionKey: true, studentId: true },
    });
    if (!record) continue;

    const correctionText = `Mastered (${record.misconceptionKey}): Corrected via background worker job ${job.id}`;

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
      // Ignore errors - job will be marked FAILED by processCorrectionJob
    }
  }
}

// Re-export MAX_CORRECTION_RETRIES for use in tests
export const MAX_CORRECTION_RETRIES_EXP = MAX_CORRECTION_RETRIES;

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
 * Includes reconciliation check to prevent duplicate corrections.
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

  // RECONCILIATION: Check if this correction was already applied by checking Geniffy history
  // If the correctionId marker already exists in Geniffy, the correction was already applied
  const mem = (await import("./memory.js")).space_for(studentId);
  for await (const memory of mem.memories.iterate()) {
    if (memory.text?.includes(`CorrectionId: ${correctionId}`)) {
      // Already applied - treat as success
      return {
        geniffySourceId: memory.source?.id ?? geniffySourceId,
        geniffyMemoryId: memory.id,
      };
    }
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
 * Attempts to acquire a distributed lock on a correction job.
 * Returns worker token if lock acquired, null if already locked by another worker.
 */
async function acquireJobLock(jobId: string, workerToken: string): Promise<string | null> {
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
      workerToken,
    },
  });

  return result.count > 0 ? workerToken : null;
}

/**
 * Renews the lease on a correction job if the worker still owns the lock.
 * Returns true if lease renewed, false if lock lost.
 */
async function renewJobLock(jobId: string, workerToken: string): Promise<boolean> {
  const result = await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      workerToken,
      lockExpiresAt: { gt: new Date() }, // Only renew if still valid
    },
    data: {
      lockExpiresAt: new Date(Date.now() + LOCK_TTL_MS),
    },
  });
  return result.count > 0;
}

/**
 * Releases the lock on a correction job only if the token matches.
 * Returns true if lock was released, false if token didn't match.
 */
async function releaseJobLock(jobId: string, workerToken: string): Promise<boolean> {
  const result = await prisma.correctionJob.updateMany({
    where: {
      id: jobId,
      workerToken,
    },
    data: { lockExpiresAt: null, workerToken: null },
  });
  return result.count > 0;
}

/**
 * Deterministic correctionId for the same mastery event.
 * Uses misconceptionRecordId + masteryEventId for stable identity.
 * This ensures the same mastery event always generates the same correctionId.
 */
function generateCorrectionId(misconceptionRecordId: string, masteryEventId: string): string {
  return `corr_${misconceptionRecordId}_${masteryEventId}`;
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
 * Generates a unique worker token for this acquisition attempt.
 */
function generateWorkerToken(): string {
  return `worker_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;
}

/**
 * Attempts to acquire a distributed lock on a correction job.
 * Returns worker token if lock acquired, null if already locked by another worker.
 */
async function acquireJobLock(jobId: string, workerToken: string): Promise<string | null> {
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
      workerToken,
    },
  });

  return result.count > 0 ? workerToken : null;
}