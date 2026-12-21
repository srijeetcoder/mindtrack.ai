import { prisma } from "../db.js";
import {
  acquireJobLock,
  releaseJobLock,
  isJobExhausted,
  calculateNextRetryDelay,
  generateCorrectionId,
  renewLease,
} from "./tutor.js";
import { collectMemories, space_for } from "./memory.js";
import { withRetry } from "../lib/retry.js";

const WORKER_POLL_INTERVAL_MS = 10_000; // Poll every 10 seconds

/**
 * Represents the background correction worker state.
 */
export interface WorkerState {
  running: boolean;
  timer: ReturnType<typeof setInterval> | null;
}

let workerState: WorkerState = {
  running: false,
  timer: null,
};

/**
 * Module-level boolean to prevent overlapping polling cycles.
 * Set before the first async operation, reset in finally.
 */
let isProcessingCycle = false;

/**
 * Internal type to track active job processing.
 */
interface ActiveJob {
  id: string;
  workerToken: string;
  startTime: number;
  lastRenewal: number;
}

const activeJobs: Map<string, ActiveJob> = new Map();
let shutdownRequested = false;

/**
 * Processes a single correction job with proper error handling.
 * Renews lease during long operations.
 */
async function processDueJob(
  job: {
    id: string;
    correctionId: string;
    masteryEventId: string | null;
    misconceptionRecordId: string;
    attemptCount: number;
    geniffySourceId: string | null;
    geniffyMemoryId: number | null;
    status: string;
  },
  workerToken: string
): Promise<void> {
  // Register this job as actively being processed
  const activeJob: ActiveJob = {
    id: job.id,
    workerToken,
    startTime: Date.now(),
    lastRenewal: Date.now(),
  };
  activeJobs.set(job.id, activeJob);

  try {
    // Get the misconception record for correction text
    const record = await prisma.misconceptionRecord.findUnique({
      where: { id: job.misconceptionRecordId },
      select: { misconceptionKey: true, geniffySourceId: true, geniffyMemoryId: true },
    });

    if (!record) return;

    const correctionText = `CorrectionId: ${job.correctionId} | MasteryEventId: ${job.masteryEventId ?? "unknown"} | ` +
      `MisconceptionRecordId: ${job.misconceptionRecordId} | Mastered (${record.misconceptionKey}): Correction applied by background worker`;

    // Increment attempt count (attempt 1 of 4)
    const newAttemptCount = job.attemptCount + 1;
    await prisma.correctionJob.update({
      where: { id: job.id, workerToken },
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

    if (!misconceptionRecord) return;

    // Execute the Geniffy correction with periodic lease renewal
    // Renewal must continue every 20 seconds while the operation is pending
    const result = await executeGeniffyCorrectionWithRenewal(
      job,
      workerToken,
      misconceptionRecord.studentId,
      correctionText
    );

      if (result) {
        // Mark as COMPLETED
      await prisma.$transaction([
        prisma.correctionJob.update({
          where: { id: job.id, workerToken },
          data: {
            status: "COMPLETED",
            geniffySourceId: result.geniffySourceId,
            geniffyMemoryId: result.geniffyMemoryId,
            errorMessage: null,
            lockExpiresAt: null,
            workerToken: null,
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
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    // Check if we've reached 4 total attempts
    const updatedAttemptCount = job.attemptCount + 1;
    if (isJobExhausted(updatedAttemptCount)) {
      // Mark as exhausted - never retry
      await prisma.correctionJob.update({
        where: { id: job.id, workerToken },
        data: {
          status: "FAILED",
          exhaustedAt: new Date(),
          nextRetryAt: null,
          errorMessage: `Job exhausted after ${4} attempts: ${errorMessage}`,
          lockExpiresAt: null,
          workerToken: null,
        },
      });
    } else {
      // Calculate next retry delay
      const retryDelay = calculateNextRetryDelay(updatedAttemptCount - 1);
      const nextRetryAt = retryDelay
        ? new Date(Date.now() + retryDelay)
        : new Date(Date.now() + 30_000);

      // Mark as FAILED for retry
      await prisma.correctionJob.update({
        where: { id: job.id, workerToken },
        data: {
          status: "FAILED",
          errorMessage,
          nextRetryAt,
          lockExpiresAt: null,
          workerToken: null,
        },
      });
    }
  } finally {
    activeJobs.delete(job.id);
  }
}

/**
 * Executes Geniffy correction with lease renewal during pending operations.
 * Renewal continues every 20 seconds while the operation is pending.
 * If renewal fails, returns null to signal lease lost.
 */
async function executeGeniffyCorrectionWithRenewal(
  job: { id: string; correctionId: string; geniffySourceId: string | null; geniffyMemoryId: number | null },
  workerToken: string,
  studentId: string,
  correctionText: string
): Promise<{ geniffySourceId: string; geniffyMemoryId: number | null } | null> {
  const mem = space_for(studentId);

  // Check for existing correction (idempotency)
  const correctionMarker = `CorrectionId: ${job.correctionId}`;
  let alreadyCorrected = false;
  for (const memory of await collectMemories(mem)) {
    if (memory.text?.includes(correctionMarker)) {
      alreadyCorrected = true;
      break;
    }
  }

  if (alreadyCorrected) {
    return {
      geniffySourceId: job.geniffySourceId ?? "",
      geniffyMemoryId: job.geniffyMemoryId,
    };
  }

  // Resolve memory ID if needed
  let memoryId = job.geniffyMemoryId;
  if (memoryId == null) {
    const resolvedId = await resolveGeniffyMemoryId(studentId, job.geniffySourceId ?? "");
    if (resolvedId == null) {
      throw new Error("Cannot execute correction: no memory ID available");
    }
    memoryId = resolvedId;
  }

  // Execute the correction with periodic lease renewal
  // The correction operation may have a pending state, so we need to renew every 20 seconds
  let lastRenewal = Date.now();
  const RENEWAL_INTERVAL_MS = 20_000;

  // Start the correction
  const correctionResult = await withRetry(async () => {
    // Re-check the dedup marker before each correction attempt.
    for (const memory of await collectMemories(mem)) {
      if (memory.text?.includes(correctionMarker)) {
        return { id: memoryId, source: { id: memory.source?.id ?? job.geniffySourceId ?? "" } } as Awaited<ReturnType<typeof mem.memories.correct>>;
      }
    }
    return mem.memories.correct(memoryId, correctionText);
  }, { label: "geniffy-correct" });

  // Renew lease after the initial correct() call
  let renewed = await renewLease(job.id, workerToken);
  if (!renewed) {
    console.warn(`Worker lost lease on job ${job.id} after initial correct()`);
    return null;
  }
  lastRenewal = Date.now();

  // Wait for the source to be ready, with periodic lease renewal
  await pollWithRenewal(
    () => withRetry(() => mem.sources.wait(correctionResult.source.id), { label: "geniffy-wait" }),
    job.id,
    workerToken,
    lastRenewal
  );

  return {
    geniffySourceId: correctionResult.source.id,
    geniffyMemoryId: correctionResult.id,
  };
}

/**
 * Polls an async operation with periodic lease renewal.
 * Renews every 20 seconds while the operation is pending.
 */
async function pollWithRenewal(
  operation: () => Promise<unknown>,
  jobId: string,
  workerToken: string,
  initialRenewal: number
): Promise<void> {
  let lastRenewal = initialRenewal;
  const RENEWAL_INTERVAL_MS = 20_000;

  // Start the operation
  let resolved = false;
  const opPromise = operation().then(() => {
    resolved = true;
  });

  while (!resolved) {
    const now = Date.now();

    // Check if it's time to renew the lease
    if (now - lastRenewal >= RENEWAL_INTERVAL_MS) {
      const renewed = await renewLease(jobId, workerToken);
      if (!renewed) {
        // Lease was lost - stop waiting
        console.warn(`Worker lost lease on job ${jobId} during wait`);
        throw new Error("Lease lost during operation");
      }
      lastRenewal = now;
    }

    // Wait a short time before checking again
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Check if operation completed
    await Promise.race([opPromise, new Promise(r => setTimeout(r, 1100))]);
  }

  await opPromise;
}

async function resolveGeniffyMemoryId(studentId: string, geniffySourceId: string): Promise<number | null> {
  const mem = space_for(studentId);
  for (const memory of await collectMemories(mem)) {
    if (memory.source?.id === geniffySourceId) {
      return memory.id;
    }
  }
  return null;
}

/**
 * Scans and processes all eligible correction jobs.
 * Processes PENDING jobs immediately, FAILED jobs when nextRetryAt is due.
 * Skips exhausted jobs.
 * Has in-flight guard to prevent overlapping processing cycles.
 */
export async function processDueCorrectionJobs(): Promise<void> {
  // In-flight guard: module-level boolean prevents two polling cycles from starting simultaneously
  if (isProcessingCycle) {
    return;
  }

  // Set guard before the first async operation
  isProcessingCycle = true;

  try {
    const now = new Date();

    // Find jobs that are:
    // - PENDING (process immediately)
    // - FAILED with nextRetryAt due (process when retry time arrives)
    // - Not exhausted
    let jobs = await prisma.correctionJob.findMany({
      where: {
        status: "PENDING",
        exhaustedAt: null,
      },
      orderBy: { attemptCount: "asc" },
    });

    // Also find FAILED jobs where nextRetryAt is due
    const dueRetryJobs = await prisma.correctionJob.findMany({
      where: {
        status: "FAILED",
        exhaustedAt: null,
        nextRetryAt: { lte: now },
      },
      orderBy: { attemptCount: "asc" },
    });

    jobs = [...jobs, ...dueRetryJobs];

    // Process each job
    for (const job of jobs) {
      if (isJobExhausted(job.attemptCount)) continue;

      try {
        // Acquire lock with worker token
        const workerToken = await acquireJobLock(job.id);
        if (!workerToken) {
          // Another worker has the lock, skip this job
          continue;
        }

        // Process the job with the locally held token
        await processDueJob(job, workerToken);
      } catch (error) {
        console.error(`Error processing correction job ${job.id}:`, error);
        // Ensure lock is released on error - use BOTH job ID and workerToken
        if (activeJobs.has(job.id)) {
          const activeJob = activeJobs.get(job.id)!;
          await releaseJobLock(job.id, activeJob.workerToken);
        } else {
          // Try to find the token from the database
          const jobRecord = await prisma.correctionJob.findUnique({
            where: { id: job.id },
            select: { workerToken: true },
          });
          if (jobRecord?.workerToken) {
            await releaseJobLock(job.id, jobRecord.workerToken);
          }
        }
      }
    }
  } finally {
    isProcessingCycle = false;
  }
}

/**
 * Starts the background correction worker.
 * - Immediate scan on startup (after recoverJobs completes)
 * - Polls every 10 seconds
 * - Processes PENDING jobs immediately
 * - Processes FAILED jobs when nextRetryAt is due
 * - Has in-flight guard to prevent overlapping processing cycles
 */
export function startWorker(): void {
  if (workerState.running) {
    return;
  }

  workerState.running = true;
  activeJobs.clear();
  isProcessingCycle = false;
  shutdownRequested = false;

  // Set up polling interval
  workerState.timer = setInterval(() => {
    processDueCorrectionJobs().catch((error) => {
      console.error("Error in worker polling:", error);
    });
  }, WORKER_POLL_INTERVAL_MS);

  console.log("Correction worker started");
}

/**
 * Stops the background correction worker asynchronously.
 * - Stops polling
 * - Waits for active processing cycles to complete
 * - Does not disconnect Prisma while jobs are still using it
 */
export async function stopWorker(): Promise<void> {
  if (!workerState.running) {
    return;
  }

  console.log("Stopping worker, waiting for active jobs...");

  // Signal shutdown - no new jobs will be picked up
  shutdownRequested = true;

  // Stop the polling interval
  if (workerState.timer) {
    clearInterval(workerState.timer);
    workerState.timer = null;
  }

  // Wait for active jobs to complete (with timeout for safety)
  const timeoutMs = 30_000; // 30 second timeout
  const startTime = Date.now();

  while (activeJobs.size > 0 && Date.now() - startTime < timeoutMs) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  if (activeJobs.size > 0) {
    console.warn(`Worker stop timeout: ${activeJobs.size} jobs still processing - these will be recovered on restart`);
  }

  workerState.running = false;
  shutdownRequested = false;
  isProcessingCycle = false;
  console.log("Correction worker stopped");
}

/**
 * Checks if the worker is currently running.
 */
export function isWorkerRunning(): boolean {
  return workerState.running;
}

/**
 * Checks if there are active jobs being processed.
 */
export function hasActiveJobs(): boolean {
  return activeJobs.size > 0;
}

/**
 * Recovers eligible jobs after server restart.
 * This should be called on server startup before the worker starts.
 * Returns the number of jobs found.
 */
export async function recoverJobs(): Promise<{ recovered: number; failed: number[] }> {
  const now = new Date();

  // Find jobs that were in PENDING or FAILED state (not exhausted)
  const jobs = await prisma.correctionJob.findMany({
    where: {
      status: { in: ["PENDING", "FAILED"] },
      OR: [
        { nextRetryAt: null },
        { nextRetryAt: { lte: now } },
      ],
      exhaustedAt: null,
    },
  });

  // Clear expired locks (lockExpiresAt in the past)
  await prisma.correctionJob.updateMany({
    where: {
      lockExpiresAt: { lt: now },
      workerToken: { not: null },
    },
    data: {
      lockExpiresAt: null,
      workerToken: null,
    },
  });

  return { recovered: jobs.length, failed: [] };
}
