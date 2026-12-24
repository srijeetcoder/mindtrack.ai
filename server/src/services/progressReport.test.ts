import {afterAll,beforeAll,describe,expect,it} from "vitest";import {prisma} from "../db.js";import {hashPassword} from "../lib/auth.js";import {getProgressReport} from "./tutor.js";
const s=Date.now();let uid="";
describe("progress report",()=>{beforeAll(async()=>{const u=await prisma.user.create({data:{email:`report_${s}@mindtrack.test`,name:"Report",passwordHash:await hashPassword("Password123!"),role:"STUDENT"}});uid=u.id;
 await prisma.attempt.createMany({data:[{studentId:uid,topic:"Fractions",questionText:"q",studentAnswer:"a",studentReasoning:"r",isCorrect:true,reasoningValid:true,aiFeedback:"ok"},{studentId:uid,topic:"Fractions",questionText:"q2",studentAnswer:"a",studentReasoning:"r",isCorrect:false,reasoningValid:false,aiFeedback:"no"}]});
 await prisma.misconceptionRecord.create({data:{studentId:uid,topic:"Fractions",misconceptionKey:"k",description:"d",status:"ACTIVE"}});});
 afterAll(async()=>{await prisma.attempt.deleteMany({where:{studentId:uid}});await prisma.misconceptionRecord.deleteMany({where:{studentId:uid}});await prisma.user.deleteMany({where:{id:uid}});await prisma.$disconnect()});
 it("aggregates accuracy and misconceptions",async()=>{const r=await getProgressReport(uid);expect(r.attempts).toEqual({total:2,correct:1,accuracy:50});expect(r.misconceptions.active).toHaveLength(1);expect(r.student?.name).toBe("Report")});});
