import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mockExamRouter from "./mockExam.js";
import { prisma } from "../db.js";
import { hashPassword, signAuthToken } from "../lib/auth.js";

const app = express(); app.use(express.json()); app.use("/api/mock-exams", mockExamRouter);
let studentToken = "", teacherToken = ""; const ids: string[] = [];
describe("Mock Exam route security", () => {
  beforeAll(async () => {
    const suffix = Date.now();
    const student = await prisma.user.create({ data: { email: `mock-route-${suffix}@test.local`, name: "Mock Student", passwordHash: await hashPassword("Password123!"), role: "STUDENT" } });
    const teacher = await prisma.user.create({ data: { email: `mock-teacher-${suffix}@test.local`, name: "Mock Teacher", passwordHash: await hashPassword("Password123!"), role: "TEACHER" } });
    ids.push(student.id, teacher.id); studentToken = signAuthToken({ userId: student.id, role: "STUDENT" }); teacherToken = signAuthToken({ userId: teacher.id, role: "TEACHER" });
  });
  afterAll(async () => { await prisma.user.deleteMany({ where: { id: { in: ids } } }); await prisma.$disconnect(); });
  it("requires authentication", async () => { expect((await request(app).get("/api/mock-exams")).status).toBe(401); });
  it("enforces student role", async () => { expect((await request(app).get("/api/mock-exams").set("Authorization", `Bearer ${teacherToken}`)).status).toBe(403); });
  it("rejects invalid creation configuration before Gemini", async () => { const res = await request(app).post("/api/mock-exams").set("Authorization", `Bearer ${studentToken}`).send({ questionCount: 7 }); expect(res.status).toBe(400); });
});
