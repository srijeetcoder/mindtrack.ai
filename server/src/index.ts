import "dotenv/config";
import express from "express";
import cors from "cors";
import { prisma } from "./db.js";
import { recoverPendingDeletions } from "./services/erasure.js";
import { startWorker, stopWorker, recoverJobs, isWorkerRunning } from "./services/worker.js";
import authRouter from "./routes/auth.js";
import tutorRouter from "./routes/tutor.js";
import memoryRouter from "./routes/memory.js";
import teacherRouter from "./routes/teacher.js";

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

// Public health check and auth endpoints; all student, memory, attempt, and
// teacher routes require authentication middleware.
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "mindtrack-ai-server", workerRunning: isWorkerRunning() });
});

app.use("/api/auth", authRouter);
app.use("/api/tutor", tutorRouter);
app.use("/api/memory", memoryRouter);
app.use("/api/teacher", teacherRouter);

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
}

if (process.env.NODE_ENV !== "test") {
  start();
}

export default app;