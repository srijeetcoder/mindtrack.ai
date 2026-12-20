import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { prisma } from "../db.js";
import authRouter from "../routes/auth.js";
import {
  OTP_MAX_ATTEMPTS,
  evaluateOtpAttempt,
  generateOtpCode,
  hashOtpCode,
  otpHashMatches,
} from "./authSecurity.js";
import {
  buildOtpEmail,
  isEmailProviderConfigured,
  isOtpEnabled,
  resetEmailWarningsForTests,
  sendOtpEmail,
} from "./email.js";
import { createRateLimiter, resetAuthRateLimiters } from "./rateLimit.js";

describe("OTP primitives", () => {
  it("generates zero-padded 6-digit codes", () => {
    for (let i = 0; i < 200; i += 1) {
      expect(generateOtpCode()).toMatch(/^\d{6}$/);
    }
  });

  it("hashes are bound to email and purpose and verify in constant time", () => {
    const hash = hashOtpCode("User@Example.com", "VERIFY", "123456");
    expect(hash).not.toContain("123456");
    expect(otpHashMatches("user@example.com", "VERIFY", "123456", hash)).toBe(true);
    expect(otpHashMatches("user@example.com", "VERIFY", "123457", hash)).toBe(false);
    expect(otpHashMatches("user@example.com", "RESET", "123456", hash)).toBe(false);
    expect(otpHashMatches("other@example.com", "VERIFY", "123456", hash)).toBe(false);
    expect(otpHashMatches("user@example.com", "VERIFY", "123456", "abcd")).toBe(false);
  });

  it("evaluates expiry, attempt cap, consumption, and wrong codes", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const base = {
      codeHash: hashOtpCode("a@b.test", "VERIFY", "654321"),
      expiresAt: new Date(now.getTime() + 60_000),
      attempts: 0,
      consumedAt: null,
    };
    expect(evaluateOtpAttempt(base, "a@b.test", "VERIFY", "654321", now)).toEqual({
      outcome: "ok",
    });
    expect(evaluateOtpAttempt(base, "a@b.test", "VERIFY", "000000", now)).toEqual({
      outcome: "invalid",
      attemptsRemaining: OTP_MAX_ATTEMPTS - 1,
    });
    expect(
      evaluateOtpAttempt(
        { ...base, expiresAt: new Date(now.getTime() - 1) },
        "a@b.test",
        "VERIFY",
        "654321",
        now
      )
    ).toEqual({ outcome: "expired" });
    expect(
      evaluateOtpAttempt(
        { ...base, attempts: OTP_MAX_ATTEMPTS },
        "a@b.test",
        "VERIFY",
        "654321",
        now
      )
    ).toEqual({ outcome: "locked" });
    expect(
      evaluateOtpAttempt({ ...base, consumedAt: now }, "a@b.test", "VERIFY", "654321", now)
    ).toEqual({ outcome: "consumed" });
  });
});

describe("rate limiter", () => {
  it("allows up to the limit, then blocks with Retry-After until window slides", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
    const t0 = 1_000_000;
    expect(limiter.hit("k", t0).allowed).toBe(true);
    expect(limiter.hit("k", t0 + 1_000).remaining).toBe(1);
    expect(limiter.hit("k", t0 + 2_000).allowed).toBe(true);
    const blocked = limiter.hit("k", t0 + 3_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(57);
    // peek does not record; reset clears (successful login semantics)
    expect(limiter.peek("k", t0 + 3_000).allowed).toBe(false);
    limiter.reset("k");
    expect(limiter.peek("k", t0 + 3_000).allowed).toBe(true);
    // window expiry + cleanup
    limiter.hit("old", t0);
    expect(limiter.cleanup(t0 + 61_000)).toBe(1);
    expect(limiter.size()).toBe(0);
  });
});

describe("email service", () => {
  it("builds verify/reset templates with code in html and text, escaping names", () => {
    const verify = buildOtpEmail({
      purpose: "VERIFY",
      code: "123456",
      name: "<script>alert(1)</script>",
    });
    expect(verify.subject).toContain("Verify your email");
    expect(verify.html).toContain("123456");
    expect(verify.html).not.toContain("<script>");
    expect(verify.text).toContain("Your code: 123456");

    const reset = buildOtpEmail({ purpose: "RESET", code: "987654" });
    expect(reset.subject).toContain("Reset your password");
    expect(reset.text).toContain("987654");
  });

  it("OTP enablement matrix: provider required, explicit false wins, judge-safe", () => {
    expect(isEmailProviderConfigured({ RESEND_API_KEY: "x" })).toBe(true);
    expect(isEmailProviderConfigured({ SMTP_HOST: "smtp.example.com" })).toBe(true);
    expect(isEmailProviderConfigured({})).toBe(false);

    expect(isOtpEnabled({ RESEND_API_KEY: "x" })).toBe(true);
    expect(isOtpEnabled({ SMTP_HOST: "smtp.example.com" })).toBe(true);
    expect(isOtpEnabled({ RESEND_API_KEY: "x", EMAIL_OTP_ENABLED: "false" })).toBe(false);
    expect(isOtpEnabled({})).toBe(false);

    resetEmailWarningsForTests();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(isOtpEnabled({ EMAIL_OTP_ENABLED: "true" })).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("no provider: dev/test returns code via service only, production never does", async () => {
    const dev = await sendOtpEmail(
      { to: "a@b.test", purpose: "VERIFY", code: "111222" },
      { env: { NODE_ENV: "test" } }
    );
    expect(dev).toEqual({ delivered: false, provider: "none", devCode: "111222" });

    const prod = await sendOtpEmail(
      { to: "a@b.test", purpose: "VERIFY", code: "111222" },
      { env: { NODE_ENV: "production" } }
    );
    expect(prod.delivered).toBe(false);
    expect(prod.devCode).toBeUndefined();
  });

  it("sends via Resend HTTP API and never leaks the code in errors", async () => {
    const fetchFn = vi.fn(async () => new Response("{}", { status: 200 }));
    const result = await sendOtpEmail(
      { to: "a@b.test", purpose: "RESET", code: "333444", name: "A" },
      { env: { RESEND_API_KEY: "test-key" }, fetchFn: fetchFn as typeof fetch }
    );
    expect(result).toEqual({ delivered: true, provider: "resend" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    expect(JSON.parse(init.body as string).text).toContain("333444");

    const failing = vi.fn(async () => new Response("nope", { status: 500 }));
    await expect(
      sendOtpEmail(
        { to: "a@b.test", purpose: "RESET", code: "333444" },
        { env: { RESEND_API_KEY: "test-key" }, fetchFn: failing as typeof fetch }
      )
    ).rejects.toThrowError(/HTTP 500/);
    await expect(
      sendOtpEmail(
        { to: "a@b.test", purpose: "RESET", code: "333444" },
        { env: { RESEND_API_KEY: "test-key" }, fetchFn: failing as typeof fetch }
      )
    ).rejects.not.toThrowError(/333444/);
  });
});

// ---------------------------------------------------------------------------
// Route tests with a stubbed Resend endpoint capturing delivered codes.
// ---------------------------------------------------------------------------

const testApp = express();
testApp.use(express.json());
testApp.use("/api/auth", authRouter);

describe("auth OTP routes", () => {
  const suffix = Date.now();
  const otpEmail = `otp_${suffix}@mindtrack.test`;
  const disabledEmail = `disabled_${suffix}@mindtrack.test`;
  const lockoutEmail = `lockout_${suffix}@mindtrack.test`;
  const allEmails = [otpEmail, disabledEmail, lockoutEmail];
  const sentCodes = new Map<string, string>();
  const originalEnv = { ...process.env };

  beforeAll(() => {
    process.env.RESEND_API_KEY = "test-resend-key";
    delete process.env.EMAIL_OTP_ENABLED;
    delete process.env.SMTP_HOST;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string) as {
          to: string[];
          text: string;
        };
        const match = body.text.match(/Your code: (\d{6})/);
        if (match) sentCodes.set(body.to[0], match[1]);
        return new Response("{}", { status: 200 });
      })
    );
  });

  beforeEach(() => {
    resetAuthRateLimiters();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    process.env = originalEnv;
    const users = await prisma.user.findMany({
      where: { email: { in: allEmails } },
      select: { id: true },
    });
    await prisma.authOtp.deleteMany({ where: { email: { in: allEmails } } });
    await prisma.authState.deleteMany({
      where: { userId: { in: users.map((u) => u.id) } },
    });
    await prisma.user.deleteMany({ where: { email: { in: allEmails } } });
    await prisma.$disconnect();
  });

  it("register -> requiresVerification, login blocked 403, verify -> token", async () => {
    const reg = await request(testApp).post("/api/auth/register").send({
      email: otpEmail,
      name: "OTP Student",
      password: "Password123!",
    });
    expect(reg.status).toBe(201);
    expect(reg.body).toEqual({ requiresVerification: true, email: otpEmail });
    const code = sentCodes.get(otpEmail);
    expect(code).toMatch(/^\d{6}$/);

    const blockedLogin = await request(testApp).post("/api/auth/login").send({
      email: otpEmail,
      password: "Password123!",
    });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.code).toBe("EMAIL_NOT_VERIFIED");
    expect(blockedLogin.body.email).toBe(otpEmail);

    const wrong = await request(testApp).post("/api/auth/verify-email").send({
      email: otpEmail,
      code: code === "000000" ? "000001" : "000000",
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe("INVALID_OTP");

    const verified = await request(testApp).post("/api/auth/verify-email").send({
      email: otpEmail,
      code,
    });
    expect(verified.status).toBe(200);
    expect(verified.body.token).toBeTypeOf("string");
    expect(verified.body.user.email).toBe(otpEmail);

    // Code is single-use.
    const replay = await request(testApp).post("/api/auth/verify-email").send({
      email: otpEmail,
      code,
    });
    expect(replay.status).toBe(400);

    const login = await request(testApp).post("/api/auth/login").send({
      email: otpEmail,
      password: "Password123!",
    });
    expect(login.status).toBe(200);
  });

  it("forgot/reset flow revokes old tokens via tokenVersion", async () => {
    const login = await request(testApp).post("/api/auth/login").send({
      email: otpEmail,
      password: "Password123!",
    });
    const oldToken = login.body.token as string;
    const meBefore = await request(testApp)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${oldToken}`);
    expect(meBefore.status).toBe(200);

    // Generic responses never reveal account existence.
    const unknown = await request(testApp)
      .post("/api/auth/forgot-password")
      .send({ email: `nobody_${suffix}@mindtrack.test` });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({ ok: true });
    const unknownResend = await request(testApp)
      .post("/api/auth/resend-otp")
      .send({ email: `nobody_${suffix}@mindtrack.test`, purpose: "VERIFY" });
    expect(unknownResend.body).toEqual({ ok: true });

    const forgot = await request(testApp)
      .post("/api/auth/forgot-password")
      .send({ email: otpEmail });
    expect(forgot.body).toEqual({ ok: true });
    const resetCode = sentCodes.get(otpEmail);
    expect(resetCode).toMatch(/^\d{6}$/);

    const reset = await request(testApp).post("/api/auth/reset-password").send({
      email: otpEmail,
      code: resetCode,
      newPassword: "NewPassword456!",
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ ok: true });

    const meAfter = await request(testApp)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${oldToken}`);
    expect(meAfter.status).toBe(401);
    expect(meAfter.body.code).toBe("TOKEN_REVOKED");

    const oldLogin = await request(testApp).post("/api/auth/login").send({
      email: otpEmail,
      password: "Password123!",
    });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(testApp).post("/api/auth/login").send({
      email: otpEmail,
      password: "NewPassword456!",
    });
    expect(newLogin.status).toBe(200);
  });

  it("OTP disabled: register returns token immediately (judge-safe)", async () => {
    process.env.EMAIL_OTP_ENABLED = "false";
    try {
      const reg = await request(testApp).post("/api/auth/register").send({
        email: disabledEmail,
        name: "No OTP Student",
        password: "Password123!",
      });
      expect(reg.status).toBe(201);
      expect(reg.body.token).toBeTypeOf("string");
      expect(reg.body.user.email).toBe(disabledEmail);
    } finally {
      delete process.env.EMAIL_OTP_ENABLED;
    }
    // Even with OTP back on, this account was recorded verified.
    const login = await request(testApp).post("/api/auth/login").send({
      email: disabledEmail,
      password: "Password123!",
    });
    expect(login.status).toBe(200);
  });

  it("login lockout: 5 failures block even the correct password with 429", async () => {
    const reg = await request(testApp).post("/api/auth/register").send({
      email: lockoutEmail,
      name: "Lockout Student",
      password: "Password123!",
    });
    expect(reg.body.requiresVerification).toBe(true);
    const verified = await request(testApp).post("/api/auth/verify-email").send({
      email: lockoutEmail,
      code: sentCodes.get(lockoutEmail),
    });
    expect(verified.status).toBe(200);

    for (let i = 0; i < 5; i += 1) {
      const fail = await request(testApp).post("/api/auth/login").send({
        email: lockoutEmail,
        password: "WrongPassword!",
      });
      expect(fail.status).toBe(401);
    }
    const locked = await request(testApp).post("/api/auth/login").send({
      email: lockoutEmail,
      password: "Password123!",
    });
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe("RATE_LIMITED");
    expect(Number(locked.headers["retry-after"])).toBeGreaterThan(0);
  });
});
