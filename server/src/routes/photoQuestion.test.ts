import {afterAll,beforeAll,describe,expect,it,vi} from "vitest";import express from "express";import request from "supertest";
import {prisma} from "../db.js";import {hashPassword,signAuthToken} from "../lib/auth.js";import {_setAIProviderForTest} from "../services/ai.js";import tutorRouter from "./tutor.js";
const app=express();app.use(express.json({limit:"5mb"}));app.use("/api/tutor",tutorRouter);
const s=Date.now();let uid="",sid="",tid="",token="";
describe("photo question",()=>{beforeAll(async()=>{const u=await prisma.user.create({data:{email:`photo_${s}@mindtrack.test`,name:"Photo",passwordHash:await hashPassword("Password123!"),role:"STUDENT"}});uid=u.id;token=signAuthToken({userId:uid,role:"STUDENT"});
 const sub=await prisma.subject.create({data:{studentId:uid,name:"Maths"}});sid=sub.id;const top=await prisma.topic.create({data:{subjectId:sid,title:"Fractions"}});tid=top.id;
 _setAIProviderForTest({generateQuestion:vi.fn(),evaluateAttempt:vi.fn(),extractQuestionImage:vi.fn().mockResolvedValue({questionText:"What is 1/2 + 1/3?",topic:"Fractions"})} as never);});
 afterAll(async()=>{_setAIProviderForTest(null);await prisma.generatedQuestion.deleteMany({where:{studentId:uid}});await prisma.subject.deleteMany({where:{studentId:uid}});await prisma.user.deleteMany({where:{id:uid}});await prisma.$disconnect()});
 it("rejects bad type and unauthenticated",async()=>{
  expect((await request(app).post("/api/tutor/extract-question").send({subjectId:sid,topicId:tid,mimeType:"image/gif",imageBase64:"a".repeat(200)})).status).toBe(401);
  expect((await request(app).post("/api/tutor/extract-question").set("Authorization",`Bearer ${token}`).send({subjectId:sid,topicId:tid,mimeType:"image/gif",imageBase64:"a".repeat(200)})).status).toBe(400);});
 it("extracts and creates answerable question, stores no image",async()=>{
  const res=await request(app).post("/api/tutor/extract-question").set("Authorization",`Bearer ${token}`).send({subjectId:sid,topicId:tid,mimeType:"image/png",imageBase64:"a".repeat(200),language:"en"});
  expect(res.status).toBe(201);expect(res.body.questionText).toContain("1/2");
  const q=await prisma.generatedQuestion.findUnique({where:{id:res.body.questionId}});expect(q?.questionText).toContain("1/2");expect(JSON.stringify(q)).not.toContain("aaaa");});});
