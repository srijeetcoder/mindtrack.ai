import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { prisma } from "../db.js";
import authRouter from "./auth.js";
import adminRouter from "./admin.js";
import {
  ensureAuthEventTable,
  hashIp,
  listAuthEvents,
  maskIp,
  normalizeIp,
  summarizeUserAgent,
} from "../services/authEvents.js";

const testApp = express();
testApp.use(express.json());
testApp.use("/api/auth", authRouter);
testApp.use("/api/admin", adminRouter);

const suffix = Date.now();
const email = `authlog_${suffix}@mindtrack.test`;
const TEST_TOKEN = "test-admin-log-token-not-a-real-secret";

describe("auth-event log + admin endpoint", () => {
  beforeAll(async () => {
    await ensureAuthEventTable();
  });

  afterEach(() => {
    delete process.env.ADMIN_LOG_TOKEN;
  });

  afterAll(async () => {
    await prisma.$executeRaw`DELETE FROM "AuthEvent" WHERE "email" = ${email}`;
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it("records register + login success/failure with email and no secrets", async () => {
    const reg = await request(testApp).post("/api/auth/register").send({
      email,
      name: "Auth Log Tester",
      password: "Password123!",
    });
    expect(reg.status).toBe(201);

    const bad = await request(testApp).post("/api/auth/login").send({
      email,
      password: "WrongPassword123!",
    });
    expect(bad.status).toBe(401);

    const good = await request(testApp).post("/api/auth/login").send({
      email,
      password: "Password123!",
    });
    expect(good.status).toBe(200);

    const { events } = await listAuthEvents({ limit: 50, q: email });
    const kinds = events.map((e) => `${e.type}:${e.success}:${e.reason ?? ""}`);
    expect(kinds).toContain("REGISTER:true:");
    expect(kinds).toContain("LOGIN:false:WRONG_PASSWORD");
    expect(kinds).toContain("LOGIN:true:");
    for (const event of events) {
      expect(event.email).toBe(email);
      expect(event.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
      expect(JSON.stringify(event)).not.toContain("Password123!");
      // Full IP stored for new events (supertest = loopback).
      expect(event.ip).toMatch(/127\.0\.0\.1|::1/);
    }
  });

  it("admin endpoint is 404 when ADMIN_LOG_TOKEN is unset", async () => {
    delete process.env.ADMIN_LOG_TOKEN;
    const res = await request(testApp)
      .get("/api/admin/auth-events")
      .set("x-admin-log-token", TEST_TOKEN);
    expect(res.status).toBe(404);
    expect(res.headers["cache-control"]).toContain("no-store");
  });

  it("admin endpoint rejects wrong/missing token and accepts the right one", async () => {
    process.env.ADMIN_LOG_TOKEN = TEST_TOKEN;

    const missing = await request(testApp).get("/api/admin/auth-events");
    expect(missing.status).toBe(401);

    const wrong = await request(testApp)
      .get("/api/admin/auth-events")
      .set("x-admin-log-token", "wrong-token");
    expect(wrong.status).toBe(401);

    const ok = await request(testApp)
      .get(`/api/admin/auth-events?q=${encodeURIComponent(email)}&limit=10`)
      .set("x-admin-log-token", TEST_TOKEN);
    expect(ok.status).toBe(200);
    expect(ok.headers["cache-control"]).toContain("no-store");
    expect(Array.isArray(ok.body.events)).toBe(true);
    expect(ok.body.events.length).toBeGreaterThan(0);
    expect(ok.body.summary.todayTotal).toBeGreaterThan(0);
    expect(ok.body.serverTime).toBeTypeOf("string");

    const judgeOnly = await request(testApp)
      .get("/api/admin/auth-events?type=JUDGE_DEMO_LOGIN&limit=5")
      .set("x-admin-log-token", TEST_TOKEN);
    expect(judgeOnly.status).toBe(200);
    for (const event of judgeOnly.body.events) {
      expect(event.type).toBe("JUDGE_DEMO_LOGIN");
    }
  });

  it("delete requires token, removes single + bulk, 404 when missing", async () => {
    const { events } = await listAuthEvents({ limit: 50, q: email });
    expect(events.length).toBeGreaterThanOrEqual(3);
    const [first, ...rest] = events;

    delete process.env.ADMIN_LOG_TOKEN;
    const disabled = await request(testApp)
      .delete(`/api/admin/auth-events/${first.id}`)
      .set("x-admin-log-token", TEST_TOKEN);
    expect(disabled.status).toBe(404);

    process.env.ADMIN_LOG_TOKEN = TEST_TOKEN;

    const noToken = await request(testApp).delete(
      `/api/admin/auth-events/${first.id}`
    );
    expect(noToken.status).toBe(401);
    const wrong = await request(testApp)
      .delete(`/api/admin/auth-events/${first.id}`)
      .set("x-admin-log-token", "wrong-token");
    expect(wrong.status).toBe(401);
    expect(wrong.headers["cache-control"]).toContain("no-store");

    const single = await request(testApp)
      .delete(`/api/admin/auth-events/${first.id}`)
      .set("x-admin-log-token", TEST_TOKEN);
    expect(single.status).toBe(200);
    expect(single.body.deleted).toBe(1);

    const again = await request(testApp)
      .delete(`/api/admin/auth-events/${first.id}`)
      .set("x-admin-log-token", TEST_TOKEN);
    expect(again.status).toBe(404);

    const empty = await request(testApp)
      .delete("/api/admin/auth-events")
      .set("x-admin-log-token", TEST_TOKEN)
      .send({ ids: [] });
    expect(empty.status).toBe(400);

    const bulk = await request(testApp)
      .delete("/api/admin/auth-events")
      .set("x-admin-log-token", TEST_TOKEN)
      .send({ ids: rest.map((e) => e.id) });
    expect(bulk.status).toBe(200);
    expect(bulk.body.deleted).toBe(rest.length);

    const after = await listAuthEvents({ limit: 50, q: email });
    expect(after.events).toHaveLength(0);
  });

  it("valid token is not rate-limited by shared IP or earlier failures", async () => {
    process.env.ADMIN_LOG_TOKEN = TEST_TOKEN;

    // Many failed attempts with the same wrong token eventually 429…
    let saw429 = false;
    for (let i = 0; i < 25; i++) {
      const res = await request(testApp)
        .get("/api/admin/auth-events?limit=1")
        .set("x-admin-log-token", "wrong-token-rl-probe");
      if (res.status === 429) saw429 = true;
      else expect(res.status).toBe(401);
    }
    expect(saw429).toBe(true);

    // …but the valid token from the same IP still works, well past the old
    // 60/min per-IP cap (dashboard refreshes every 5s, possibly multi-tab).
    for (let i = 0; i < 70; i++) {
      const res = await request(testApp)
        .get("/api/admin/auth-events?limit=1")
        .set("x-admin-log-token", TEST_TOKEN);
      expect(res.status).toBe(200);
    }
  });

  it("IP helpers keep full IP and summarise user-agent", () => {
    expect(hashIp("203.0.113.7")).toHaveLength(16);
    expect(hashIp("203.0.113.7")).toBe(hashIp("203.0.113.7"));
    expect(hashIp("203.0.113.7")).not.toContain("203");
    expect(maskIp("203.0.113.7")).toBe("203.0.x.x");
    expect(maskIp("::ffff:203.0.113.7")).toBe("203.0.x.x");
    expect(normalizeIp("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("2001:db8::1")).toBe("2001:db8::1");
    expect(
      summarizeUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"
      )
    ).toBe("Chrome · Windows · Desktop");
    expect(
      summarizeUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"
      )
    ).toBe("Safari · iOS · Mobile");
    expect(summarizeUserAgent(undefined)).toBeNull();
  });
});
