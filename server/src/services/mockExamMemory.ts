import { prisma } from "../db.js";
import { space_for } from "./memory.js";
export async function syncMockExamMemory(examId: string, studentId: string): Promise<void> {
  const exam = await prisma.mockExam.findFirst({ where: { id: examId, studentId }, include: { subject: true, questions: true, responses: true } });
  if (!exam || exam.status !== "SUBMITTED" || exam.geniffySyncStatus === "SYNCED") return;
  const weak = exam.questions.filter(q => !exam.responses.find(r => r.questionId === q.id)?.isCorrect).map(q => q.topic);
  const text = `[MockExamId: ${exam.id}] Historical learning evidence only; does not prove a misconception. Subject: ${exam.subject.name}. Score: ${exam.score ?? 0}%. Correct: ${exam.correctCount ?? 0}, incorrect: ${exam.incorrectCount ?? 0}, unanswered: ${exam.questions.length - exam.responses.filter(r => r.selectedAnswer).length}. Topics requiring revision: ${[...new Set(weak)].join(", ") || "None"}.`;
  try { const source = await space_for(studentId).memories.add({ text, saidAt: (exam.submittedAt ?? new Date()).toISOString() }); await prisma.mockExam.update({ where: { id: exam.id }, data: { geniffySyncStatus: "SYNCED", geniffySourceId: source.id, geniffySyncedAt: new Date(), geniffySyncError: null } }); } catch (error) { await prisma.mockExam.update({ where: { id: exam.id }, data: { geniffySyncStatus: "FAILED", geniffySyncError: error instanceof Error ? error.message : "Geniffy sync failed" } }); }
}
