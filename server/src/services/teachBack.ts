import { randomUUID } from "crypto";
import { prisma } from "../db.js";
import { getAIProvider, type TeachBackEvaluation } from "./ai.js";
import { remember } from "./memory.js";
import { generateCorrectionId, TutorError } from "./tutor.js";

export interface TeachBackResult {
  attemptId: string;
  evaluation: TeachBackEvaluation;
  misconception: {
    id: string;
    misconceptionKey: string;
    status: string;
    correctTargetedStreak: number;
  };
  memorySaved: boolean;
  sandbox?: boolean;
}

/**
 * Feynman "Teach It Back": the student explains a previously-misunderstood
 * concept in their own words. Gemini judges the explanation against the
 * recorded misconception. A STRONG teach-back counts as one piece of
 * targeted evidence in the existing mastery state machine
 * (ACTIVE -> REINFORCING -> MASTERED, two honest successes), exactly like a
 * correct targeted answer with valid reasoning. ALMOST/SHAKY change nothing
 * except being remembered, so trying can never punish the student.
 * No schema change: the teach-back is stored as a targeted Attempt.
 */
export async function submitTeachBack(
  studentId: string,
  input: { misconceptionId: string; explanation: string; language: "en" | "bn"; sandbox?: boolean }
): Promise<TeachBackResult> {
  const record = await prisma.misconceptionRecord.findFirst({
    where: { id: input.misconceptionId, studentId },
  });
  if (!record) throw new TutorError(404, "Misconception not found");
  if (record.status === "MASTERED") {
    throw new TutorError(409, "This idea is already mastered");
  }

  const provider = getAIProvider();
  if (!provider.evaluateTeachBack) {
    throw new TutorError(503, "Teach-back evaluation is unavailable");
  }
  const evaluation = await provider.evaluateTeachBack({
    topic: record.topic,
    misconceptionKey: record.misconceptionKey,
    misconceptionDescription: record.description,
    explanation: input.explanation,
    language: input.language,
  });

  const now = new Date();
  const strong = evaluation.verdict === "STRONG";
  if (input.sandbox) {
    const streak = strong ? record.correctTargetedStreak + 1 : record.correctTargetedStreak;
    return { attemptId:`sandbox-${randomUUID()}`, evaluation, misconception:{id:record.id,misconceptionKey:record.misconceptionKey,status:strong?(streak>=2?"MASTERED":"REINFORCING"):record.status,correctTargetedStreak:streak}, memorySaved:false, sandbox:true };
  }
  const attempt = await prisma.attempt.create({
    data: {
      studentId,
      batchId: record.batchId,
      topic: record.topic,
      questionText: `Teach it back: explain ${record.topic} in your own words (${record.misconceptionKey}).`,
      studentAnswer: input.explanation.slice(0, 1000),
      studentReasoning: input.explanation,
      isCorrect: strong,
      reasoningValid: strong,
      aiFeedback: evaluation.feedback,
      isTargeted: true,
      targetMisconceptionId: record.id,
      language: input.language,
      createdAt: now,
    },
  });

  let status: string = record.status;
  let streak = record.correctTargetedStreak;
  if (strong) {
    streak = record.correctTargetedStreak + 1;
    if (streak === 1) {
      const updated = await prisma.misconceptionRecord.update({
        where: { id: record.id },
        data: { status: "REINFORCING", correctTargetedStreak: 1, lastSeenAt: now, masteredAt: null, masteryEventId: null },
      });
      status = updated.status;
    } else {
      const masteryEventId = randomUUID();
      const correctionId = generateCorrectionId(record.id, masteryEventId);
      await prisma.$transaction([
        prisma.misconceptionRecord.update({
          where: { id: record.id },
          data: { status: "MASTERED", correctTargetedStreak: streak, masteredAt: now, lastSeenAt: now, masteryEventId },
        }),
        prisma.masteryEvent.create({
          data: { id: masteryEventId, misconceptionRecordId: record.id, attemptId: attempt.id, correctionId },
        }),
        prisma.correctionJob.create({
          data: {
            misconceptionRecordId: record.id,
            masteryEventId,
            correctionId,
            status: "PENDING",
            attemptCount: 0,
            geniffySourceId: record.geniffySourceId,
            geniffyMemoryId: record.geniffyMemoryId,
            nextRetryAt: new Date(Date.now() + 30_000),
          },
        }),
      ]);
      status = "MASTERED";
    }
  } else {
    await prisma.misconceptionRecord.update({
      where: { id: record.id },
      data: { lastSeenAt: now },
    });
  }

  let memorySaved = false;
  try {
    const saved = await remember(studentId, {
      text:
        `Date: ${now.toISOString()} | TeachBack | Topic: ${record.topic} | ` +
        `Misconception: ${record.misconceptionKey} (${record.description}) | ` +
        `Student explanation: ${input.explanation} | Verdict: ${evaluation.verdict} | ` +
        `Feedback: ${evaluation.feedback} | AttemptId: ${attempt.id} | MisconceptionRecordId: ${record.id}` +
        (evaluation.aiProvider ? ` | AITask: teach_back | AIProvider: ${evaluation.aiProvider}${evaluation.aiModel ? ` | AIModel: ${evaluation.aiModel}` : ""}` : ""),
      attemptDate: now,
      attemptId: attempt.id,
    });
    await prisma.attempt.update({
      where: { id: attempt.id },
      data: {
        geniffySourceId: saved.geniffySourceId,
        geniffyMemoryId: saved.geniffyMemoryId,
        geniffySyncStatus: "COMPLETED",
        geniffySyncError: null,
      },
    });
    memorySaved = true;
  } catch (error) {
    await prisma.attempt.update({
      where: { id: attempt.id },
      data: {
        geniffySyncStatus: "FAILED",
        geniffySyncError: error instanceof Error ? error.message : String(error),
      },
    });
  }

  return {
    attemptId: attempt.id,
    evaluation,
    misconception: { id: record.id, misconceptionKey: record.misconceptionKey, status, correctTargetedStreak: streak },
    memorySaved,
  };
}
