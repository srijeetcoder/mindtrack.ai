import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { suggestVideos } from "../services/videos.js";

const router = Router();
router.use(requireAuth);

const querySchema = z.object({ q: z.string().trim().min(2).max(160) });

router.get("/suggest", async (req, res) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters" });
    return;
  }
  const videos = await suggestVideos(`${parsed.data.q} explained`);
  res.json({ videos });
});

export default router;
