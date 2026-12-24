import { afterAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { prisma } from "../db.js";
import authRouter from "./auth.js";
import teacherRouter from "./teacher.js";
import peerChatRouter from "./peerChat.js";

const app = express();
app.use(express.json());
app.use("/api/auth", authRouter);
app.use("/api/teacher", teacherRouter);
app.use("/api/peer-chat", peerChatRouter);

describe("Encrypted peer chat (CP18)", () => {
  const suffix = Date.now();
  const emails = [`peer_t_${suffix}@mindtrack.test`, `peer_a_${suffix}@mindtrack.test`, `peer_b_${suffix}@mindtrack.test`, `peer_out_${suffix}@mindtrack.test`];
  const password = "Password123!";
  let teacher = "", a = "", b = "", out = "", batchId = "", code = "", aId = "", bId = "";
  const pub = Buffer.from("fake-spki-public-key-bytes").toString("base64");
  const ciphertext = Buffer.from("ciphertext-not-plaintext").toString("base64");
  const iv = Buffer.from("123456789012").toString("base64");

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    await prisma.batch.deleteMany({ where: { teacherId: { in: users.map((u) => u.id) } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });

  it("setup + my-batches regression: enrolled student sees batch", async () => {
    const t = await request(app).post("/api/auth/register").send({ email: emails[0], name: "Peer Teacher", password, role: "TEACHER" });
    teacher = t.body.token;
    const batch = await request(app).post("/api/teacher/batches").set("Authorization", `Bearer ${teacher}`).send({ name: "Peer Batch" });
    batchId = batch.body.batch.id; code = batch.body.batch.code;
    const ra = await request(app).post("/api/auth/register").send({ email: emails[1], name: "Peer A", password, batchCode: code });
    const rb = await request(app).post("/api/auth/register").send({ email: emails[2], name: "Peer B", password, batchCode: code });
    const ro = await request(app).post("/api/auth/register").send({ email: emails[3], name: "Outsider", password });
    a = ra.body.token; b = rb.body.token; out = ro.body.token; aId = ra.body.user.id; bId = rb.body.user.id;
    const mine = await request(app).get("/api/auth/my-batches").set("Authorization", `Bearer ${a}`);
    expect(mine.body.batches).toHaveLength(1);
    expect(mine.body.batches[0].id).toBe(batchId);
  });

  it("teacher blocked everywhere, outsider blocked", async () => {
    for (const token of [teacher, out]) {
      expect((await request(app).get("/api/peer-chat/peers").set("Authorization", `Bearer ${token}`)).status).toBe(token === teacher ? 403 : 200);
    }
    expect((await request(app).get(`/api/peer-chat/messages/${batchId}/${bId}`).set("Authorization", `Bearer ${teacher}`)).status).toBe(403);
    expect((await request(app).get(`/api/peer-chat/messages/${batchId}/${bId}`).set("Authorization", `Bearer ${out}`)).status).toBe(403);
    expect((await request(app).post("/api/peer-chat/key").set("Authorization", `Bearer ${teacher}`).send({ publicKey: pub })).status).toBe(403);
  });

  it("keys, peers, ciphertext-only storage, read", async () => {
    expect((await request(app).post("/api/peer-chat/key").set("Authorization", `Bearer ${a}`).send({ publicKey: pub })).status).toBe(200);
    // B has no key yet -> 409
    expect((await request(app).post(`/api/peer-chat/messages/${batchId}/${bId}`).set("Authorization", `Bearer ${a}`).send({ ciphertext, iv })).status).toBe(409);
    expect((await request(app).post("/api/peer-chat/key").set("Authorization", `Bearer ${b}`).send({ publicKey: pub })).status).toBe(200);
    const peers = await request(app).get("/api/peer-chat/peers").set("Authorization", `Bearer ${a}`);
    expect(peers.body.peers).toHaveLength(1);
    expect(peers.body.peers[0].publicKey).toBe(pub);
    const sent = await request(app).post(`/api/peer-chat/messages/${batchId}/${bId}`).set("Authorization", `Bearer ${a}`).send({ ciphertext, iv });
    expect(sent.status).toBe(201);
    const row = await prisma.peerMessage.findUnique({ where: { id: sent.body.message.id } });
    expect(row?.ciphertext).toBe(ciphertext);
    expect(JSON.stringify(row)).not.toContain("hello secret");
    const inbox = await request(app).get(`/api/peer-chat/messages/${batchId}/${aId}`).set("Authorization", `Bearer ${b}`);
    expect(inbox.body.messages).toHaveLength(1);
    const read = await request(app).patch(`/api/peer-chat/messages/${sent.body.message.id}/read`).set("Authorization", `Bearer ${b}`);
    expect(read.body.updated).toBe(1);
  });
});
