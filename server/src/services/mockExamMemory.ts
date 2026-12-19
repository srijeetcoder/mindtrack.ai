import { prisma } from "../db.js";
import { space_for } from "./memory.js";
export type MockExamSyncStatus = "SYNCED" | "FAILED" | "SYNCING" | "PENDING";
const LEASE_MS = 5 * 60_000;
export async function syncMockExamMemory(examId: string, studentId: string): Promise<MockExamSyncStatus> {
  const exam = await prisma.mockExam.findFirst({ where: { id: examId, studentId }, include: { subject: true, questions: true, responses: true } });
  if (!exam || exam.status !== "SUBMITTED") return "FAILED";
  if (exam.geniffySyncStatus === "SYNCED") return "SYNCED";
  const cutoff = new Date(Date.now() - LEASE_MS);
  const claimed = await prisma.mockExam.updateMany({ where: { id: exam.id, studentId, status: "SUBMITTED", OR: [{ geniffySyncStatus: { in: ["PENDING", "FAILED"] } }, { geniffySyncStatus: "SYNCING", geniffySyncStartedAt: { lt: cutoff } }] }, data: { geniffySyncStatus: "SYNCING", geniffySyncStartedAt: new Date() } });
  if (!claimed.count) return "SYNCING";
  const responseFor = (id: string) => exam.responses.find(r => r.questionId === id);
  const weak = exam.questions.filter(q => !responseFor(q.id)?.isCorrect);
  const topics = [...new Set(weak.map(q => q.topic))];
  const details = weak.map(q => { const r = responseFor(q.id); return `Topic: ${q.topic}; Question: ${q.questionText}; Student answer: ${r?.selectedAnswer ?? "Unanswered"}; Correct answer: ${q.correctAnswer}; Explanation: ${q.explanation}`; }).join("\n");
  const performance = [...new Set(exam.questions.map(q => q.topic))].map(topic => { const qs = exam.questions.filter(q => q.topic === topic); return `${topic}: ${qs.filter(q => responseFor(q.id)?.isCorrect).length}/${qs.length} correct`; }).join("; ");
  const text = `[MockExamId: ${exam.id}] Historical examination evidence only; it does not prove a misconception or mastery. Subject: ${exam.subject.name}. Date: ${exam.submittedAt?.toISOString()}. Difficulty: ${exam.difficulty}. Questions: ${exam.questionCount}. Score: ${exam.score ?? 0}%. Correct: ${exam.correctCount ?? 0}, incorrect: ${exam.incorrectCount ?? 0}, unanswered: ${exam.questions.length - exam.responses.filter(r => r.selectedAnswer).length}. Topic performance: ${performance}. Revision areas: ${topics.join(", ") || "None"}.\n${details}`;
  try {
    const space = space_for(studentId);
    let existing: any = null;
    for await (const memory of space.memories.iterate()) { if (typeof memory.text === "string" && memory.text.includes(`[MockExamId: ${exam.id}]`)) { existing = memory; break; } }
    const source = existing?.source ?? existing;
    const memoryId = existing?.id ?? existing?.memoryId ?? null;
    const result = existing ? { id: source?.id ?? null } : await space.memories.add({ text, saidAt: (exam.submittedAt ?? new Date()).toISOString() });
    await prisma.mockExam.update({ where: { id: exam.id }, data: { geniffySyncStatus: "SYNCED", geniffySourceId: result.id, geniffyMemoryId: memoryId, geniffySyncedAt: new Date(), geniffySyncStartedAt: null, geniffySyncError: null } });
    return "SYNCED";
  } catch (error) { await prisma.mockExam.update({ where: { id: exam.id }, data: { geniffySyncStatus: "FAILED", geniffySyncStartedAt: null, geniffySyncError: error instanceof Error ? error.message : "Geniffy sync failed" } }); return "FAILED"; }
}
