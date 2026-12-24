import { afterAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { prisma } from "../db.js";
import authRouter from "./auth.js";
import teacherRouter from "./teacher.js";

const testApp = express();
testApp.use(express.json());
testApp.use("/api/auth", authRouter);
testApp.use("/api/teacher", teacherRouter);

describe("Teacher network (CP1)", () => {
  const suffix = Date.now();
  const teacherEmail = `cp1_teacher_${suffix}@mindtrack.test`;
  const otherTeacherEmail = `cp1_teacher2_${suffix}@mindtrack.test`;
  const studentEmail = `cp1_student_${suffix}@mindtrack.test`;
  const student2Email = `cp1_student2_${suffix}@mindtrack.test`;
  const rejectedEmail = `cp1_rejected_${suffix}@mindtrack.test`;
  const password = "Password123!";

  let teacherToken = "";
  let otherTeacherToken = "";
  let studentToken = "";
  let student2Id = "";
  let batchId = "";
  let joinCode = "";

  afterAll(async () => {
    const emails = [teacherEmail, otherTeacherEmail, studentEmail, student2Email, rejectedEmail];
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.misconceptionRecord.deleteMany({ where: { studentId: { in: ids } } });
    await prisma.batch.deleteMany({ where: { teacherId: { in: ids } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  it("registers a TEACHER when role=TEACHER, rejects teacher+batchCode with no partial user", async () => {
    const bad = await request(testApp).post("/api/auth/register").send({
      email: rejectedEmail, name: "Bad Teacher", password, role: "TEACHER", batchCode: "MT-XXXXXX",
    });
    expect(bad.status).toBe(400);
    expect(await prisma.user.findUnique({ where: { email: rejectedEmail } })).toBeNull();

    const res = await request(testApp).post("/api/auth/register").send({
      email: teacherEmail, name: "CP1 Teacher", password, role: "TEACHER",
    });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("TEACHER");
    teacherToken = res.body.token;

    const other = await request(testApp).post("/api/auth/register").send({
      email: otherTeacherEmail, name: "Other Teacher", password, role: "TEACHER",
    });
    expect(other.status).toBe(201);
    otherTeacherToken = other.body.token;
  });

  it("teacher creates a batch with a readable join code and lists it", async () => {
    const res = await request(testApp)
      .post("/api/teacher/batches")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ name: "Class 10 Maths" });
    expect(res.status).toBe(201);
    expect(res.body.batch.code).toMatch(/^MT-[A-Z2-9]{6}$/);
    expect(res.body.batch.studentCount).toBe(0);
    batchId = res.body.batch.id;
    joinCode = res.body.batch.code;

    const dbBatch = await prisma.batch.findUnique({ where: { id: batchId } });
    expect(dbBatch?.geniffySpace).toBe(`batch_${batchId}`);

    const list = await request(testApp)
      .get("/api/teacher/batches")
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(list.status).toBe(200);
    expect(list.body.batches).toHaveLength(1);
    expect(list.body.batches[0].studentCount).toBe(0);
  });

  it("student registers with the join code and is enrolled; join-batch is idempotent", async () => {
    const res = await request(testApp).post("/api/auth/register").send({
      email: studentEmail, name: "CP1 Student", password, batchCode: joinCode,
    });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("STUDENT");
    studentToken = res.body.token;

    const again = await request(testApp)
      .post("/api/auth/join-batch")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({ batchCode: joinCode });
    expect(again.status).toBe(200);
    expect(again.body.alreadyJoined).toBe(true);
    expect(await prisma.enrollment.count({ where: { batchId } })).toBe(1);

    const mine = await request(testApp)
      .get("/api/auth/my-batches")
      .set("Authorization", `Bearer ${studentToken}`);
    expect(mine.status).toBe(200);
    expect(mine.body.batches[0].code).toBe(joinCode);

    const badCode = await request(testApp)
      .post("/api/auth/join-batch")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({ batchCode: "MT-NOPE99" });
    expect(badCode.status).toBe(404);
  });

  it("teacher adds an existing student by email, handles 404/409, lists and removes", async () => {
    const reg2 = await request(testApp).post("/api/auth/register").send({
      email: student2Email, name: "CP1 Student Two", password,
    });
    expect(reg2.status).toBe(201);
    student2Id = reg2.body.user.id;

    const add = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students`)
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ email: student2Email });
    expect(add.status).toBe(201);
    expect(add.body.student.email).toBe(student2Email);

    const dup = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students`)
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ email: student2Email });
    expect(dup.status).toBe(409);

    const missing = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students`)
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ email: `nobody_${suffix}@mindtrack.test` });
    expect(missing.status).toBe(404);

    const list = await request(testApp)
      .get(`/api/teacher/batches/${batchId}/students`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(list.status).toBe(200);
    expect(list.body.students).toHaveLength(2);

    const remove = await request(testApp)
      .delete(`/api/teacher/batches/${batchId}/students/${student2Id}`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(remove.status).toBe(200);
    expect(await prisma.enrollment.count({ where: { batchId } })).toBe(1);
  });

  it("ownership: another teacher gets 403, students cannot use teacher routes", async () => {
    for (const path of [
      `/api/teacher/batches/${batchId}/students`,
      `/api/teacher/batches/${batchId}/misconceptions`,
    ]) {
      const res = await request(testApp)
        .get(path)
        .set("Authorization", `Bearer ${otherTeacherToken}`);
      expect(res.status).toBe(403);
    }
    const asStudent = await request(testApp)
      .get("/api/teacher/batches")
      .set("Authorization", `Bearer ${studentToken}`);
    expect(asStudent.status).toBe(403);

    const teacherJoin = await request(testApp)
      .post("/api/auth/join-batch")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ batchCode: joinCode });
    expect(teacherJoin.status).toBe(403);
  });

  it("common misconceptions endpoint still works for the owning teacher", async () => {
    const student = await prisma.user.findUnique({ where: { email: studentEmail } });
    await prisma.misconceptionRecord.create({
      data: {
        studentId: student!.id,
        batchId,
        topic: "Fractions",
        misconceptionKey: "add-denominators",
        description: "Adds denominators when adding fractions",
        status: "ACTIVE",
      },
    });
    const res = await request(testApp)
      .get(`/api/teacher/batches/${batchId}/misconceptions`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(res.status).toBe(200);
    expect(res.body.misconceptions).toHaveLength(1);
    expect(res.body.misconceptions[0].activeCount).toBe(1);
    expect(res.body.misconceptions[0].totalStudents).toBe(1);
  });
});
