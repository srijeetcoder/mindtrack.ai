import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express"; import request from "supertest";
import { prisma } from "../db.js"; import { hashPassword, signAuthToken } from "../lib/auth.js";
import { _setAIProviderForTest } from "../services/ai.js";
import { createSandboxQuestionId, submitAttempt } from "../services/tutor.js";
import { submitTeachBack } from "../services/teachBack.js";
import { blockJudgeMutations } from "../middleware/judgeSandbox.js";
const suffix=Date.now(); const email=`judge_sandbox_${suffix}@mindtrack.test`; const prev=process.env.JUDGE_DEMO_EMAIL;
let userId="", recordId="", token="";
const app=express(); app.use(express.json()); app.use(blockJudgeMutations);
app.post("/api/subjects",(_req,res)=>res.json({ok:true})); app.post("/api/tutor/submit",(_req,res)=>res.json({ok:true}));
describe("Judge sandbox CP9",()=>{
 beforeAll(async()=>{process.env.JUDGE_DEMO_EMAIL=email;
  const u=await prisma.user.create({data:{email,name:"Judge",passwordHash:await hashPassword("Password123!"),role:"STUDENT"}}); userId=u.id;
  token=signAuthToken({userId,role:"STUDENT"});
  const r=await prisma.misconceptionRecord.create({data:{studentId:userId,topic:"Fractions",misconceptionKey:"add_denoms",description:"Adds denominators",status:"ACTIVE"}}); recordId=r.id;
  _setAIProviderForTest({generateQuestion:vi.fn(),evaluateAttempt:vi.fn().mockResolvedValue({isCorrect:false,reasoningValid:false,feedback:"No",misconceptionKey:"add_denoms",misconceptionDescription:"Adds denominators"}),evaluateTeachBack:vi.fn().mockResolvedValue({verdict:"STRONG",feedback:"Great",missing:null})} as never);
 });
 afterAll(async()=>{_setAIProviderForTest(null); if(prev===undefined)delete process.env.JUDGE_DEMO_EMAIL;else process.env.JUDGE_DEMO_EMAIL=prev;
  await prisma.attempt.deleteMany({where:{studentId:userId}}); await prisma.misconceptionRecord.deleteMany({where:{studentId:userId}}); await prisma.user.deleteMany({where:{id:userId}}); await prisma.$disconnect();});
 it("blocks mutating writes, allows tutor submit",async()=>{
  const blocked=await request(app).post("/api/subjects").set("Authorization",`Bearer ${token}`).send({name:"X"});
  expect(blocked.status).toBe(403); expect(blocked.body.code).toBe("JUDGE_SANDBOX");
  const allowed=await request(app).post("/api/tutor/submit").set("Authorization",`Bearer ${token}`).send({});
  expect(allowed.status).toBe(200);
 });
 it("sandbox attempt + teach-back persist nothing",async()=>{
  const qid=createSandboxQuestionId({studentId:userId,batchId:null,subjectId:null,topicId:null,topic:"Fractions",questionText:"1/2+1/3?",isTargeted:true,targetMisconceptionId:recordId});
  const res=await submitAttempt(userId,{questionId:qid,studentAnswer:"2/5",studentReasoning:"add tops and bottoms",confidence:"SURE",language:"en",sandbox:true});
  expect(res.sandbox).toBe(true); expect(res.misconception?.status).toBe("ACTIVE");
  const tb=await submitTeachBack(userId,{misconceptionId:recordId,explanation:"Find a common denominator first, then add numerators only.",language:"en",sandbox:true});
  expect(tb.sandbox).toBe(true); expect(tb.memorySaved).toBe(false); expect(tb.misconception.status).toBe("REINFORCING");
  expect(await prisma.attempt.count({where:{studentId:userId}})).toBe(0);
  expect(await prisma.generatedQuestion.count({where:{studentId:userId}})).toBe(0);
  const rec=await prisma.misconceptionRecord.findUnique({where:{id:recordId}}); expect(rec?.status).toBe("ACTIVE"); expect(rec?.correctTargetedStreak).toBe(0);
 });
});
