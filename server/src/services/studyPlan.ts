import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { prisma } from "../db.js";

export const studyPlanSessionSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(1).max(200),
  topic: z.string().min(1).max(200),
  objectives: z.array(z.string().min(1).max(500)).min(1).max(8),
  durationMinutes: z.number().int().min(15).max(480),
  sessionType: z.enum(["LEARNING", "PRACTICE", "REVISION", "MOCK_PREPARATION", "FINAL_REVISION"]),
  instructions: z.string().max(2000).optional().default(""),
  activities: z.array(z.string().max(500)).default([]),
});

export const studyPlanOutputSchema = z.object({
  title: z.string().min(1).max(200),
  preparationStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sessions: z.array(studyPlanSessionSchema).min(1).max(500),
});

export type StudyPlanOutput = z.infer<typeof studyPlanOutputSchema>;

const responseSchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    preparationStartDate: { type: "string" },
    examDate: { type: "string" },
    sessions: { type: "array", items: {
      type: "object",
      properties: {
        date: { type: "string" }, title: { type: "string" }, topic: { type: "string" },
        objectives: { type: "array", items: { type: "string" } },
        durationMinutes: { type: "integer" },
        sessionType: { type: "string", enum: ["LEARNING", "PRACTICE", "REVISION", "MOCK_PREPARATION", "FINAL_REVISION"] },
        instructions: { type: "string" }, activities: { type: "array", items: { type: "string" } },
      },
      required: ["date", "title", "topic", "objectives", "durationMinutes", "sessionType", "instructions", "activities"],
      additionalProperties: false,
    } },
  },
  required: ["title", "preparationStartDate", "examDate", "sessions"],
  additionalProperties: false,
} as const;

function parseOutput(raw: string): StudyPlanOutput {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/\s*```$/, "").trim();
  let value: unknown;
  try { value = JSON.parse(cleaned); } catch { throw new Error("Study plan AI returned invalid JSON"); }
  const parsed = studyPlanOutputSchema.safeParse(value);
  if (!parsed.success) throw new Error(`Study plan AI output failed validation: ${parsed.error.message}`);
  return parsed.data;
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function validateStudyPlanSchedule(output: StudyPlanOutput, examDate: Date, topics: string[], dailyHours: number): void {
  const exam = dateOnly(examDate);
  const required = new Set(topics.map((topic) => topic.toLowerCase()));
  const covered = new Set(output.sessions.map((session) => session.topic.toLowerCase()));
  for (const topic of required) if (![...covered].some((value) => value.includes(topic) || topic.includes(value))) {
    throw new Error(`Study plan does not schedule required topic: ${topic}`);
  }
  for (const session of output.sessions) {
    if (session.date >= exam) throw new Error("Study plan contains a session on or after the exam date");
    if (session.durationMinutes > dailyHours * 60) throw new Error("Study plan exceeds the daily study-hours limit");
  }
}

export async function generateStudyPlan(input: {
  subjectName: string; academicLevel?: string | null; examDate: Date; topics: string[]; dailyHours: number; notes?: string;
}): Promise<StudyPlanOutput> {
  const apiKey = process.env.STUDY_PLAN_GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("STUDY_PLAN_GEMINI_API_KEY is not configured");
  const client = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const prompt = `Create a realistic exam preparation schedule as JSON only. Subject: ${input.subjectName}. Academic level: ${input.academicLevel ?? "not specified"}. Exam date: ${dateOnly(input.examDate)}. Preparation starts: ${dateOnly(start)}. Topics that must all be covered: ${input.topics.join(", ")}. Daily limit: ${input.dailyHours} hours. Notes: ${input.notes ?? "none"}. Every session must be before the exam, use spaced revision and practice, and reserve final revision. Do not invent dates outside the preparation period.`;
  try {
    const interaction = await client.interactions.create({
      model: process.env.STUDY_PLAN_LLM_MODEL ?? process.env.LLM_MODEL ?? "gemini-4-hydrogen",
      input: prompt,
      response_format: { type: "json_schema", json_schema: responseSchema },
    } as never);
    const raw = (interaction as { output_text?: string }).output_text ?? "";
    const output = parseOutput(raw);
    validateStudyPlanSchedule(output, input.examDate, input.topics, input.dailyHours);
    return output;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("429") || message.toLowerCase().includes("quota")) throw new Error("Study plan Gemini quota exceeded; please retry later");
    throw new Error(`Study plan generation failed: ${message}`);
  }
}

export async function serializeStudyPlan(id: string, studentId: string) {
  return prisma.studyPlan.findFirst({ where: { id, studentId }, include: { subject: true, sessions: { orderBy: { sessionDate: "asc" } } } });
}
