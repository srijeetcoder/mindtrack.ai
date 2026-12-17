import { prisma } from "../db.js";
import { getAIProvider, type AttemptEvaluation } from "./ai.js";
import { recall, recall_batch_context, remember, recallFilteredBriefing } from "./memory.js";

const MAX_REGENERATION_ATTEMPTS = 3;
const RECENT_QUESTION_LOOKBACK = 5;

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
 * Gets the set of misconception keys that are ACTIVE or REINFORCING for a student/topic/batch.
 * This is used to filter Geniffy briefing to mark mastered items as historical.
 */
async function getActiveMisconceptionKeys(
  studentId: string,
  batchId: string,
  topic: string
): Promise<Set<string>> {
  const records = await prisma.misconceptionRecord.findMany({
    where: {
      studentId,
      batchId,
      topic,
      status: { in: ["ACTIVE", "REINFORCING"] },
    },
    select: { misconceptionKey: true },
  });
  return new Set(records.map((r) => r.misconceptionKey));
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

  // Find active/reinforcing misconceptions to cross-check against Geniffy briefing
  const activeKeys = await getActiveMisconceptionKeys(studentId, enrollment.batchId, topic);

  // Retrieve student memories via Geniffy briefing, filtered against SQLite status
  const studentBriefing = await recallFilteredBriefing(studentId, topic, activeKeys);
  const batchContext = await recall_batch_context(enrollment.batchId, topic).catch(
    () => ""
  );

  // Find an active or reinforcing misconception on this topic to target.
  // MASTERED misconceptions are explicitly excluded.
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
    targetMisconception: targetRecord
      ? {
          misconceptionKey: targetRecord.misconceptionKey,
          description: targetRecord.description,
          status: targetRecord.status,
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
      targetMisconception: targetRecord
        ? {
            misconceptionKey: targetRecord.misconceptionKey,
            description: targetRecord.description,
            status: targetRecord.status,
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
          // Only add correction memory if not already MASTERED (prevent duplicate corrections)
          let correctedSourceId = targetRecord.geniffySourceId;
          let correctedMemoryId = targetRecord.geniffyMemoryId;

          if (targetRecord.status !== "MASTERED" && targetRecord.geniffyMemoryId != null) {
            const corr = await remember(studentId, {
              text: `Mastered (${targetRecord.misconceptionKey}): Student answered ${questionText} correctly with valid reasoning: ${input.studentReasoning}`,
              attemptDate,
              isMasteredCorrection: true,
              existingMemoryId: targetRecord.geniffyMemoryId,
              attemptId: input.questionId, // deduplicate by question ID
            });
            correctedSourceId = corr.geniffySourceId;
            correctedMemoryId = corr.geniffyMemoryId;
          }

          attemptGeniffySourceId = correctedSourceId;
          attemptGeniffyMemoryId = correctedMemoryId;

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
