import { afterAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { prisma } from "../db.js";
import authRouter from "./auth.js";
import teacherRouter from "./teacher.js";
import profileRouter, { isProfileComplete } from "./profile.js";

const app = express();
app.use(express.json());
app.use("/api/auth", authRouter);
app.use("/api/teacher", teacherRouter);
app.use("/api/profile", profileRouter);

describe("CP25 profiles: authz, privacy, completion", () => {
  const suffix = Date.now();
  const emails = {
    teacher: `prof_t_${suffix}@mindtrack.test`,
    teacher2: `prof_t2_${suffix}@mindtrack.test`,
    a: `prof_a_${suffix}@mindtrack.test`,
    b: `prof_b_${suffix}@mindtrack.test`,
    outsider: `prof_out_${suffix}@mindtrack.test`,
    otherBatch: `prof_c_${suffix}@mindtrack.test`,
  };
  const password = "Password123!";
  const tok: Record<string, string> = {};
  const id: Record<string, string> = {};
  let batchId = "";

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: Object.values(emails) } }, select: { id: true },
    });
    await prisma.batch.deleteMany({ where: { teacherId: { in: users.map((u) => u.id) } } });
    // Profile rows must cascade away with the user (erasure relies on this
    // plus the explicit deleteMany in services/erasure.ts).
    await prisma.user.deleteMany({ where: { email: { in: Object.values(emails) } } });
    expect(await prisma.profile.count({
      where: { userId: { in: users.map((u) => u.id) } },
    })).toBe(0);
    await prisma.$disconnect();
  });

  it("setup: teacher + batch, two batchmates, outsider, other-batch student", async () => {
    const reg = async (key: string, name: string, extra: object = {}) => {
      const res = await request(app).post("/api/auth/register")
        .send({ email: emails[key as keyof typeof emails], name, password, ...extra });
      expect(res.status).toBe(201);
      tok[key] = res.body.token; id[key] = res.body.user.id;
    };
    await reg("teacher", "Prof Teacher", { role: "TEACHER" });
    const batch = await request(app).post("/api/teacher/batches")
      .set(auth(tok.teacher)).send({ name: "Profile Batch" });
    batchId = batch.body.batch.id;
    const code = batch.body.batch.code;
    await reg("a", "Student A", { batchCode: code });
    await reg("b", "Student B", { batchCode: code });
    await reg("outsider", "Outsider");
    await reg("teacher2", "Other Teacher", { role: "TEACHER" });
    const batch2 = await request(app).post("/api/teacher/batches")
      .set(auth(tok.teacher2)).send({ name: "Other Batch" });
    await reg("otherBatch", "Student C", { batchCode: batch2.body.batch.code });
  });

  it("requires auth on every profile endpoint", async () => {
    expect((await request(app).get("/api/profile/me")).status).toBe(401);
    expect((await request(app).patch("/api/profile/me").send({ bio: "x" })).status).toBe(401);
    expect((await request(app).get(`/api/profile/${id.a}`)).status).toBe(401);
  });

  it("own profile defaults incomplete and never exposes email", async () => {
    const res = await request(app).get("/api/profile/me").set(auth(tok.a));
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({
      userId: id.a, name: "Student A", role: "STUDENT",
      displayName: null, bio: null, school: null, classLevel: null,
      interests: [], avatarColor: null, visibility: "BATCH",
      isPrivate: false, isComplete: false, profileCompletedAt: null,
    });
    expect(JSON.stringify(res.body)).not.toContain(emails.a);
    expect(res.body.profile).not.toHaveProperty("email");
  });

  it("completion: partial stays incomplete, required trio completes, clearing reopens", async () => {
    let res = await request(app).patch("/api/profile/me").set(auth(tok.a))
      .send({ displayName: "  Ari  ", bio: "Loves fractions" });
    expect(res.status).toBe(200);
    expect(res.body.profile.displayName).toBe("Ari");
    expect(res.body.profile.isComplete).toBe(false);
    expect(res.body.profile.profileCompletedAt).toBeNull();

    res = await request(app).patch("/api/profile/me").set(auth(tok.a))
      .send({ school: "DPS Ruby Park", classLevel: "Class 8", avatarColor: "gold",
              interests: ["Maths", "maths", "Football"] });
    expect(res.body.profile.isComplete).toBe(true);
    expect(res.body.profile.profileCompletedAt).toBeTruthy();
    expect(res.body.profile.interests).toEqual(["Maths", "Football"]);
    const completedAt = res.body.profile.profileCompletedAt;

    // Editing an unrelated field keeps the original completion moment.
    res = await request(app).patch("/api/profile/me").set(auth(tok.a))
      .send({ bio: "Updated bio" });
    expect(res.body.profile.profileCompletedAt).toBe(completedAt);

    // Clearing a required field makes it incomplete again.
    res = await request(app).patch("/api/profile/me").set(auth(tok.a))
      .send({ school: null });
    expect(res.body.profile.isComplete).toBe(false);
    expect(res.body.profile.profileCompletedAt).toBeNull();

    // Restore for later tests.
    await request(app).patch("/api/profile/me").set(auth(tok.a))
      .send({ school: "DPS Ruby Park" });
    expect(isProfileComplete({ displayName: "x", school: "y", classLevel: "z" })).toBe(true);
    expect(isProfileComplete({ displayName: "x", school: null, classLevel: "z" })).toBe(false);
  });

  it("rejects invalid patches (bad colour/visibility, unknown field, empty, oversize)", async () => {
    for (const body of [
      { avatarColor: "neon" }, { visibility: "PUBLIC" }, { email: "x@y.z" },
      {}, { bio: "x".repeat(281) }, { interests: Array(11).fill("a") },
      { interests: [""] }, { displayName: "x".repeat(61) },
    ]) {
      const res = await request(app).patch("/api/profile/me").set(auth(tok.a)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    // No endpoint exists to edit someone else's profile.
    const res = await request(app).patch(`/api/profile/${id.b}`).set(auth(tok.a))
      .send({ bio: "hacked" });
    expect(res.status).toBe(404);
  });

  it("same-batch visibility: batchmate, teacher<->student both ways", async () => {
    await request(app).patch("/api/profile/me").set(auth(tok.teacher))
      .send({ displayName: "Ms Rao", school: "DPS Ruby Park", classLevel: "Maths" });

    const mate = await request(app).get(`/api/profile/${id.a}`).set(auth(tok.b));
    expect(mate.status).toBe(200);
    expect(mate.body.profile).toMatchObject({ displayName: "Ari", school: "DPS Ruby Park" });
    expect(JSON.stringify(mate.body)).not.toContain(emails.a);

    const teacherView = await request(app).get(`/api/profile/${id.a}`).set(auth(tok.teacher));
    expect(teacherView.status).toBe(200);
    expect(teacherView.body.profile.displayName).toBe("Ari");

    const studentSeesTeacher = await request(app).get(`/api/profile/${id.teacher}`).set(auth(tok.a));
    expect(studentSeesTeacher.status).toBe(200);
    expect(studentSeesTeacher.body.profile).toMatchObject({ displayName: "Ms Rao", role: "TEACHER" });
    expect(JSON.stringify(studentSeesTeacher.body)).not.toContain(emails.teacher);
  });

  it("non-batch viewers get an indistinguishable 404", async () => {
    const cases: Array<[string, string]> = [
      [tok.outsider, id.a],        // outsider -> student
      [tok.a, id.otherBatch],      // student -> other batch's student
      [tok.a, id.teacher2],        // student -> other batch's teacher
      [tok.teacher, id.otherBatch],// teacher -> student not in their batch
      [tok.teacher2, id.a],        // other teacher -> student
      [tok.teacher, id.teacher2],  // teacher -> teacher
      [tok.outsider, id.teacher],  // outsider -> teacher
      [tok.a, "nonexistent-id"],   // missing user looks the same
    ];
    for (const [token, target] of cases) {
      const res = await request(app).get(`/api/profile/${target}`).set(auth(token));
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Profile not found" });
    }
  });

  it("PRIVATE visibility: others get a name/role stub, owner sees everything", async () => {
    await request(app).patch("/api/profile/me").set(auth(tok.b)).send({
      displayName: "Bee", bio: "secret bio", school: "Hidden School",
      classLevel: "Class 9", interests: ["Chess"], avatarColor: "rose",
      visibility: "PRIVATE",
    });

    for (const token of [tok.a, tok.teacher]) {
      const res = await request(app).get(`/api/profile/${id.b}`).set(auth(token));
      expect(res.status).toBe(200);
      expect(res.body.profile).toMatchObject({
        name: "Student B", role: "STUDENT", isPrivate: true,
        displayName: null, bio: null, school: null, classLevel: null,
        interests: [], avatarColor: null, profileCompletedAt: null,
      });
      expect(JSON.stringify(res.body)).not.toContain("secret bio");
      expect(JSON.stringify(res.body)).not.toContain("Hidden School");
    }

    const own = await request(app).get("/api/profile/me").set(auth(tok.b));
    expect(own.body.profile).toMatchObject({
      displayName: "Bee", bio: "secret bio", visibility: "PRIVATE", isComplete: true,
    });

    // Batch lists withhold display name/avatar for private profiles too.
    const mates = await request(app).get(`/api/auth/my-batches/${batchId}/mates`).set(auth(tok.a));
    const mateB = mates.body.mates.find((m: { id: string }) => m.id === id.b);
    const mateA = mates.body.mates.find((m: { id: string }) => m.id === id.a);
    expect(mateB.displayName).toBeNull();
    expect(mateB.avatarColor).toBeNull();
    expect(mateA.displayName).toBe("Ari"); // self + BATCH visibility
    expect(mateA.avatarColor).toBe("gold");

    const students = await request(app).get(`/api/teacher/batches/${batchId}/students`)
      .set(auth(tok.teacher));
    const listedB = students.body.students.find((s: { id: string }) => s.id === id.b);
    expect(listedB.displayName).toBeNull();
    expect(listedB.avatarColor).toBeNull();

    // Back to BATCH: batchmates can see it again.
    await request(app).patch("/api/profile/me").set(auth(tok.b)).send({ visibility: "BATCH" });
    const again = await request(app).get(`/api/profile/${id.b}`).set(auth(tok.a));
    expect(again.body.profile).toMatchObject({ displayName: "Bee", bio: "secret bio", isPrivate: false });
  });
});
