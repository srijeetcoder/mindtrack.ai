import { afterAll, describe, expect, it, vi } from "vitest";
import type { Geniffy } from "geniffy";
import { _setGeniffyClientForTest } from "../services/memory.js";
import express from "express";
import request from "supertest";
import { prisma } from "../db.js";
import authRouter from "./auth.js";
import teacherRouter from "./teacher.js";
import subjectRouter from "./subject.js";

const testApp = express();
testApp.use(express.json());
testApp.use("/api/auth", authRouter);
testApp.use("/api/teacher", teacherRouter);
testApp.use("/api/subjects", subjectRouter);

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

  it("syllabus materials: create syncs to batch Geniffy space, list, ownership, delete", async () => {
    const addMock = vi.fn().mockResolvedValue({ id: "src_syllabus_1" });
    const waitMock = vi.fn().mockResolvedValue({ id: "src_syllabus_1", status: "learned" });
    const deleteMock = vi.fn().mockResolvedValue(undefined);
    const spaceSpy = vi.fn().mockReturnValue({
      memories: { add: addMock },
      sources: { wait: waitMock, delete: deleteMock },
    });
    _setGeniffyClientForTest({ space: spaceSpy } as unknown as Geniffy);
    try {
      const create = await request(testApp)
        .post(`/api/teacher/batches/${batchId}/materials`)
        .set("Authorization", `Bearer ${teacherToken}`)
        .send({ title: "Class 10 Maths syllabus", content: "Fractions, percentages, algebra basics." });
      expect(create.status).toBe(201);
      expect(create.body.geniffyStatus).toBe("synced");
      expect(create.body.material.geniffySourceId).toBe("src_syllabus_1");
      expect(spaceSpy).toHaveBeenCalledWith(`batch_${batchId}`);
      expect(addMock.mock.calls[0][0].text).toContain("Fractions, percentages");
      const materialId = create.body.material.id;

      const list = await request(testApp)
        .get(`/api/teacher/batches/${batchId}/materials`)
        .set("Authorization", `Bearer ${teacherToken}`);
      expect(list.status).toBe(200);
      expect(list.body.materials).toHaveLength(1);
      expect(list.body.materials[0].filename).toBe("Class 10 Maths syllabus");

      const otherList = await request(testApp)
        .get(`/api/teacher/batches/${batchId}/materials`)
        .set("Authorization", `Bearer ${otherTeacherToken}`);
      expect(otherList.status).toBe(403);
      const otherCreate = await request(testApp)
        .post(`/api/teacher/batches/${batchId}/materials`)
        .set("Authorization", `Bearer ${otherTeacherToken}`)
        .send({ title: "Nope", content: "Nope" });
      expect(otherCreate.status).toBe(403);

      const del = await request(testApp)
        .delete(`/api/teacher/batches/${batchId}/materials/${materialId}`)
        .set("Authorization", `Bearer ${teacherToken}`);
      expect(del.status).toBe(200);
      expect(deleteMock).toHaveBeenCalledWith("src_syllabus_1");
      expect(await prisma.batchMaterial.count({ where: { batchId } })).toBe(0);
    } finally {
      _setGeniffyClientForTest(null);
    }
  });

  it("syllabus material record is kept when Geniffy is unavailable", async () => {
    _setGeniffyClientForTest({
      space: vi.fn().mockReturnValue({
        memories: { add: vi.fn().mockRejectedValue(new Error("geniffy down")) },
        sources: { wait: vi.fn(), delete: vi.fn() },
      }),
    } as unknown as Geniffy);
    try {
      const create = await request(testApp)
        .post(`/api/teacher/batches/${batchId}/materials`)
        .set("Authorization", `Bearer ${teacherToken}`)
        .send({ title: "Offline syllabus", content: "Geometry basics." });
      expect(create.status).toBe(201);
      expect(create.body.geniffyStatus).toBe("unavailable");
      expect(create.body.material.geniffySourceId).toBeNull();
      const list = await request(testApp)
        .get(`/api/teacher/batches/${batchId}/materials`)
        .set("Authorization", `Bearer ${teacherToken}`);
      expect(list.body.materials).toHaveLength(1);
      const del = await request(testApp)
        .delete(`/api/teacher/batches/${batchId}/materials/${create.body.material.id}`)
        .set("Authorization", `Bearer ${teacherToken}`);
      expect(del.status).toBe(200);
    } finally {
      _setGeniffyClientForTest(null);
    }
  });

  it("ecosystem: mates, notes, announcements, direct messages, authz", async () => {
    const student = await prisma.user.findUnique({ where: { email: studentEmail } });
    // mates: enrolled sees names, no emails
    const mates = await request(testApp).get(`/api/auth/my-batches/${batchId}/mates`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(mates.status).toBe(200);
    expect(mates.body.mates.length).toBeGreaterThanOrEqual(1);
    expect(mates.body.mates[0].email).toBeUndefined();
    // outsider teacher token cannot use student mates
    const outsider = await request(testApp).get(`/api/auth/my-batches/${batchId}/mates`)
      .set("Authorization", `Bearer ${otherTeacherToken}`);
    expect(outsider.status).toBe(403);
    // note material (no Geniffy)
    const note = await request(testApp).post(`/api/teacher/batches/${batchId}/materials`)
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ title: "Fractions note", content: "Common denominator first.", kind: "NOTE" });
    expect(note.status).toBe(201);
    expect(note.body.material.kind).toBe("NOTE");
    expect(note.body.geniffyStatus).toBe("not_applicable");
    const studentMats = await request(testApp).get(`/api/auth/my-batches/${batchId}/materials`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(studentMats.body.materials.some((m: { kind: string }) => m.kind === "NOTE")).toBe(true);
    // announcement + direct message
    const ann = await request(testApp).post(`/api/teacher/batches/${batchId}/announcements`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ body: "Test on Friday" });
    expect(ann.status).toBe(201);
    expect(ann.body.message.recipient).toBeNull();
    const direct = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students/${student!.id}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ body: "Revise fractions" });
    expect(direct.status).toBe(201);
    const badDirect = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students/${student!.id}/messages`)
      .set("Authorization", `Bearer ${otherTeacherToken}`).send({ body: "Nope" });
    expect(badDirect.status).toBe(403);
    // student inbox sees both, replies to teacher, marks read
    const inbox = await request(testApp).get(`/api/auth/my-batches/${batchId}/messages`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(inbox.body.messages).toHaveLength(2);
    const reply = await request(testApp).post(`/api/auth/my-batches/${batchId}/messages`)
      .set("Authorization", `Bearer ${studentToken}`).send({ body: "Okay sir" });
    expect(reply.status).toBe(201);
    expect(reply.body.message.recipient.role).toBe("TEACHER");
    const read = await request(testApp)
      .patch(`/api/auth/my-batches/${batchId}/messages/${direct.body.message.id}/read`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(read.body.updated).toBe(1);
    const convo = await request(testApp)
      .get(`/api/teacher/batches/${batchId}/students/${student!.id}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(convo.body.messages).toHaveLength(2);
    const teacherRead = await request(testApp)
      .patch(`/api/teacher/batches/${batchId}/messages/${reply.body.message.id}/read`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(teacherRead.body.updated).toBe(1);
  });

  it("CP19: teacher replies after student message; student token cannot hijack teacher send", async () => {
    const student = await prisma.user.findUnique({ where: { email: studentEmail } });
    // Student -> teacher (works live in the bug report).
    const hi = await request(testApp).post(`/api/auth/my-batches/${batchId}/messages`)
      .set("Authorization", `Bearer ${studentToken}`).send({ body: "hi" });
    expect(hi.status).toBe(201);
    // Teacher polling GET + auto mark-read.
    const poll = await request(testApp).get(`/api/teacher/batches/${batchId}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(poll.status).toBe(200);
    expect(poll.body.messages.some((m: { id: string }) => m.id === hi.body.message.id)).toBe(true);
    const read = await request(testApp)
      .patch(`/api/teacher/batches/${batchId}/messages/${hi.body.message.id}/read`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(read.status).toBe(200);
    expect(read.body.updated).toBe(1);
    // Exact screenshot action: teacher sends "sir" to the selected student.
    const sir = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students/${student!.id}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ body: "sir" });
    expect(sir.status).toBe(201);
    expect(sir.body.message.sender.role).toBe("TEACHER");
    expect(sir.body.message.recipient.id).toBe(student!.id);
    // Announcement path also fine for the owning teacher.
    const ann = await request(testApp).post(`/api/teacher/batches/${batchId}/announcements`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ body: "Class tomorrow" });
    expect(ann.status).toBe(201);
    // Root cause repro: if the student token replaces the teacher tab's
    // token (shared localStorage), the same send is requireRole's 403.
    const hijacked = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students/${student!.id}/messages`)
      .set("Authorization", `Bearer ${studentToken}`).send({ body: "sir" });
    expect(hijacked.status).toBe(403);
    expect(hijacked.body.error).toBe("Insufficient permissions");
    // Teacher token itself was never broken.
    const again = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students/${student!.id}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ body: "again" });
    expect(again.status).toBe(201);
  });

  it("CP21: exact screenshot sequence both ways + duplicate-batch unread visibility", async () => {
    const student = await prisma.user.findUnique({ where: { email: studentEmail } });
    // student -> teacher, teacher poll sees it
    const s1 = await request(testApp).post(`/api/auth/my-batches/${batchId}/messages`)
      .set("Authorization", `Bearer ${studentToken}`).send({ body: "Hi sir" });
    expect(s1.status).toBe(201);
    const teacherPoll = await request(testApp).get(`/api/teacher/batches/${batchId}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`);
    expect(teacherPoll.body.messages.some((m: { id: string }) => m.id === s1.body.message.id)).toBe(true);
    // teacher -> student, student poll sees it; announcement too
    const t1 = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/students/${student!.id}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ body: "hi sir" });
    expect(t1.status).toBe(201);
    const ann = await request(testApp).post(`/api/teacher/batches/${batchId}/announcements`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ body: "CP21 announcement" });
    expect(ann.status).toBe(201);
    const studentPoll = await request(testApp).get(`/api/auth/my-batches/${batchId}/messages`)
      .set("Authorization", `Bearer ${studentToken}`);
    const bodies = studentPoll.body.messages.map((m: { body: string }) => m.body);
    expect(bodies).toContain("Hi sir");
    expect(bodies).toContain("hi sir");
    expect(bodies).toContain("CP21 announcement");
    // Duplicate same-name batch: message there must surface as unread +
    // latest activity in BOTH batch lists, never silently hidden.
    const dup = await request(testApp).post("/api/teacher/batches")
      .set("Authorization", `Bearer ${teacherToken}`).send({ name: "Class 9 maths" });
    expect(dup.status).toBe(201);
    const dupId = dup.body.batch.id as string;
    const add = await request(testApp).post(`/api/teacher/batches/${dupId}/students`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ email: studentEmail });
    expect(add.status).toBe(201);
    const dupMsg = await request(testApp).post(`/api/auth/my-batches/${dupId}/messages`)
      .set("Authorization", `Bearer ${studentToken}`).send({ body: "in duplicate batch" });
    expect(dupMsg.status).toBe(201);
    const teacherList = await request(testApp).get("/api/teacher/batches")
      .set("Authorization", `Bearer ${teacherToken}`);
    const dupRow = teacherList.body.batches.find((b: { id: string }) => b.id === dupId);
    expect(dupRow.unreadCount).toBeGreaterThanOrEqual(1);
    expect(dupRow.lastMessageAt).toBeTruthy();
    expect(dupRow.code).toBeTruthy();
    const studentList = await request(testApp).get("/api/auth/my-batches")
      .set("Authorization", `Bearer ${studentToken}`);
    const studentDup = studentList.body.batches.find((b: { id: string }) => b.id === dupId);
    expect(studentDup).toBeTruthy();
    expect(studentDup.lastMessageAt).toBeTruthy();
    expect(studentDup.code).toBe(dupRow.code);
  });


  it("CP22: duplicate create blocked; merge reunites split duplicate batches", async () => {
    const student = await prisma.user.findUnique({ where: { email: studentEmail } });
    const teacher = await prisma.user.findUnique({ where: { email: teacherEmail } });
    const batchesBefore = await prisma.batch.count({ where: { teacherId: teacher!.id } });

    // Normalized duplicate (case + repeated spaces) returns existing, no row.
    const dupCreate = await request(testApp).post("/api/teacher/batches")
      .set("Authorization", `Bearer ${teacherToken}`).send({ name: "  class   9 MATHS " });
    expect(dupCreate.status).toBe(409);
    expect(dupCreate.body.code).toBe("DUPLICATE_BATCH");
    expect(dupCreate.body.batch.name).toBe("Class 9 maths");
    expect(dupCreate.body.batch.code).toMatch(/^MT-/);
    expect(await prisma.batch.count({ where: { teacherId: teacher!.id } })).toBe(batchesBefore);

    // Another teacher may use the same class name.
    const otherSameName = await request(testApp).post("/api/teacher/batches")
      .set("Authorization", `Bearer ${otherTeacherToken}`).send({ name: "Class 9 maths" });
    expect(otherSameName.status).toBe(201);

    // Legacy duplicate created before CP22 prevention (direct DB row).
    const primary = await prisma.batch.findFirstOrThrow({
      where: { teacherId: teacher!.id, name: "Class 9 maths" },
    });
    const legacyId = `cp22-legacy-${suffix}`;
    const legacy = await prisma.batch.create({
      data: {
        id: legacyId,
        name: "Class 9  Maths",
        code: `MT-CP22${String(suffix).slice(-2)}`,
        geniffySpace: `batch_${legacyId}`,
        teacherId: teacher!.id,
      },
    });
    await prisma.enrollment.create({ data: { studentId: student!.id, batchId: legacy.id } });

    // Split thread exactly like screenshot: each side wrote in a different batch.
    const studentInLegacy = await request(testApp)
      .post(`/api/auth/my-batches/${legacy.id}/messages`)
      .set("Authorization", `Bearer ${studentToken}`).send({ body: "fgfg from duplicate" });
    expect(studentInLegacy.status).toBe(201);
    const teacherInPrimary = await request(testApp)
      .post(`/api/teacher/batches/${primary.id}/students/${student!.id}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ body: "dfdfd from primary" });
    expect(teacherInPrimary.status).toBe(201);

    const material = await prisma.batchMaterial.create({
      data: { batchId: legacy.id, filename: "Legacy note", content: "Moved note", kind: "NOTE", uploadedById: teacher!.id },
    });
    const subject = await prisma.subject.create({
      data: { studentId: student!.id, name: "CP22 Maths", batchId: legacy.id },
    });
    await prisma.misconceptionRecord.create({
      data: {
        studentId: student!.id, batchId: legacy.id, topic: "Fractions",
        misconceptionKey: "cp22-merge-key", description: "Legacy misconception", status: "REINFORCING",
        correctTargetedStreak: 1,
      },
    });

    // Authz + validation: other teacher cannot merge, different names cannot.
    const forbidden = await request(testApp)
      .post(`/api/teacher/batches/${primary.id}/merge`)
      .set("Authorization", `Bearer ${otherTeacherToken}`).send({ duplicateId: legacy.id });
    expect(forbidden.status).toBe(403);
    const differentName = await request(testApp)
      .post(`/api/teacher/batches/${batchId}/merge`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ duplicateId: legacy.id });
    expect(differentName.status).toBe(400);
    expect(await prisma.batch.findUnique({ where: { id: legacy.id } })).not.toBeNull();

    const merge = await request(testApp)
      .post(`/api/teacher/batches/${primary.id}/merge`)
      .set("Authorization", `Bearer ${teacherToken}`).send({ duplicateId: legacy.id });
    expect(merge.status).toBe(200);
    expect(merge.body.batch.id).toBe(primary.id);
    expect(merge.body.batch.code).toBe(primary.code);
    expect(merge.body.mergedDuplicate.code).toBe(legacy.code);
    expect(merge.body.moved.messages).toBeGreaterThanOrEqual(1);
    expect(merge.body.moved.materials).toBe(1);
    expect(merge.body.moved.subjects).toBe(1);
    expect(await prisma.batch.findUnique({ where: { id: legacy.id } })).toBeNull();
    expect(await prisma.enrollment.count({
      where: { studentId: student!.id, batchId: primary.id },
    })).toBe(1);
    expect((await prisma.batchMaterial.findUnique({ where: { id: material.id } }))?.batchId).toBe(primary.id);
    expect((await prisma.subject.findUnique({ where: { id: subject.id } }))?.batchId).toBe(primary.id);
    expect((await prisma.misconceptionRecord.findFirst({
      where: { studentId: student!.id, misconceptionKey: "cp22-merge-key" },
    }))?.batchId).toBe(primary.id);

    // Both sides now see the reunited thread in the primary batch.
    const teacherThread = await request(testApp)
      .get(`/api/teacher/batches/${primary.id}/messages`)
      .set("Authorization", `Bearer ${teacherToken}`);
    const teacherBodies = teacherThread.body.messages.map((m: { body: string }) => m.body);
    expect(teacherBodies).toContain("fgfg from duplicate");
    expect(teacherBodies).toContain("dfdfd from primary");
    const studentThread = await request(testApp)
      .get(`/api/auth/my-batches/${primary.id}/messages`)
      .set("Authorization", `Bearer ${studentToken}`);
    const studentBodies = studentThread.body.messages.map((m: { body: string }) => m.body);
    expect(studentBodies).toContain("fgfg from duplicate");
    expect(studentBodies).toContain("dfdfd from primary");

    await prisma.subject.delete({ where: { id: subject.id } });
    await prisma.misconceptionRecord.deleteMany({
      where: { studentId: student!.id, misconceptionKey: "cp22-merge-key" },
    });
  });

  it("manual subject create with topics is atomic (Add Subject regression)", async () => {
    const res = await request(testApp).post("/api/subjects")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({
        name: "Maths", academicLevel: "Secondary School",
        learningGoal: "Learn about problem-solving",
        description: "Learn about problem-solving", preferredLang: "en",
        topics: [{ title: "Fractions", learningOrder: 0 }],
      });
    expect(res.status).toBe(201);
    expect(res.body.topics).toHaveLength(1);
    expect(res.body.topics[0].title).toBe("Fractions");
    await prisma.subject.delete({ where: { id: res.body.id } });
  });
});
