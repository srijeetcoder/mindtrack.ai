import { Router } from "express";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth, requireRole("TEACHER"));

router.get("/batches/:batchId/misconceptions", async (req, res) => {
  const { batchId } = req.params;

  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    select: { id: true, name: true, code: true, teacherId: true },
  });

  if (!batch) {
    res.status(404).json({ error: "Batch not found" });
    return;
  }

  if (batch.teacherId !== req.user!.id) {
    res.status(403).json({ error: "You do not own this batch" });
    return;
  }

  const records = await prisma.misconceptionRecord.findMany({
    where: { batchId },
    select: {
      misconceptionKey: true,
      topic: true,
      description: true,
      status: true,
      studentId: true,
    },
  });

  const grouped = new Map<
    string,
    {
      misconceptionKey: string;
      topic: string;
      description: string;
      totalStudents: number;
      activeCount: number;
      reinforcingCount: number;
      masteredCount: number;
    }
  >();

  for (const r of records) {
    const entry = grouped.get(r.misconceptionKey) ?? {
      misconceptionKey: r.misconceptionKey,
      topic: r.topic,
      description: r.description,
      totalStudents: 0,
      activeCount: 0,
      reinforcingCount: 0,
      masteredCount: 0,
    };
    entry.totalStudents += 1;
    if (r.status === "ACTIVE") entry.activeCount += 1;
    else if (r.status === "REINFORCING") entry.reinforcingCount += 1;
    else if (r.status === "MASTERED") entry.masteredCount += 1;
    grouped.set(r.misconceptionKey, entry);
  }

  res.json({
    batch: { id: batch.id, name: batch.name, code: batch.code },
    misconceptions: Array.from(grouped.values()).sort(
      (a, b) => b.totalStudents - a.totalStudents
    ),
  });
});

export default router;
