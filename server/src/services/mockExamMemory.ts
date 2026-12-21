import { NotFoundError, type Geniffy, type Source } from "geniffy";
import { prisma } from "../db.js";
import { collectMemories, space_for } from "./memory.js";
import { withRetry } from "../lib/retry.js";

export type MockExamSyncStatus = "SYNCED" | "FAILED" | "SYNCING" | "PENDING";

export interface MockExamSyncOptions {
  /** How long a SYNCING claim is considered owned before it can be reclaimed. */
  leaseMs?: number;
  /** How often a live worker renews its lease while Geniffy processes. */
  heartbeatMs?: number;
  /** Upper bound for one sources.wait() call. */
  waitTimeoutMs?: number;
}

const DEFAULT_LEASE_MS = 5 * 60_000;
const DEFAULT_WAIT_TIMEOUT_MS = 4 * 60_000;

/**
 * Synchronise one submitted Mock Exam into the student's Geniffy space.
 *
 * Delivery guarantee (deliberately not "exactly once"): at-least-once
 * attempts with idempotent recovery. Every attempt for an exam uses the same
 * Geniffy externalId and the same stable [MockExamId: ...] marker, so a retry
 * after a crash between Geniffy's save and Prisma's update recovers the
 * existing source/memory instead of creating a second one. A conditional
 * database claim plus a lease token (the claim timestamp, renewed by
 * heartbeat) ensures only one worker writes the final status; an expired
 * worker that lost its lease cannot overwrite a newer worker's result.
 * The record is marked SYNCED only after sources.wait() reports the source
 * as "learned" and the identifiers have been persisted.
 */
export async function syncMockExamMemory(
  examId: string,
  studentId: string,
  options: MockExamSyncOptions = {}
): Promise<MockExamSyncStatus> {
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const heartbeatMs =
    options.heartbeatMs ?? Math.max(1_000, Math.min(60_000, Math.floor(leaseMs / 3)));
  const waitTimeoutMs = options.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;

  const exam = await prisma.mockExam.findFirst({
    where: { id: examId, studentId },
    include: { subject: true, questions: true, responses: true },
  });
  if (!exam || exam.status !== "SUBMITTED") return "FAILED";
  if (exam.geniffySyncStatus === "SYNCED") return "SYNCED";

  // Conditional claim: only one worker can move PENDING/FAILED, or an
  // expired SYNCING lease, into SYNCING. The claim timestamp doubles as the
  // lease ownership token for every later write by this worker.
  let leaseToken = new Date();
  const cutoff = new Date(Date.now() - leaseMs);
  const claimed = await prisma.mockExam.updateMany({
    where: {
      id: exam.id,
      studentId,
      status: "SUBMITTED",
      OR: [
        { geniffySyncStatus: { in: ["PENDING", "FAILED"] } },
        { geniffySyncStatus: "SYNCING", geniffySyncStartedAt: { lt: cutoff } },
      ],
    },
    data: { geniffySyncStatus: "SYNCING", geniffySyncStartedAt: leaseToken },
  });
  if (!claimed.count) {
    const current = await prisma.mockExam.findFirst({
      where: { id: exam.id, studentId },
      select: { geniffySyncStatus: true },
    });
    return current?.geniffySyncStatus === "SYNCED" ? "SYNCED" : "SYNCING";
  }

  let renewalInFlight = false;
  const heartbeat = setInterval(() => {
    if (renewalInFlight) return;
    renewalInFlight = true;
    const nextToken = new Date();
    prisma.mockExam
      .updateMany({
        where: {
          id: exam.id,
          studentId,
          geniffySyncStatus: "SYNCING",
          geniffySyncStartedAt: leaseToken,
        },
        data: { geniffySyncStartedAt: nextToken },
      })
      .then((renewed) => {
        if (renewed.count) leaseToken = nextToken;
      })
      .catch(() => {
        // A failed renewal is not fatal by itself; the conditional final
        // write still protects against overwriting a newer worker.
      })
      .finally(() => {
        renewalInFlight = false;
      });
  }, heartbeatMs);
  heartbeat.unref?.();

  const marker = `[MockExamId: ${exam.id}]`;
  const externalId = `mock_exam_${exam.id}`;

  try {
    const space = space_for(studentId);
    // Idempotent: every attempt re-checks externalId/marker before any add.
    const { sourceId, memoryId } = await withRetry(
      () => saveOrRecover(space, { exam, marker, externalId, waitTimeoutMs }),
      { label: "geniffy-mock-sync", retryIf: (e) => /was not learned \(status: (waiting|reading)/.test(e instanceof Error ? e.message : String(e)) }
    );

    const persisted = await prisma.mockExam.updateMany({
      where: {
        id: exam.id,
        studentId,
        status: "SUBMITTED",
        geniffySyncStatus: "SYNCING",
        geniffySyncStartedAt: leaseToken,
      },
      data: {
        geniffySyncStatus: "SYNCED",
        geniffySourceId: sourceId,
        geniffyMemoryId: memoryId,
        geniffySyncedAt: new Date(),
        geniffySyncStartedAt: null,
        geniffySyncError: null,
      },
    });
    // Zero rows means the lease was reclaimed while we worked; the newer
    // worker owns the outcome and will recover this same Geniffy source.
    if (!persisted.count) return "SYNCING";
    return "SYNCED";
  } catch (error) {
    const failed = await prisma.mockExam
      .updateMany({
        where: {
          id: exam.id,
          studentId,
          geniffySyncStatus: "SYNCING",
          geniffySyncStartedAt: leaseToken,
        },
        data: {
          geniffySyncStatus: "FAILED",
          geniffySyncStartedAt: null,
          geniffySyncError:
            error instanceof Error ? error.message : "Geniffy sync failed",
        },
      })
      .catch(() => ({ count: 0 }));
    if (!failed.count) return "SYNCING";
    return "FAILED";
  } finally {
    clearInterval(heartbeat);
  }
}

interface ExamForSync {
  id: string;
  difficulty: string;
  questionCount: number;
  score: number | null;
  correctCount: number | null;
  incorrectCount: number | null;
  submittedAt: Date | null;
  subject: { name: string };
  questions: Array<{
    id: string;
    topic: string;
    questionText: string;
    correctAnswer: string;
    explanation: string;
  }>;
  responses: Array<{ questionId: string; selectedAnswer: string | null }>;
}

async function saveOrRecover(
  space: Geniffy,
  input: {
    exam: ExamForSync;
    marker: string;
    externalId: string;
    waitTimeoutMs: number;
  }
): Promise<{ sourceId: string | null; memoryId: string | null }> {
  const { exam, marker, externalId, waitTimeoutMs } = input;

  // 1. Recover by externalId: covers a previous attempt that saved to
  //    Geniffy but crashed before Prisma persisted the identifiers, even if
  //    the memory has not been learned (and so is not yet iterable) yet.
  const byExternalId = await getSourceByExternalId(space, externalId);
  if (byExternalId) {
    const learned = await waitUntilLearned(space, byExternalId.id, waitTimeoutMs);
    const memoryId = await findMemoryId(space, marker, learned.id);
    return { sourceId: learned.id, memoryId };
  }

  // 2. Recover by stable marker: covers memories saved before externalId was
  //    used, or whose source lookup is unavailable.
  const existing = await findExistingMemory(space, marker);
  if (existing) {
    if (existing.sourceId) {
      const learned = await waitUntilLearned(space, existing.sourceId, waitTimeoutMs);
      return { sourceId: learned.id, memoryId: existing.memoryId };
    }
    // A learned memory without a source reference is still proof of save.
    return { sourceId: null, memoryId: existing.memoryId };
  }

  // 3. First save. The deterministic externalId makes even this call
  //    idempotent in Geniffy: re-sending updates the same source.
  const source = await space.memories.add({
    text: buildExamMemoryText(exam, marker),
    saidAt: (exam.submittedAt ?? new Date()).toISOString(),
    externalId,
    labels: { kind: "mock_exam", mock_exam_id: exam.id },
  });
  const learned = await waitUntilLearned(space, source.id, waitTimeoutMs);
  const memoryId = await findMemoryId(space, marker, learned.id);
  return { sourceId: learned.id, memoryId };
}

async function getSourceByExternalId(
  space: Geniffy,
  externalId: string
): Promise<Source | null> {
  try {
    return await space.sources.get({ externalId });
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    // Mocks and older transports may surface a plain 404-shaped error.
    const status = (error as { status?: unknown })?.status;
    const code = (error as { code?: unknown })?.code;
    if (status === 404 || code === "not_found") return null;
    throw error;
  }
}

async function waitUntilLearned(
  space: Geniffy,
  sourceId: string,
  waitTimeoutMs: number
): Promise<Source> {
  const source = await space.sources.wait(sourceId, { timeoutMs: waitTimeoutMs });
  if (source.status !== "learned") {
    throw new Error(
      `Geniffy source ${source.id} was not learned (status: ${source.status}` +
        `${source.error ? `, error: ${source.error}` : ""})`
    );
  }
  return source;
}

async function findExistingMemory(
  space: Geniffy,
  marker: string
): Promise<{ memoryId: string; sourceId: string | null } | null> {
  for (const memory of await collectMemories(space)) {
    if (typeof memory.text === "string" && memory.text.includes(marker)) {
      return {
        memoryId: String(memory.id),
        sourceId: memory.source?.id ?? null,
      };
    }
  }
  return null;
}

async function findMemoryId(
  space: Geniffy,
  marker: string,
  sourceId: string
): Promise<string | null> {
  for (const memory of await collectMemories(space)) {
    if (
      memory.source?.id === sourceId ||
      (typeof memory.text === "string" && memory.text.includes(marker))
    ) {
      return String(memory.id);
    }
  }
  return null;
}

function buildExamMemoryText(exam: ExamForSync, marker: string): string {
  const responseFor = (id: string) =>
    exam.responses.find((r) => r.questionId === id);
  const weak = exam.questions.filter(
    (q) => responseFor(q.id)?.selectedAnswer !== q.correctAnswer
  );
  const topics = [...new Set(weak.map((q) => q.topic))];
  const details = weak
    .map((q) => {
      const r = responseFor(q.id);
      return `Topic: ${q.topic}; Question: ${q.questionText}; Student answer: ${r?.selectedAnswer ?? "Unanswered"}; Correct answer: ${q.correctAnswer}; Explanation: ${q.explanation}`;
    })
    .join("\n");
  const performance = [...new Set(exam.questions.map((q) => q.topic))]
    .map((topic) => {
      const qs = exam.questions.filter((q) => q.topic === topic);
      const correct = qs.filter(
        (q) => responseFor(q.id)?.selectedAnswer === q.correctAnswer
      ).length;
      return `${topic}: ${correct}/${qs.length} correct`;
    })
    .join("; ");
  return (
    `${marker} Historical examination evidence only; it does not prove a ` +
    `misconception or mastery. Subject: ${exam.subject.name}. ` +
    `Date: ${exam.submittedAt?.toISOString()}. Difficulty: ${exam.difficulty}. ` +
    `Questions: ${exam.questionCount}. Score: ${exam.score ?? 0}%. ` +
    `Correct: ${exam.correctCount ?? 0}, incorrect: ${exam.incorrectCount ?? 0}, ` +
    `unanswered: ${exam.questions.length - exam.responses.filter((r) => r.selectedAnswer).length}. ` +
    `Topic performance: ${performance}. Revision areas: ${topics.join(", ") || "None"}.\n${details}`
  );
}
