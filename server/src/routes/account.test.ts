import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import type { Geniffy } from "geniffy";
import { prisma } from "../db.js";
import { _setGeniffyClientForTest } from "../services/memory.js";
import authRouter from "./auth.js";
import accountRouter from "./account.js";

const testApp = express();
testApp.use(express.json());
testApp.use("/api/auth", authRouter);
testApp.use("/api/account", accountRouter);

describe("DELETE /api/account", () => {
  const email = `delete_me_${Date.now()}@mindtrack.test`;
  const password = "Password123!";
  const forgetSpace = vi.fn().mockResolvedValue(undefined);
  let token = "";

  beforeAll(() => {
    _setGeniffyClientForTest({ forgetSpace } as unknown as Geniffy);
  });

  afterAll(async () => {
    _setGeniffyClientForTest(null);
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it("registers a disposable account", async () => {
    const res = await request(testApp).post("/api/auth/register").send({
      email,
      name: "Delete Me",
      password,
      preferredLang: "en",
    });
    expect([200, 201]).toContain(res.status);
    // OTP-disabled test env returns a token; if OTP is enabled, log in is
    // blocked, so only continue when a token was issued.
    token = res.body.token ?? "";
    expect(token).toBeTypeOf("string");
    expect(token.length).toBeGreaterThan(0);
  });

  it("rejects deletion without auth, without DELETE, and with wrong password", async () => {
    const noAuth = await request(testApp)
      .delete("/api/account")
      .send({ password, confirm: "DELETE" });
    expect(noAuth.status).toBe(401);

    const noConfirm = await request(testApp)
      .delete("/api/account")
      .set("Authorization", `Bearer ${token}`)
      .send({ password, confirm: "delete" });
    expect(noConfirm.status).toBe(400);

    const wrongPassword = await request(testApp)
      .delete("/api/account")
      .set("Authorization", `Bearer ${token}`)
      .send({ password: "WrongPassword123!", confirm: "DELETE" });
    expect(wrongPassword.status).toBe(401);

    expect(await prisma.user.findUnique({ where: { email } })).not.toBeNull();
  });

  it("deletes the account, erases Geniffy space, and login then returns 401", async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    expect(user).not.toBeNull();
    // Owned data that must cascade away with the account.
    const subject = await prisma.subject.create({
      data: { studentId: user!.id, name: "Mathematics" },
    });
    await prisma.mockExam.create({
      data: {
        studentId: user!.id,
        subjectId: subject.id,
        difficulty: "EASY",
        questionCount: 5,
        durationMinutes: 15,
        status: "SUBMITTED",
      },
    });

    const res = await request(testApp)
      .delete("/api/account")
      .set("Authorization", `Bearer ${token}`)
      .send({ password, confirm: "DELETE" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: true, geniffyErased: true });
    expect(forgetSpace).toHaveBeenCalledWith(`student_${user!.id}`);

    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    expect(await prisma.subject.count({ where: { studentId: user!.id } })).toBe(0);
    expect(await prisma.mockExam.count({ where: { studentId: user!.id } })).toBe(0);

    const login = await request(testApp).post("/api/auth/login").send({ email, password });
    expect(login.status).toBe(401);

    const me = await request(testApp)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(me.status).toBe(401);
  });
});
