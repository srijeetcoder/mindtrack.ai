import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { executeForgetMe } from "../services/erasure.js";
import { forget, recall } from "../services/memory.js";

const router = Router();

router.use(requireAuth, requireRole("STUDENT"));

const inspectQuerySchema = z.object({
  q: z.string().trim().min(1).max(300).optional().default("What do you remember?"),
});

const memoryIdParamSchema = z.coerce.number().int().positive();

router.get("/", async (req, res) => {
  const parsed = inspectQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters" });
    return;
  }

  try {
    const result = await recall(req.user!.id, parsed.data.q, "inspect");
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to retrieve memories";
    res.status(502).json({ error: message });
  }
});

// Registered before /:id so "forget-me" is not parsed as an integer memory ID.
router.delete("/forget-me", async (req, res) => {
  try {
    const result = await executeForgetMe(prisma, req.user!.id);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Forget me erasure failed";
    res.status(502).json({ error: message });
  }
});

router.delete("/:id", async (req, res) => {
  const parsedId = memoryIdParamSchema.safeParse(req.params.id);
  if (!parsedId.success) {
    res.status(400).json({ error: "Memory ID must be a positive integer" });
    return;
  }

  try {
    await forget(req.user!.id, { memoryId: parsedId.data });
    res.json({ deleted: true, memoryId: parsedId.data });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete memory";
    res.status(502).json({ error: message });
  }
});

export default router;
