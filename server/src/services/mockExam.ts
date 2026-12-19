import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
export const mockQuestionSchema=z.object({questionText:z.string().min(1),topic:z.string().min(1),options:z.array(z.string().min(1)).length(4),correctAnswer:z.string().min(1),explanation:z.string().min(1),difficulty:z.enum(["EASY","MEDIUM","HARD"])}); export const mockQuestionSetSchema=z.object({questions:z.array(mockQuestionSchema).min(1).max(20)}); export type MockQuestion=z.infer<typeof mockQuestionSchema>;
export async function generateMockQuestions(input:{subject:string;topics:string[];count:number;difficulty:"EASY"|"MEDIUM"|"HARD"}):Promise<MockQuestion[]>{const schema={type:"object",properties:{questions:{type:"array",items:{type:"object",properties:{questionText:{type:"string"},topic:{type:"string"},options:{type:"array",items:{type:"string"}},correctAnswer:{type:"string"},explanation:{type:"string"},difficulty:{type:"string",enum:["EASY","MEDIUM","HARD"]}},required:["questionText","topic","options","correctAnswer","explanation","difficulty"]}}},required:["questions"]};const ai=new GoogleGenAI({apiKey:process.env.GEMINI_API_KEY!});const r=await ai.models.generateContent({model:process.env.LLM_MODEL??"gemini-2.0-flash",contents:`Create ${input.count} MCQs for ${input.subject}; topics ${input.topics.join(",")}; difficulty ${input.difficulty}. Exactly four options each.`,config:{responseMimeType:"application/json",responseSchema:schema as never}});return mockQuestionSetSchema.parse(JSON.parse(r.text??"{}")).questions;}
export function publicQuestion(q:{id:string;position:number;topic:string;questionText:string;options:string;difficulty:string}){return {id:q.id,position:q.position,topic:q.topic,questionText:q.questionText,options:JSON.parse(q.options),difficulty:q.difficulty};}
export function scoreResponses(questions: Array<{ id: string; topic: string; correctAnswer: string }>, responses: Array<{ questionId: string; selectedAnswer?: string | null }>) {
  let correct = 0;
  const topic = new Map<string, { total: number; correct: number }>();
  for (const question of questions) topic.set(question.topic, { total: 0, correct: 0 });
  for (const question of questions) {
    const response = responses.find((item) => item.questionId === question.id);
    const entry = topic.get(question.topic)!;
    entry.total += 1;
    if (response?.selectedAnswer === question.correctAnswer) { correct += 1; entry.correct += 1; }
  }
  return { correct, incorrect: questions.length - correct, percentage: questions.length ? Math.round(correct / questions.length * 100) : 0, topic: Object.fromEntries(topic) };
}
