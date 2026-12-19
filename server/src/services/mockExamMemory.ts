import { prisma } from "../db.js";
import { space_for } from "./memory.js";
export async function syncMockExamMemory(examId: string, studentId: string): Promise<void> {
  const exam = await prisma.mockExam.findFirst({ where: { id: examId, studentId }, include: { subject: true, questions: true, responses: true } });
  if (!exam || exam.status !== "SUBMITTED" || exam.geniffySyncStatus === "SYNCED") return;
  const claimed = await prisma.mockExam.updateMany({ where: { id: exam.id, studentId, status: "SUBMITTED", geniffySyncStatus: { in: ["PENDING", "FAILED"] } }, data: { geniffySyncStatus: "SYNCING" } });
  if (!claimed.count) return;
  const responseFor = (id: string) => exam.responses.find(r => r.questionId === id);
  const weak = exam.questions.filter(q => !responseFor(q.id)?.isCorrect);
  const topics = [...new Set(weak.map(q => q.topic))];
  const details = weak.map(q => { const r = responseFor(q.id); return `Topic: ${q.topic}; Question: ${q.questionText}; Student answer: ${r?.selectedAnswer ?? "Unanswered"}; Correct answer: ${q.correctAnswer}; Explanation: ${q.explanation}`; }).join("\n");
  const topicPerformance = [...new Set(exam.questions.map(q => q.topic))].map(topic => { const qs = exam.questions.filter(q => q.topic === topic); const correct = qs.filter(q => responseFor(q.id)?.isCorrect).length; return `${topic}: ${correct}/${qs.length} correct`; }).join("; ");
  const text = `[MockExamId: ${exam.id}] Historical examination evidence only; it does not prove a misconception or mastery. Subject: ${exam.subject.name}. Date: ${exam.submittedAt?.toISOString() ?? new Date().toISOString()}. Difficulty: ${exam.difficulty}. Questions: ${exam.questionCount}. Score: ${exam.score ?? 0}%. Correct: ${exam.correctCount ?? 0}, incorrect: ${exam.incorrectCount ?? 0}, unanswered: ${exam.questions.length - exam.responses.filter(r => r.selectedAnswer).length}. Topic performance: ${topicPerformance}. Revision areas: ${topics.join(", ") || "None"}.\n${details}`;
  try { const source = await space_for(studentId).memories.add({ text, saidAt: (exam.submittedAt ?? new Date()).toISOString() }); await prisma.mockExam.update({ where: { id: exam.id }, data: { geniffySyncStatus: "SYNCED", geniffySourceId: source.id, geniffySyncedAt: new Date(), geniffySyncError: null } }); } catch (error) { await prisma.mockExam.update({ where: { id: exam.id }, data: { geniffySyncStatus: "FAILED", geniffySyncError: error instanceof Error ? error.message : "Geniffy sync failed" } }); }
}
