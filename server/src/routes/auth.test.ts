import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import authRouter from "./auth.js";

const testApp = express();
testApp.use(express.json());
testApp.use("/api/auth", authRouter);
testApp.get("/api/test/teacher-only", requireAuth, requireRole("TEACHER"), (_req, res) => {
  res.json({ ok: true });
});

describe("Auth & RBAC foundation", () => {
  const uniqueSuffix = Date.now();
  const studentEmail = `student_${uniqueSuffix}@mindtrack.test`;
  const teacherEmail = `teacher_${uniqueSuffix}@mindtrack.test`;
  const deletingEmail = `deleting_${uniqueSuffix}@mindtrack.test`;

  beforeAll(async () => {
    process.env.DATABASE_URL ??= "file:./dev.db";
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        email: { in: [studentEmail, teacherEmail, deletingEmail] },
      },
    });
    await prisma.$disconnect();
  });

  it("always assigns STUDENT on public registration even if role=TEACHER is sent", async () => {
    const res = await request(testApp).post("/api/auth/register").send({
      email: studentEmail,
      name: "Test Student",
      password: "Password123!",
      role: "TEACHER",
      preferredLang: "en",
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTypeOf("string");
    expect(res.body.user.email).toBe(studentEmail);
    expect(res.body.user.role).toBe("STUDENT");
    expect(res.body.user.passwordHash).toBeUndefined();

    const decoded = jwt.decode(res.body.token) as Record<string, unknown>;
    expect(decoded.userId).toBe(res.body.user.id);
    expect(decoded.role).toBe("STUDENT");
    expect(decoded.geniffySpace).toBeUndefined();

    const dbUser = await prisma.user.findUnique({ where: { id: res.body.user.id } });
    expect(dbUser?.role).toBe("STUDENT");
    expect(dbUser?.passwordHash).not.toBe("Password123!");
    expect(dbUser?.passwordHash.startsWith("$2")).toBe(true);
  });

  it("logs in a registered student and enforces /api/auth/me + RBAC", async () => {
    const loginRes = await request(testApp).post("/api/auth/login").send({
      email: studentEmail,
      password: "Password123!",
    });
    expect(loginRes.status).toBe(200);
    const studentToken = loginRes.body.token as string;

    const unauthMe = await request(testApp).get("/api/auth/me");
    expect(unauthMe.status).toBe(401);

    const meRes = await request(testApp)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${studentToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(studentEmail);

    const forbiddenTeacher = await request(testApp)
      .get("/api/test/teacher-only")
      .set("Authorization", `Bearer ${studentToken}`);
    expect(forbiddenTeacher.status).toBe(403);
  });

  it("allows TEACHER role on teacher-only routes when created via trusted DB/seed", async () => {
    const { hashPassword } = await import("../lib/auth.js");
    const passwordHash = await hashPassword("Password123!");
    await prisma.user.create({
      data: {
        email: teacherEmail,
        name: "Test Teacher",
        passwordHash,
        role: "TEACHER",
      },
    });

    const loginTeacher = await request(testApp).post("/api/auth/login").send({
      email: teacherEmail,
      password: "Password123!",
    });
    expect(loginTeacher.status).toBe(200);

    const okRes = await request(testApp)
      .get("/api/test/teacher-only")
      .set("Authorization", `Bearer ${loginTeacher.body.token}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.ok).toBe(true);
  });

  it("blocks login and /api/auth/me when user.isDeleting is true", async () => {
    const regRes = await request(testApp).post("/api/auth/register").send({
      email: deletingEmail,
      name: "Deleting Student",
      password: "Password123!",
    });
    expect(regRes.status).toBe(201);
    const token = regRes.body.token as string;

    await prisma.user.update({
      where: { id: regRes.body.user.id },
      data: { isDeleting: true },
    });

    const meRes = await request(testApp)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(meRes.status).toBe(403);

    const loginRes = await request(testApp).post("/api/auth/login").send({
      email: deletingEmail,
      password: "Password123!",
    });
    expect(loginRes.status).toBe(403);
  });
});
