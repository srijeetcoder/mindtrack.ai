import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
// Students only. Teachers have no endpoint here and cannot read peer chat.
router.use(requireAuth, requireRole("STUDENT"));

const b64 = (max: number) => z.string().min(8).max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const keySchema = z.object({ publicKey: b64(2000) });
const msgSchema = z.object({ ciphertext: b64(20000), iv: b64(100) });

async function sameBatch(batchId: string, a: string, b: string) {
  if (a === b) return false;
  const rows = await prisma.enrollment.findMany({
    where: { batchId, studentId: { in: [a, b] } }, select: { studentId: true },
  });
  return rows.length === 2;
}

router.post("/key", async (req, res) => {
  const parsed = keySchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid public key" }); return; }
  const key = await prisma.userKey.upsert({
    where: { userId: req.user!.id },
    create: { userId: req.user!.id, publicKey: parsed.data.publicKey },
    update: { publicKey: parsed.data.publicKey },
    select: { publicKey: true },
  });
  res.json({ ok: true, publicKey: key.publicKey });
});

router.get("/peers", async (req, res) => {
  const mine = await prisma.enrollment.findMany({
    where: { studentId: req.user!.id },
    select: { batchId: true, batch: { select: { id: true, name: true } } },
  });
  const batchIds = mine.map((e) => e.batchId);
  const enrollments = batchIds.length ? await prisma.enrollment.findMany({
    where: { batchId: { in: batchIds }, studentId: { not: req.user!.id } },
    include: { student: { select: { id: true, name: true, peerKey: { select: { publicKey: true } }, profile: { select: { displayName: true, avatarColor: true, visibility: true } } } },
               batch: { select: { id: true, name: true } } },
    orderBy: { joinedAt: "asc" },
  }) : [];
  const unread = await prisma.peerMessage.groupBy({
    by: ["batchId", "senderId"],
    where: { recipientId: req.user!.id, readAt: null },
    _count: { _all: true },
  });
  const unreadMap = new Map(unread.map((u) => [`${u.batchId}:${u.senderId}`, u._count._all]));
  res.json({
    batches: mine.map((e) => e.batch),
    peers: enrollments.map((e) => ({
      id: e.student.id, name: e.student.name, batchId: e.batchId, batchName: e.batch.name,
      displayName: e.student.profile?.visibility !== "PRIVATE" ? e.student.profile?.displayName ?? null : null,
      avatarColor: e.student.profile?.visibility !== "PRIVATE" ? e.student.profile?.avatarColor ?? null : null,
      publicKey: e.student.peerKey?.publicKey ?? null,
      unread: unreadMap.get(`${e.batchId}:${e.student.id}`) ?? 0,
    })),
  });
});

router.get("/messages/:batchId/:peerId", async (req, res) => {
  const batchId = String(req.params.batchId), peerId = String(req.params.peerId);
  if (!(await sameBatch(batchId, req.user!.id, peerId))) {
    res.status(403).json({ error: "Not batchmates" }); return;
  }
  const messages = await prisma.peerMessage.findMany({
    where: { batchId, OR: [
      { senderId: req.user!.id, recipientId: peerId },
      { senderId: peerId, recipientId: req.user!.id },
    ]},
    select: { id: true, batchId: true, senderId: true, recipientId: true, ciphertext: true, iv: true, createdAt: true, readAt: true },
    orderBy: { createdAt: "desc" }, take: 500,
  });
  res.json({ messages: messages.reverse() });
});

router.post("/messages/:batchId/:peerId", async (req, res) => {
  const batchId = String(req.params.batchId), peerId = String(req.params.peerId);
  if (!(await sameBatch(batchId, req.user!.id, peerId))) {
    res.status(403).json({ error: "Not batchmates" }); return;
  }
  const parsed = msgSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Ciphertext and iv required" }); return; }
  const peerKey = await prisma.userKey.findUnique({ where: { userId: peerId }, select: { userId: true } });
  if (!peerKey) { res.status(409).json({ error: "Peer has not opened Chat yet" }); return; }
  const message = await prisma.peerMessage.create({
    data: { batchId, senderId: req.user!.id, recipientId: peerId, ciphertext: parsed.data.ciphertext, iv: parsed.data.iv },
    select: { id: true, batchId: true, senderId: true, recipientId: true, ciphertext: true, iv: true, createdAt: true, readAt: true },
  });
  res.status(201).json({ message });
});

router.patch("/messages/:messageId/read", async (req, res) => {
  const { count } = await prisma.peerMessage.updateMany({
    where: { id: String(req.params.messageId), recipientId: req.user!.id, readAt: null },
    data: { readAt: new Date() },
  });
  res.json({ ok: true, updated: count });
});

export default router;
