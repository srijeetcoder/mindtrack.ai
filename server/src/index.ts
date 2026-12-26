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
import peerChatRouter from "./routes/peerChat.js";
import profileRouter from "./routes/profile.js";
import notesRouter from "./routes/notes.js";
import boardAiRouter from "./routes/boardAi.js";
import subjectRouter from "./routes/subject.js";
import studyPlanRouter from "./routes/studyPlan.js";
import mockExamRouter from "./routes/mockExam.js";
import videosRouter from "./routes/videos.js";
import accountRouter from "./routes/account.js";
import adminRouter from "./routes/admin.js";
import { createRateLimiter, clientIp, rejectIfRateLimited } from "./services/rateLimit.js";
import { ensureAuthTables } from "./services/authSecurity.js";
import { ensureAuthEventTable } from "./services/authEvents.js";
import { blockJudgeMutations } from "./middleware/judgeSandbox.js";


const app = express();
// Behind exactly one proxy hop (Render/Vercel) so req.ip is the real client.
app.set("trust proxy", 1);
app.disable("x-powered-by");
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const allowedOrigins = (process.env.FRONTEND_ORIGIN ?? process.env.CORS_ORIGIN ?? "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Helmet-style security headers, set manually to avoid another dependency.
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=()"
  );
  // JSON API only: nothing here should be framed, scripted, or embedded.
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  );
  const forwardedProto = req.headers["x-forwarded-proto"];
  if (req.secure || forwardedProto === "https") {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
  if (req.path.startsWith("/api/")) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
});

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
    allowedHeaders: ["Content-Type", "Authorization", "x-admin-log-token"],
  })
);
app.use("/api/tutor/extract-question", express.json({ limit: "5mb" }));
app.use("/api/notes", express.json({ limit: "5mb" }));
app.use("/api/board-ai", express.json({ limit: "20mb" }));
app.use(express.json({ limit: "256kb" }));

// Rate limits (in-memory sliding windows; see services/rateLimit.ts).
// Global: 300/min per IP. AI-backed endpoints: 30/min per IP — generous
// enough for judges/demo traffic while capping abuse of paid model calls.
// Auth endpoints have their own stricter per-email limits in routes/auth.ts.
// Health checks are exempt so uptime monitors are never throttled.
const isTestEnv = process.env.NODE_ENV === "test";
const globalLimiter = createRateLimiter({ limit: isTestEnv ? 100_000 : 300, windowMs: 60_000 });
const aiLimiter = createRateLimiter({ limit: isTestEnv ? 100_000 : 30, windowMs: 60_000 });
const HEALTH_PATHS = new Set(["/healthz", "/readyz", "/api/health"]);

function isAiEndpoint(req: Request): boolean {
  if (req.path.startsWith("/api/tutor") || req.path.startsWith("/api/notes")) return true;
  if (req.path.startsWith("/api/memory") || req.path.startsWith("/api/videos")) return true;
  if (req.method === "POST" && /^\/api\/subjects\/[^/]+\/analyze/.test(req.path)) return true;
  if (req.method === "POST" && /^\/api\/teacher\/batches\/[^/]+\/materials$/.test(req.path)) return true;
  if (req.method === "POST" && req.path.startsWith("/api/mock-exams")) return true;
  if (
    req.method === "POST" &&
    (req.path === "/api/study-plans/generate" ||
      /^\/api\/study-plans\/[^/]+\/regenerate$/.test(req.path))
  ) {
    return true;
  }
  return false;
}

app.use((req, res, next) => {
  if (HEALTH_PATHS.has(req.path)) {
    next();
    return;
  }
  if (rejectIfRateLimited(res, globalLimiter.hit(clientIp(req)))) return;
  if (isAiEndpoint(req) && rejectIfRateLimited(res, aiLimiter.hit(clientIp(req)))) {
    return;
  }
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

// Express 4 does not forward async handler rejections to error middleware;
// wrap every route handler so a throw becomes a mapped error, not a hang/crash.
function wrapAsyncRoutes(router: { stack?: Array<{ route?: { stack: Array<{ handle: Function }> } }> }) {
  for (const layer of router.stack ?? []) {
    for (const item of layer.route?.stack ?? []) {
      const original = item.handle as (req: Request, res: Response, next: NextFunction) => unknown;
      if ((original as { __asyncWrapped?: boolean }).__asyncWrapped) continue;
      const wrapped = (req: Request, res: Response, next: NextFunction) => {
        Promise.resolve(original(req, res, next)).catch(next);
      };
      (wrapped as { __asyncWrapped?: boolean }).__asyncWrapped = true;
      item.handle = wrapped;
    }
  }
}
[authRouter, tutorRouter, memoryRouter, teacherRouter, peerChatRouter, profileRouter, notesRouter, boardAiRouter, subjectRouter, studyPlanRouter, mockExamRouter, videosRouter, accountRouter, adminRouter]
  .forEach((r) => wrapAsyncRoutes(r as never));

app.use(blockJudgeMutations);
app.use("/api/auth", authRouter);
app.use("/api/tutor", tutorRouter);
app.use("/api/memory", memoryRouter);
app.use("/api/teacher", teacherRouter);
app.use("/api/peer-chat", peerChatRouter);
app.use("/api/profile", profileRouter);
app.use("/api/notes", notesRouter);
app.use("/api/board-ai", boardAiRouter);
app.use("/api/subjects", subjectRouter);
app.use("/api/study-plans", studyPlanRouter);
app.use("/api/mock-exams", mockExamRouter);
app.use("/api/videos", videosRouter);
app.use("/api/account", accountRouter);
app.use("/api/admin", adminRouter);


app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const type = (error as { type?: string } | null)?.type;
  if (type === "entity.too.large") {
    res.status(413).json({ error: "Request body too large" });
    return;
  }
  if (type === "entity.parse.failed" || error instanceof SyntaxError) {
    res.status(400).json({ error: "Invalid JSON body" });
    return;
  }
  const code = (error as { code?: string } | null)?.code;
  if (code === "P2002") { res.status(409).json({ error: "Already exists" }); return; }
  if (code === "P2025") { res.status(404).json({ error: "Not found" }); return; }
  if (code === "P2003") { res.status(400).json({ error: "Invalid reference" }); return; }
  if ((error as { name?: string } | null)?.name === "ZodError") { res.status(400).json({ error: "Invalid request data" }); return; }
  console.error("Unhandled request error:", error instanceof Error ? error.name : "unknown error");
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
  // Auto-provision AuthState/AuthOtp (idempotent, fail-soft) so Brevo OTP
  // works after env vars only — no manual prisma migrate needed.
  await ensureAuthTables();
  await ensureAuthEventTable();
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
  // Slow-loris / idle-connection hardening. requestTimeout stays generous
  // because AI-backed requests can legitimately take a while.
  server.headersTimeout = 66_000;
  server.requestTimeout = 180_000;
  server.keepAliveTimeout = 65_000;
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
