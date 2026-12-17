import "dotenv/config";
import express from "express";
import cors from "cors";

const app = express();
const port = Number(process.env.PORT ?? 3001);

app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "mindtrack-ai-server" });
});

if (process.env.NODE_ENV !== "test") {
  app.listen(port, () => {
    console.log(`MindTrack AI server listening on http://localhost:${port}`);
  });
}

export default app;
