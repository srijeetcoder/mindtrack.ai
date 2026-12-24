import { afterAll, describe, expect, it, vi } from "vitest";
import type { Geniffy } from "geniffy";
import express from "express";
import request from "supertest";
import { prisma } from "../db.js";
import { _setGeniffyClientForTest } from "../services/memory.js";
import authRouter from "./auth.js";
import memoryRouter from "./memory.js";

const testApp = express();
testApp.use(express.json());
testApp.use("/api/auth", authRouter);
testApp.use("/api/memory", memoryRouter);

describe("Memory inspect fail-soft (CP16)", () => {
  const email = `cp16_student_${Date.now()}@mindtrack.test`;

  afterAll(async () => {
    _setGeniffyClientForTest(null);
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it("fresh student + Geniffy unavailable returns 200 empty + unavailable status", async () => {
    const reg = await request(testApp).post("/api/auth/register").send({
      email, name: "CP16 Student", password: "Password123!",
    });
    expect(reg.status).toBe(201);

    _setGeniffyClientForTest({
      space: () => ({
        context: vi.fn().mockRejectedValue(new Error("space not found")),
        memories: { iterate: async function* () { throw new Error("space not found"); } },
      }),
    } as unknown as Geniffy);

    const res = await request(testApp).get("/api/memory")
      .set("Authorization", `Bearer ${reg.body.token}`);
    expect(res.status).toBe(200);
    expect(res.body.memoryStatus).toBe("unavailable");
    expect(res.body.memories).toEqual([]);
    expect(res.body.currentLearningStatus).toEqual([]);
  });

  it("fresh student + empty Geniffy space returns empty status", async () => {
    const login = await request(testApp).post("/api/auth/login").send({
      email, password: "Password123!",
    });
    _setGeniffyClientForTest({
      space: () => ({
        context: vi.fn().mockResolvedValue(""),
        memories: { iterate: async function* () { /* no memories yet */ } },
      }),
    } as unknown as Geniffy);

    const res = await request(testApp).get("/api/memory")
      .set("Authorization", `Bearer ${login.body.token}`);
    expect(res.status).toBe(200);
    expect(res.body.memoryStatus).toBe("empty");
    expect(res.body.memories).toEqual([]);
  });
});
