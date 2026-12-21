import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { prisma } from "../db.js";
import { hashPassword } from "../lib/auth.js";
import authRouter from "./auth.js";
import accountRouter from "./account.js";
import memoryRouter from "./memory.js";
import { resetAuthRateLimiters } from "../services/rateLimit.js";

const testApp = express();
testApp.use(express.json());
testApp.use("/api/auth", authRouter);
testApp.use("/api/account", accountRouter);
testApp.use("/api/memory", memoryRouter);

const suffix = Date.now();
const demoEmail = `judge_demo_${suffix}@mindtrack.test`;
const previousEnv = process.env.JUDGE_DEMO_EMAIL;
let demoToken = "";

describe("Judge Demo one-click login", () => {
  beforeAll(async () => {
    process.env.JUDGE_DEMO_EMAIL = demoEmail;
    resetAuthRateLimiters();
    await prisma.user.create({
      data: {
        email: demoEmail,
        name: "Judge Demo Student",
        passwordHash: await hashPassword("Password123!"),
        role: "STUDENT",
      },
    });
  });

  afterAll(async () => {
    if (previousEnv === undefined) delete process.env.JUDGE_DEMO_EMAIL;
    else process.env.JUDGE_DEMO_EMAIL = previousEnv;
    await prisma.user.deleteMany({ where: { email: demoEmail } });
    await prisma.$disconnect();
  });

  it("signs in to the seeded student with the normal login response shape", async () => {
    const res = await request(testApp).post("/api/auth/judge-demo").send({});
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf("string");
    expect(res.body.user.email).toBe(demoEmail);
    expect(res.body.user.role).toBe("STUDENT");
    expect(res.body.user.passwordHash).toBeUndefined();
    demoToken = res.body.token;

    const me = await request(testApp)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${demoToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(demoEmail);
  });

  it("blocks password reset for the demo account", async () => {
    const forgot = await request(testApp)
      .post("/api/auth/forgot-password")
      .send({ email: demoEmail });
    expect(forgot.status).toBe(403);

    const reset = await request(testApp)
      .post("/api/auth/reset-password")
      .send({ email: demoEmail, code: "123456", newPassword: "NewPassword123!" });
    expect(reset.status).toBe(403);
  });

  it("blocks account deletion and Forget Me for the demo account", async () => {
    const del = await request(testApp)
      .delete("/api/account")
      .set("Authorization", `Bearer ${demoToken}`)
      .send({ password: "Password123!", confirm: "DELETE" });
    expect(del.status).toBe(403);

    const forget = await request(testApp)
      .delete("/api/memory/forget-me")
      .set("Authorization", `Bearer ${demoToken}`);
    expect(forget.status).toBe(403);

    const stillThere = await prisma.user.findUnique({ where: { email: demoEmail } });
    expect(stillThere).not.toBeNull();
  });

  it("returns 503 when the demo account is missing or disabled", async () => {
    process.env.JUDGE_DEMO_EMAIL = `missing_${suffix}@mindtrack.test`;
    const missing = await request(testApp).post("/api/auth/judge-demo").send({});
    expect(missing.status).toBe(503);

    process.env.JUDGE_DEMO_EMAIL = "";
    const disabled = await request(testApp).post("/api/auth/judge-demo").send({});
    expect(disabled.status).toBe(503);

    process.env.JUDGE_DEMO_EMAIL = demoEmail;
  });
});
