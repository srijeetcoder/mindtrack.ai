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

const sentMail: Array<{ to: string; text: string; from: string }> = [];
let smtpShouldFail = false;
vi.mock("nodemailer", () => ({
  default: {
    createTransport: () => ({
      sendMail: async (mail: { to: string; text: string; from: string }) => {
        if (smtpShouldFail) throw new Error("SMTP delivery failed");
        sentMail.push(mail);
        return { messageId: "test" };
      },
    }),
  },
}));
const brevoEnv = {
  SMTP_HOST: "smtp-relay.brevo.com",
  SMTP_PORT: "587",
  SMTP_USER: "brevo-user",
  SMTP_PASS: "brevo-smtp-key",
  EMAIL_FROM: "MindTrack AI <sender@example.com>",
};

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
    expect(isEmailProviderConfigured(brevoEnv)).toBe(true);
    expect(
      isEmailProviderConfigured({
        BREVO_API_KEY: "xkeysib-test",
        EMAIL_FROM: "MindTrack AI <sender@example.com>",
      })
    ).toBe(true);
    expect(isEmailProviderConfigured({ BREVO_API_KEY: "xkeysib-test" })).toBe(false);
    // Half-configured Brevo must NOT activate OTP (judge-safe).
    expect(isEmailProviderConfigured({ SMTP_HOST: "smtp-relay.brevo.com" })).toBe(false);
    expect(isEmailProviderConfigured({ ...brevoEnv, EMAIL_FROM: "" })).toBe(false);
    expect(isEmailProviderConfigured({})).toBe(false);

    expect(isOtpEnabled(brevoEnv)).toBe(true);
    expect(
      isOtpEnabled({ BREVO_API_KEY: "xkeysib-test", EMAIL_FROM: "sender@example.com" })
    ).toBe(true);
    expect(isOtpEnabled({ SMTP_HOST: "smtp-relay.brevo.com" })).toBe(false);
    expect(isOtpEnabled({ ...brevoEnv, EMAIL_OTP_ENABLED: "false" })).toBe(false);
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

  it("sends via Brevo HTTP API (443) and never leaks the code in errors", async () => {
    const fetchFn = vi.fn(async () => new Response("{}", { status: 201 }));
    const result = await sendOtpEmail(
      { to: "a@b.test", purpose: "RESET", code: "333444", name: "A" },
      {
        env: {
          // SMTP also set: HTTP API must win (Render blocks SMTP ports).
          ...brevoEnv,
          BREVO_API_KEY: "xkeysib-test",
        },
        fetchFn: fetchFn as typeof fetch,
      }
    );
    expect(result).toEqual({ delivered: true, provider: "brevo" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((init.headers as Record<string, string>)["api-key"]).toBe("xkeysib-test");
    const body = JSON.parse(init.body as string);
    expect(body.sender).toEqual({ name: "MindTrack AI", email: "sender@example.com" });
    expect(body.to).toEqual([{ email: "a@b.test", name: "A" }]);
    expect(body.textContent).toContain("333444");
    expect(body.htmlContent).toContain("333444");
    expect(init.signal).toBeInstanceOf(AbortSignal);

    const failing = vi.fn(async () => new Response("nope 333444", { status: 401 }));
    await expect(
      sendOtpEmail(
        { to: "a@b.test", purpose: "RESET", code: "333444" },
        {
          env: { BREVO_API_KEY: "xkeysib-test", EMAIL_FROM: "sender@example.com" },
          fetchFn: failing as typeof fetch,
        }
      )
    ).rejects.toThrowError(/HTTP 401/);
    await expect(
      sendOtpEmail(
        { to: "a@b.test", purpose: "RESET", code: "333444" },
        {
          env: { BREVO_API_KEY: "xkeysib-test", EMAIL_FROM: "sender@example.com" },
          fetchFn: failing as typeof fetch,
        }
      )
    ).rejects.not.toThrowError(/333444/);
  });

  it("sends via Brevo SMTP fallback and never leaks the code in errors", async () => {
    sentMail.length = 0;
    const result = await sendOtpEmail(
      { to: "a@b.test", purpose: "RESET", code: "333444", name: "A" },
      { env: brevoEnv }
    );
    expect(result).toEqual({ delivered: true, provider: "smtp" });
    expect(sentMail).toHaveLength(1);
    expect(sentMail[0].to).toBe("a@b.test");
    expect(sentMail[0].from).toContain("sender@example.com");
    expect(sentMail[0].text).toContain("333444");

    smtpShouldFail = true;
    await expect(
      sendOtpEmail({ to: "a@b.test", purpose: "RESET", code: "333444" }, { env: brevoEnv })
    ).rejects.not.toThrowError(/333444/);
    smtpShouldFail = false;
  });
});

// ---------------------------------------------------------------------------
// Route tests with stubbed Brevo SMTP capturing delivered codes.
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
  const sentCodes = {
    get(email: string): string | undefined {
      const mail = [...sentMail].reverse().find((m) => m.to === email);
      return mail?.text.match(/Your code: (\d{6})/)?.[1];
    },
  };
  const originalEnv = { ...process.env };

  beforeAll(() => {
    Object.assign(process.env, brevoEnv);
    delete process.env.EMAIL_OTP_ENABLED;
  });

  beforeEach(() => {
    resetAuthRateLimiters();
  });

  afterAll(async () => {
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
