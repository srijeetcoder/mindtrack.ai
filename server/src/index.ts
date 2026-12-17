import "dotenv/config";
import express from "express";
import cors from "cors";

const app = express();
const port = Number(process.env.PORT ?? 3001);

const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / server-to-server requests (no Origin header)
      // or explicitly allowlisted frontend origins.
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
app.use(express.json());

// Public health check only; all student, memory, attempt, and teacher routes
// require authentication middleware (implemented in Milestone 2).
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "mindtrack-ai-server" });
});

if (process.env.NODE_ENV !== "test") {
  app.listen(port, () => {
    console.log(`MindTrack AI server listening on http://localhost:${port}`);
  });
}

export default app;
