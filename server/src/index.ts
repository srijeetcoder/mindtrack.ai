import "dotenv/config";
import express from "express";
import cors from "cors";
import type { Request, Response, NextFunction } from "express";
import { prisma } from "./db.js";
import { recoverPendingDeletions } from "./services/erasure.js";
import { startWorker, stopWorker, recoverJobs, isWorkerRunning } from "./services/worker.js";
import authRouter from "./routes/auth.js";
import tutorRouter from "./routes/tutor.js";
import memoryRouter from "./routes/memory.js";
import teacherRouter from "./routes/teacher.js";
import subjectRouter from "./routes/subject.js";
import studyPlanRouter from "./routes/studyPlan.js";
import mockExamRouter from "./routes/mockExam.js";
import videosRouter from "./routes/videos.js";


const app = express();
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const allowedOrigins = (process.env.FRONTEND_ORIGIN ?? process.env.CORS_ORIGIN ?? "http://localhost:5173")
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
app.use(express.json({ limit: "1mb" }));

const requestCounts = new Map<string, { count: number; resetAt: number }>();
app.use((req, res, next) => {
  const now = Date.now();
  const key = `${req.ip}:${req.path.startsWith("/api/auth") ? "auth" : "general"}`;
  const current = requestCounts.get(key);
  if (!current || current.resetAt <= now) {
    requestCounts.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  const limit = key.endsWith(":auth") ? 30 : 180;
  if (current.count >= limit) {
    res.status(429).json({ error: "Too many requests. Please retry shortly." });
    return;
  }
  current.count += 1;
  next();
});

// Public health check and auth endpoints; all student, memory, attempt, and
// teacher routes require authentication middleware.
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "mindtrack-ai-server", workerRunning: isWorkerRunning() });
});
app.get("/healthz", (_req, res) => {
  res.status(200).json({ ok: true });
});
app.get("/readyz", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ ok: true });
  } catch {
    res.status(503).json({ ok: false, error: "Database unavailable" });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/tutor", tutorRouter);
app.use("/api/memory", memoryRouter);
app.use("/api/teacher", teacherRouter);
app.use("/api/subjects", subjectRouter);
app.use("/api/study-plans", studyPlanRouter);
app.use("/api/mock-exams", mockExamRouter);
app.use("/api/videos", videosRouter);


app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled request error:", error instanceof Error ? error.message : "unknown error");
  res.status(500).json({ error: "Internal server error" });
});

let server: ReturnType<typeof app.listen> | null = null;

/**
 * Graceful shutdown handler.
 * Stops accepting new requests, stops worker, disconnects Prisma cleanly.
 */
async function shutdown(signal: string): Promise<void> {
  console.log(`\nReceived ${signal}, starting graceful shutdown...`);

  // Stop the worker and wait for active jobs to complete
  await stopWorker();

  // Stop accepting new requests
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server!.close((err) => {
        if (err) {
          console.error("Error closing server:", err);
          reject(err);
        } else {
          console.log("HTTP server closed");
          resolve();
        }
      });
    });
  }

  // Disconnect Prisma
  await prisma.$disconnect();
  console.log("Prisma disconnected");

  process.exit(0);
}

async function start(): Promise<void> {
  // Recover jobs after server restart (must complete before worker starts)
  const { recovered, failed } = await recoverJobs();
  console.log("Job recovery:", { recovered, failed });

  // Recover pending deletions before starting server
  void recoverPendingDeletions(prisma).then(({ recovered: delRecovered, failed: delFailed }) => {
    if (delRecovered.length > 0 || delFailed.length > 0) {
      console.log("Startup deletion recovery:", { recovered: delRecovered, failed: delFailed });
    }
  });

  // Set up signal handlers for graceful shutdown
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  server = app.listen(port, () => {
    console.log(`MindTrack AI server listening on http://localhost:${port}`);
    // Start the background correction worker (after server is ready, after recovery completes)
    startWorker();
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use. Set PORT to a free port; no fallback server was started.`);
      process.exitCode = 1;
      return;
    }
    console.error("HTTP server failed to start:", error.message);
    process.exitCode = 1;
  });
}

if (process.env.NODE_ENV !== "test") {
  start();
}

export default app;
