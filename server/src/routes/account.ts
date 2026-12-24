import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { verifyPassword } from "../lib/auth.js";
import { requireAuth } from "../middleware/auth.js";
import { executeDeleteAccount } from "../services/erasure.js";
import { createRateLimiter, clientIp } from "../services/rateLimit.js";
import { isJudgeDemoEmail } from "../services/judgeDemo.js";

const router = Router();
router.use(requireAuth);

// Password guessing against this endpoint is capped like login failures.
const deleteLimiter = createRateLimiter({ limit: 5, windowMs: 15 * 60_000 });

const deleteSchema = z.object({
  password: z.string().min(1).max(200),
  confirm: z.literal("DELETE"),
});

/**
 * DELETE /api/account — permanently delete the signed-in account.
 * Requires the current password plus typing DELETE. Erases the Geniffy
 * space first (aborts if that fails), then cascades all owned data and
 * the user row. The client must log out on success; the token then
 * resolves to a missing user (401) everywhere.
 */
router.delete("/", async (req, res) => {
  const parsed = deleteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Type DELETE and enter your password to confirm." });
    return;
  }
  const key = `${clientIp(req)}:${req.user!.id}`;
  const limit = deleteLimiter.peek(key);
  if (!limit.allowed) {
    res.setHeader("Retry-After", String(limit.retryAfterSeconds));
    res.status(429).json({ error: "Too many attempts. Try again later." });
    return;
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, email: true, passwordHash: true },
    });
    if (!user) {
      res.status(401).json({ error: "User account no longer exists" });
      return;
    }
    if (isJudgeDemoEmail(user.email)) {
      res.status(403).json({ error: "The Judge Demo account cannot be deleted." });
      return;
    }
    if (!(await verifyPassword(parsed.data.password, user.passwordHash))) {
      deleteLimiter.hit(key);
      res.status(401).json({ error: "Password is incorrect." });
      return;
    }
    const result = await executeDeleteAccount(prisma, user.id);
    res.json({ deleted: true, geniffyErased: result.geniffyErased });
  } catch (err) {
    console.warn("[account] deletion failed:", err instanceof Error ? err.name : "unknown");
    res.status(502).json({ error: "Account deletion failed" });
  }
});

export default router;
