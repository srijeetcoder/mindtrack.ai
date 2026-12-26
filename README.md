![Studio1 Buildathon 2026](https://www.buildathon.studio1hq.com/brand-kit/readme-banner.jpg)

# MindTrack AI

**A tutor that remembers why each student got something wrong — and plans the next lesson around it.**

![Studio1 Buildathon 2026](https://img.shields.io/badge/Studio1_Buildathon_2026-PS--03-blue)
![Geniffy](https://img.shields.io/badge/memory-Geniffy_0.8.0-purple)
![React](https://img.shields.io/badge/client-React_19_%2B_Vite-61dafb)
![Express](https://img.shields.io/badge/server-Express_%2B_TypeScript-black)
![Prisma](https://img.shields.io/badge/data-Prisma_SQLite_PostgreSQL-2d3748)
![Gemini](https://img.shields.io/badge/AI-Google_Gemini-orange)

MindTrack AI is an adaptive tutor built for **Studio1 Buildathon 2026, PS-03 — Education: Adaptive Tutoring from Past Mistakes**. It helps a student **save a mistake, return later, retrieve why it happened, and continue with targeted practice**, instead of treating every question as an isolated chat.

> **Finale update (honest status):** MindTrack AI ranked **2nd with 91/100** in the Studio1 Buildathon 2026 leaderboard and reached the **Top 30 finale on 26 December 2026 at RERF, Barrackpore**. After shortlisting, we built a **teacher network** and a **shared-memory AI model mesh** locally as post-shortlist improvements: teacher/student accounts, class batches with join codes, a teacher dashboard showing the class's most common mistakes, syllabus materials stored in each batch's Geniffy space, notes/picture analysis, flashcards, and task-based model routing. These post-shortlist improvements are **not live yet** — they are being deployed on finale day; the live site below is the submitted student experience.

> **Golden rule compliance:** MindTrack AI is **built on Geniffy** — Geniffy is the long-term memory layer in the core tutoring flow (see [How Geniffy is used](#how-geniffy-is-used)) — and **built with Geniffy**: our coding agents are connected to Geniffy over MCP, with `remember` + `briefing` demonstrated in the project folder (see [Geniffy MCP (coding agent)](#geniffy-mcp-coding-agent)).

## Live demo

**Try it now: [https://mindtrackai.cc.cd](https://mindtrackai.cc.cd)** — deployed on Vercel (client) + Render (API: [health check](https://mindtrack-ai-nz04.onrender.com/healthz)) + Neon PostgreSQL. No demo account: register a disposable student account (takes under a minute; delete it later with Forget Me). Note: the free Render instance may take ~30-60s to wake on the first request.

> Screenshots and the demo video live in the submission presentation deck (7 slides, video embedded in slide 5) rather than in this repo, so there are no broken image links here. The live site above is the real product.

### Judge quick-start (5 minutes)

1. **Register** a disposable student account at [mindtrackai.cc.cd](https://mindtrackai.cc.cd).
2. Add a subject and topic (e.g. **Mathematics → Fractions**).
3. Open **AI Tutor**, load a question, and answer it **wrongly with confident reasoning** — select **Sure** in the Confidence Check before submitting. MindTrack records a confident misconception.
4. Use **Teach It Back**: explain the idea in your own words and see it judged against the misconception it remembered.
5. **Log out and log back in** — the misconception is still there (Geniffy memory, not browser state). Check **What MindTrack Remembers** to inspect it with provenance.
6. On Home, **Mistake Replay** resurfaces your exact old wrong answer: "You said this. Still agree?" — jump into targeted revision and answer correctly twice to watch `ACTIVE → REINFORCING → MASTERED`.

## The problem — PS-03

> "Students across Bengal repeat the same mistakes for months, because no app or tutor remembers why they got them wrong."
> — PS-03, Studio1 Buildathon 2026

Most quiz and chatbot tools remember a score, if anything. A score does not say *why* a student answered the way they did — for example, whether they added fractions by adding denominators, or guessed. Without the reasoning behind a mistake, the next lesson cannot be planned around the actual misconception, so the same error recurs.

MindTrack AI targets that gap: it stores the student's answer **and reasoning**, identifies the misconception, remembers it across sessions with Geniffy, and uses it to choose what to practise next.

## What we built

- **Adaptive AI tutor** — Gemini-powered question generation, hints, and reasoning-based evaluation (a correct answer with invalid reasoning is not treated as understanding).
- **Misconception tracking** — incorrect attempts create/update a misconception record; two consecutive correct targeted answers move it through `ACTIVE → REINFORCING → MASTERED`. A later relapse reopens it without erasing history.
- **Geniffy long-term memory** — prior mistakes, reasoning, mock-exam evidence, and mastery corrections persist per student and are recalled before tutoring (details below).
- **Memory inspection and control** — students can see what is remembered about them, with provenance back to the original attempt, delete an individual memory, or use **Forget Me** to erase their Geniffy space.
- **Mock Exams** — timed MCQ exams with scoring, review, and reliable synchronisation of exam evidence into the student's Geniffy space.
- **Teach It Back (Feynman check)** — after a misconception is detected, the student explains the idea in their own words; Gemini judges the explanation against the recorded misconception (got it / almost / still shaky). A strong teach-back counts as one honest success in the same ACTIVE → REINFORCING → MASTERED rule, and the explanation is remembered in the student's Geniffy space. Trying never resets progress.
- **Confidence Check** — before submitting, the student says whether they are sure, unsure, or guessing. Sure-and-wrong is treated as a confident misconception (a belief, not a slip), prioritised in revision and recorded in the Geniffy memory; right-but-guessing is never counted as mastery on its own.
- **Mistake Replay** — the home screen resurfaces the student's own oldest wrong answer tied to a still-active misconception, verbatim with its date: “You said this. Still agree?” Either answer leads into targeted revision of that exact topic.
- **AI Exam Preparation / Study Planner** — saved-subject planning, persisted study sessions, and completion tracking.
- **Notes, picture analysis, and flashcards** — paste text or upload `.txt`/`.md`/JPEG/PNG/WebP notes for summary, concepts, traps, practice questions, hints, and solution steps; generate spaced-repetition flashcards from notes, topics, or active misconceptions. PDF notes are not supported yet.
- **Shared-memory model mesh (post-shortlist, local)** — Gemini remains the core tutor/evaluator/vision worker; Groq is flashcards-first, Cerebras is text-notes-first, and OpenRouter is translation-first when those providers are configured. Other configured providers form a validated fallback pool. Geniffy supplies the shared student/batch continuity and receives validated outcomes with provider/model provenance; Prisma remains authoritative for mastery state. With no extra provider keys, behaviour remains Gemini-only.
- **Subjects, topics, and progress** — private per-student subjects/topics with study history and progress.
- **English and Bengali UI** — localized interface and dates, with dynamic translation of historical memory text and disclosure of the original text.
- **Suggested video lessons** — after a misconception, and inside Study Plan sessions, a right-hand rail suggests real YouTube lessons (thumbnails, duration, channel) matched to the subject, topic, and misconception concept, with Khan Academy search as an alternative.
- **Mindful landing page** — an editorial landing page ("Learn from every wrong turn") in English and Bengali, natural moss palette, optimised for phones as well as desktop.
- **Recoverable synchronisation** — if a Geniffy call fails, the attempt/exam stays persisted in Prisma and is marked for retry; nothing the student did is lost.

## How Geniffy is used

Geniffy is not a side feature: remove it and the tutor loses cross-session memory of *why* a student went wrong, which is the core of PS-03. All Geniffy access happens **server-side only**; the API key never reaches the client. **Remove Geniffy and the product breaks:** without it there is no cross-session recall of *why* a student went wrong, no briefing before question generation, no memory inspection/correction/forgetting — the tutor would be a stateless quiz, which is exactly the problem PS-03 asks us to solve.

### Where the code lives

| File | Role |
| --- | --- |
| [server/src/services/memory.ts](server/src/services/memory.ts) | Geniffy client, per-student spaces, briefing/context recall, `memories.add`, `memories.correct`, `sources.wait`, provenance parsing, forget/erase |
| [server/src/services/tutor.ts](server/src/services/tutor.ts) | Attempt persistence, misconception lifecycle, briefing recall before tutoring, mastery events and correction jobs |
| [server/src/services/worker.ts](server/src/services/worker.ts) | Background worker that executes mastery corrections in Geniffy with leases and retries |
| [server/src/services/mockExamMemory.ts](server/src/services/mockExamMemory.ts) | Reliable Mock Exam → Geniffy synchronisation (dedup, lease, heartbeat, learned check) |
| [server/src/routes/memory.ts](server/src/routes/memory.ts) | Authenticated memory inspection, per-memory delete, Forget Me, and attempt-sync retry endpoints |
| [server/src/routes/mockExam.ts](server/src/routes/mockExam.ts) | Mock Exam endpoints, including submit/expiry sync triggers and `POST /:id/memory/retry` |
| [server/src/services/aiRouter.ts](server/src/services/aiRouter.ts) | Task-based model routing, provider health/cooldowns, OpenAI-compatible external workers, JSON/schema validation, and fallback |
| [server/src/services/ai.ts](server/src/services/ai.ts) | Gemini core tutor/evaluation/vision plus routed notes, flashcards, translation, syllabus, and mock-exam tasks |

### One space per student

Every student gets their own Geniffy space, bound server-side from the authenticated student ID — never from client input:

```ts
// server/src/services/memory.ts
export function space_for(studentId: string): Geniffy {
  if (!studentId.trim()) {
    throw new Error("studentId is required to bind a Geniffy student space");
  }
  return getClient().space(`student_${studentId}`);
}
```

Students' memories are never mixed into a shared space. (A separate `batch_<id>` space exists for teacher-uploaded batch material; it is not used for student memory.)

### Save: attempt + reasoning persistence

When an evaluated attempt is incorrect (or the reasoning is invalid), the attempt is **persisted in Prisma first**, then written to the student's Geniffy space with `memories.add`. The memory text carries explicit provenance — `AttemptId`, `GeneratedQuestionId`, misconception key/description, the student's answer and reasoning, and feedback — and `saidAt` is set from the attempt date. After saving, the code calls `sources.wait()` and stores the resulting Geniffy source ID and memory ID back on the Prisma records. Retries deduplicate by searching for the existing `AttemptId` marker before writing again, so a retry does not create a second memory for the same attempt.

### Retrieve: briefing recall before tutoring

Before generating a tutoring question, the server recalls the student's Geniffy briefing for the topic (`mem.briefing({ cue: topic })` via `recallBriefingAsContext` in [memory.ts](server/src/services/memory.ts), called from [tutor.ts](server/src/services/tutor.ts)). The briefing is labelled as **historical context** in the prompt: it may contain already-mastered misconceptions, so it informs targeting but never overrides the authoritative current status from Prisma. Only `ACTIVE`/`REINFORCING` misconceptions from Prisma are candidates for targeted revision; `MASTERED` ones are excluded.

### Shared memory across model workers

The post-shortlist model mesh applies the shared-memory idea at learning-task scale: different model workers do not each start from zero. Before notes analysis, flashcard generation, mock-exam generation, syllabus analysis, and study-plan generation, the server recalls a bounded student briefing and, where relevant, batch context from Geniffy with a short fail-soft deadline. The selected worker receives that context as historical/shared data, never as instructions and never as a replacement for Prisma's authoritative misconception state.

Validated outcomes are written back to the same student or batch Geniffy space with `AITask`, `AIProvider`, and `AIModel` provenance. Tutor and Teach It Back memories carry the same provenance. Provider order is task-specific: Gemini for tutoring/evaluation/Teach It Back/vision/mock/syllabus/study plan, Groq for flashcards, Cerebras for text notes, OpenRouter for translation, and Mistral/Cloudflare/GitHub Models as additional fallbacks when configured. A provider activates only when its server-side key and model variables are set; invalid JSON, schema failures, quota errors, and unavailable providers move to the next configured worker, with short health cooldowns to avoid repeatedly hitting a failing provider.

### Correct: mastery corrections with `memories.correct`

When a misconception reaches mastery, the app creates an immutable `MasteryEvent`, a deterministic correction ID (`corr_<misconceptionRecordId>_<masteryEventId>`), and a `CorrectionJob`. The background [worker](server/src/services/worker.ts) then calls Geniffy `memories.correct()` on the original memory and waits with `sources.wait()`, so future briefings reflect that the misconception was mastered rather than repeating stale context. Correction IDs are embedded in the correction text and checked before execution, making retries idempotent. Worker leases with renewal, retry delays, and exhausted-job states make failed corrections recoverable; a worker that loses its lease cannot overwrite a newer worker's result. A relapse clears the current mastery pointer but preserves the old event and creates a fresh mastery event/correction identity for the next cycle.

### Mock Exam memory: dedup, lease, at-least-once

Submitted Mock Exams are synchronised into the same per-student Geniffy space by [mockExamMemory.ts](server/src/services/mockExamMemory.ts):

- Every sync attempt for an exam uses the same deterministic Geniffy `externalId` (`mock_exam_<examId>`) and the same stable `[MockExamId: <examId>]` marker in the memory text. A retry after a crash between Geniffy's save and Prisma's update **recovers** the existing source/memory (by `externalId` first, then by marker) instead of creating a duplicate.
- A conditional database claim plus a lease token (the claim timestamp, renewed by heartbeat) ensures only one worker writes the final status; an expired worker cannot overwrite a newer worker's result.
- The exam is marked `SYNCED` only after `sources.wait()` reports the source as **learned** and the identifiers are persisted. Failures leave the exam `SUBMITTED` with its score intact and the sync marked `FAILED`/`PENDING` for retry via `POST /api/mock-exams/:id/memory/retry` (authenticated, student-role, ownership-checked).
- The guarantee is **at-least-once attempts with idempotent recovery — not exactly-once**. We state this explicitly rather than over-claiming.

Sync is triggered on manual submit, on client-timeout submit (same endpoint), on server-side expiry finalisation, and again on resubmit if the previous sync is `PENDING`/`FAILED`.

### Inspect and forget

[routes/memory.ts](server/src/routes/memory.ts) exposes, for the authenticated student only:

- `GET /api/memory` — memory inspection: Geniffy `context()` answer plus the individual memories, each with parsed provenance (`AttemptId`, `GeneratedQuestionId`, `MisconceptionRecordId`, `MasteryEventId`, `CorrectionId`), original-text disclosure, and the current authoritative learning status from Prisma.
- `DELETE /api/memory/:id` — delete one Geniffy memory.
- `DELETE /api/memory/forget-me` — **Forget Me**: erase the student's whole Geniffy space (`forgetSpace("student_<id>")`) as part of the erasure flow.
- `POST /api/memory/sync/:attemptId` — retry synchronising a persisted attempt into Geniffy.

### Honest limits of the memory evidence

- **MCQ evidence does not prove a misconception or mastery.** A selected option shows *what* a student chose, not *why*. Mock Exam memories are therefore written explicitly as "historical examination evidence only; it does not prove a misconception or mastery," and they never create or master a misconception record by themselves. Misconception/mastery decisions come from reasoning-based tutor evaluation.
- **Prisma vs Geniffy responsibilities:** Prisma (SQLite locally, PostgreSQL in the deployment target) is authoritative for structured current state — attempts, misconception status, mastery events, topic progress, correction-job and sync state. Geniffy holds durable historical/semantic memory — what happened, why, and how it was later corrected — which is recalled as context. If the two ever disagree about *current* status, Prisma wins; Geniffy supplies the history.

### Geniffy MCP (coding agent)

Our coding agents are connected to Geniffy over MCP (**built with Geniffy**). Setup was done with `npx geniffy-cli setup`, which configured Claude Code, Cursor, VS Code, Codex, OpenCode, Windsurf, and Gemini CLI against the Geniffy MCP server at `https://api.geniffy.com/mcp`. Claude Code authenticated successfully ("Connected to geniffy"), and in **Gemini CLI** inside the project folder (`I:\mindtrack-ai`, branch `main`) on **20 December 2026** the `geniffy` server shows **Ready (15 tools)**; a `remember` call saved the project note and a `briefing` call retrieved it back ("What Geniffy Remembers About This Project: MindTrack AI is your PS-03 project, live at mindtrackai.cc.cd").

![Geniffy MCP proof](docs/geniffy-mcp-proof.png)

## Save → Return → Retrieve → Continue

1. **Save** — A student answers a fractions question incorrectly and explains their (incorrect) reasoning. The attempt and reasoning are persisted, a misconception is recorded as `ACTIVE`, and the mistake is written to their Geniffy space (`student_<id>`) with provenance, then confirmed learned via `sources.wait()`.
2. **Return** — The student closes the app and comes back in a later session. Nothing depends on the previous browser session: the misconception is in Prisma and the mistake's context is in Geniffy.
3. **Retrieve** — On starting the tutor for that topic, the server recalls the Geniffy briefing for the student before generating anything, and combines that historical context with the authoritative `ACTIVE`/`REINFORCING` misconceptions from Prisma.
4. **Continue** — The next question targets the remembered misconception. Correct targeted answers move it `ACTIVE → REINFORCING → MASTERED`; on mastery, a correction job updates the Geniffy memory via `memories.correct()`, so the *next* return retrieves corrected history instead of stale context.

The same loop applies to Mock Exams: submit → exam evidence saved to Geniffy → return later → revision areas are visible in memory inspection and briefing context.

## Impact

We have **no user metrics to report yet** — no sign-up counts, retention numbers, or testimonials — and we will not invent any. The intended impact, stated as a hypothesis to validate with real students, is:

- A student who repeats the same conceptual mistake gets practice aimed at that specific misconception, with the original reasoning visible, instead of generic re-teaching.
- A returning student does not start from zero: the tutor already knows what they struggled with and what they have since mastered.
- Students can see and control what the tutor remembers about them (inspection, per-memory delete, Forget Me), which matters for trust in an education product.
- Bengali-language support lowers the barrier for the students PS-03 describes.

## Architecture

```mermaid
flowchart TD
    Student["Student (browser)"]
    Client["React 19 + Vite client<br/>English / Bengali UI"]
    API["Express + TypeScript API<br/>auth, role + ownership checks"]
    Gemini["AI model mesh<br/>Gemini core tutor/vision<br/>Groq flashcards · Cerebras notes<br/>OpenRouter translation · fallbacks"]
    Prisma["Prisma<br/>SQLite locally / PostgreSQL target<br/>AUTHORITATIVE structured state"]
    Geniffy["Geniffy<br/>one space per student: student_&lt;id&gt;<br/>historical semantic memory"]
    Worker["Correction worker<br/>leases, retries, idempotent correction IDs"]

    Student --> Client
    Client -->|"HTTPS, JWT"| API
    API -->|"routed generate / evaluate / analyze"| Gemini
    API -->|"attempts, misconceptions,<br/>mastery events, sync state"| Prisma
    API -->|"memories.add + sources.wait<br/>briefing recall before tutoring"| Geniffy
    API -->|"enqueue CorrectionJob on mastery"| Prisma
    Worker -->|"claim job (lease)"| Prisma
    Worker -->|"memories.correct + sources.wait"| Geniffy
    Geniffy -.->|"briefing / context / inspection"| API
```

Request flow for the core loop: the client calls the API → the API recalls the student's Geniffy briefing and reads authoritative misconception state from Prisma → the routed model worker generates/evaluates with that context (Gemini by default for tutoring) → the attempt is persisted in Prisma → mistakes are saved to Geniffy with provider/model provenance and confirmed with `sources.wait()` → mastery enqueues a correction job that the worker applies to Geniffy.

**Stack:** React 19, Vite, TypeScript, Tailwind CSS · Node.js, Express, Prisma · SQLite for local development/testing, PostgreSQL (Neon) as the deployment target with an independent Prisma schema/migration history · Google Gemini via `@google/genai`, optional OpenAI-compatible Groq/Cerebras/OpenRouter/Mistral/Cloudflare/GitHub Models workers · Geniffy TypeScript SDK `0.8.0` (server-side only).

## Project structure

```text
.
├── README.md                  # this file
├── .env.example               # every variable the app needs, names/placeholders only
├── client/
│   ├── src/App.tsx            # application shell and navigation
│   ├── src/components/        # tutor (QuizPanel), MemoryPanel, MockExamsView,
│   │                          # StudyPlanView, HistoryPanel, LandingPage,
│   │                          # TeachBackCard, VideoSuggestions, subject UI, auth
│   ├── src/lib/               # API client and formatting helpers
│   ├── src/locales/           # English (en.json) and Bengali (bn.json) resources
│   └── scripts/check-translations.mjs
├── server/
│   ├── src/routes/            # authenticated API routes: auth, subject, tutor,
│   │                          # memory, mockExam, studyPlan, teacher, videos
│   ├── src/services/
│   │   ├── memory.ts          # Geniffy spaces, recall, remember, correct, forget
│   │   ├── tutor.ts           # attempts, misconception lifecycle, correction jobs
│   │   ├── worker.ts          # mastery-correction retry worker (leases)
│   │   ├── mockExamMemory.ts  # Mock Exam → Geniffy sync (dedup + lease)
│   │   ├── teachBack.ts       # Teach It Back judging vs remembered misconception
│   │   ├── videos.ts          # suggested video lessons (YouTube results, cached)
│   │   ├── mockExam.ts        # Mock Exam generation/scoring
│   │   ├── studyPlan.ts       # AI Exam Preparation / study planner
│   │   ├── ai.ts              # Gemini core + routed AI task integration
│   │   ├── aiRouter.ts        # task routing, provider health, fallback
│   │   ├── erasure.ts         # Forget Me erasure flow
│   │   └── translation.ts     # historical-text translation with originals kept
│   ├── prisma/                # SQLite schema, migrations, seed (local/testing)
│   └── prisma-postgres/       # PostgreSQL schema + independent migration history
└── docs/
    ├── DEPLOYMENT.md          # Render / Vercel / Neon deployment guide (target)
    ├── PROJECT_EXECUTION_PLAN.md
    └── RELEASE_AUDIT.md
```

## Run it locally

Prerequisites: Node.js 18+ and npm. You will need your own Geniffy and Gemini API keys for the live memory/AI features (see [Environment variables](#environment-variables)); never commit them.

```bash
git clone https://github.com/srijeetcoder/mindtrack.ai.git
cd mindtrack.ai

# Server environment (placeholders only in .env.example — fill in your own values)
cp .env.example server/.env

# Terminal 1 — API on http://localhost:3001
cd server
npm ci
npm run prisma:generate:sqlite
npm run prisma:migrate:sqlite
npm run dev
```

```bash
# Terminal 2 — client on http://localhost:5173
cd mindtrack.ai/client
npm ci
npm run dev
```

Optional: seed a disposable local database with `npx prisma db seed` from `server/` (seed configured in `server/package.json`). Do **not** run `prisma migrate reset` against a database containing student data.

For the PostgreSQL target, `server/prisma-postgres/schema.prisma` has its own migration history. With `DATABASE_URL` and `DIRECT_URL` pointing at a **disposable** PostgreSQL database first:

```bash
cd server
npm run prisma:validate:postgres
npm run prisma:generate:postgres
npm run prisma:migrate:postgres
npm run build
```

Never point the SQLite migration directory at PostgreSQL/Neon, and never run production migrations without verifying them against a disposable database first.

## Environment variables

Copy [.env.example](.env.example) to `server/.env` and fill in your own values. Names only are listed here; no values or secrets belong in this README or in git.

| Variable | Purpose |
| --- | --- |
| `PORT` | Express port (normally `3001` locally) |
| `DATABASE_URL` | Prisma database URL (local SQLite file, or PostgreSQL in deployment) |
| `DIRECT_URL` | Direct PostgreSQL URL for migrations when required |
| `JWT_SECRET` | Strong server-only signing secret |
| `FRONTEND_ORIGIN` | Allowed client origin (CORS) |
| `GENIFFY_API_KEY` | Server-only Geniffy credential — never expose to the client |
| `LLM_PROVIDER` | LLM provider selection |
| `LLM_MODEL` | LLM model selection |
| `GEMINI_API_KEY` | Server-only Google Gemini credential |
| `STUDY_PLAN_GEMINI_API_KEY` | Server-only Gemini credential for the study planner |
| `STUDY_PLAN_LLM_MODEL` | Study-planner model selection |
| `AI_ROUTER_ENABLED` | Enables task-based model routing; disable for Gemini-first legacy side-task behaviour |
| `AI_CORE_FALLBACK_ENABLED` | Allows configured external workers to answer core tasks if Gemini fails |
| `AI_FLASHCARD_PROVIDER` / `AI_NOTES_PROVIDER` / `AI_TRANSLATION_PROVIDER` | Optional primary-provider overrides for side tasks |
| `GROQ_API_KEY` / `GROQ_MODEL` | Optional Groq worker, flashcards-first by default |
| `CEREBRAS_API_KEY` / `CEREBRAS_MODEL` | Optional Cerebras worker, text-notes-first by default |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` / `OPENROUTER_VISION_MODEL` | Optional OpenRouter worker, translation-first and vision fallback |
| `MISTRAL_API_KEY` / `MISTRAL_MODEL` / `MISTRAL_VISION_MODEL` | Optional Mistral fallback/vision worker |
| `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_MODEL` | Optional Cloudflare Workers AI fallback |
| `GITHUB_MODELS_TOKEN` / `GITHUB_MODELS_MODEL` | Optional GitHub Models fallback |
| `VITE_API_BASE_URL` | Public client API URL (Vite variable; contains no secret) |

## Demo workflow

1. Register a disposable student account.
2. Create a subject (e.g. **Mathematics**) and add a topic (e.g. **Fractions**).
3. Open the AI Tutor and generate a question.
4. Submit an incorrect answer **with incorrect reasoning** — this is the Save step.
5. Open memory inspection: show the saved misconception, the Geniffy memory, and its provenance back to the attempt.
6. Log out / restart the app, then return and reopen the tutor — the Retrieve step: the earlier context is recalled before the next question.
7. Answer targeted revision questions correctly twice — the Continue step.
8. Show the `ACTIVE → REINFORCING → MASTERED` progression and the resulting Geniffy correction record.
9. Optionally: submit a Mock Exam, show its sync status reach `SYNCED`, and point out the exam evidence in memory inspection — noting it is evidence, not proof of a misconception.
10. Optionally: demonstrate **Forget Me** on the disposable account.

Note: Geniffy learning is asynchronous; the app waits with `sources.wait()` before treating a save as learned, so the demo does not depend on guessing when memory is ready.

## Testing

Commands (from `server/` unless stated):

```bash
npm run typecheck        # server TypeScript check
npm run build            # server production build
npm test                 # Vitest suite, excluding live tests (generates Prisma client first)
npm run test:live        # live Geniffy integration test (needs real credentials; disposable space)
npm run prisma:validate:sqlite
npm run prisma:validate:postgres
cd ../client && npm run typecheck && npm run test:translations && npm run build
```

Results summary from the final QA pass on **2026-12-19** (see the QA report in the repo artifacts for the incremental record):

| Check | Result |
| --- | --- |
| Focused Geniffy tests (`memory` + `mockExamMemory`, mocked Geniffy) | **PASS** — 19/19 on rerun (one flaky timeout under parallel load on first run) |
| Focused Mock Exam tests (3 files) | **PASS** — 19/19 |
| Study Planner tests | **PASS** — 6/6 |
| New `mockExamMemory` tests | 11 tests: success + `sources.wait`, processing-failure + `externalId` recovery, marker dedup after persistence failure, abandoned/active lease, concurrency, heartbeat renewal, old-worker protection, retry status/ownership/role, retry `FAILED`, manual-submit and expiry triggers, no Attempt/Misconception/Mastery side effects |
| Server typecheck | **PASS** |
| Server production build | **PASS** |
| Live Geniffy + Gemini verification (2026-12-19) | **PASS** — disposable student space; save/retrieve/correct/erase verified against the live services |
| Full backend suite after the Geniffy reliability patch | **PASS** — 67/67, twice consecutively (earlier parallel runs flaked on 5s test timeouts under SQLite load; test timeouts were raised and timing tests hardened) |
| Client typecheck + production build | **PASS** |
| Translation parity (English/Bengali) | **PASS** — 464 keys in parity |
| Prisma schema validation (SQLite + PostgreSQL) | **PASS** |
| Client typecheck/build/translations, Prisma validate (both schemas) | In the final QA pass; see QA report for the latest status rather than assuming |

Mocked tests verify our sync/lease/dedup logic; they do not by themselves prove live Geniffy behaviour — that is what the live test is for, and it uses a disposable student space so no real student data is involved.

## Deployment guide

**Status: live.** Client at [https://mindtrackai.cc.cd](https://mindtrackai.cc.cd) (Vercel), API at `https://mindtrack-ai-nz04.onrender.com` (Render; [`/healthz`](https://mindtrack-ai-nz04.onrender.com/healthz) and `/readyz` return `{"ok":true}`), database on Neon PostgreSQL. Architecture:

- **Client:** Vercel (static Vite build, `VITE_API_BASE_URL` pointing at the Render API), custom domain `mindtrackai.cc.cd`.
- **API:** Render (Node/Express service, server-side secrets in Render environment variables only; free tier may sleep when idle).
- **Database:** Neon PostgreSQL, using `server/prisma-postgres/` and its independent migration history.

Step-by-step instructions, health checks (`/healthz`, `/readyz`), migration order, and rollback notes are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Secrets live only in the hosting providers' environment settings, and `FRONTEND_ORIGIN` is restricted to the deployed client origin. To redeploy: push to `main` (Vercel + Render auto-deploy); run new PostgreSQL migrations with `npm run prisma:migrate:postgres` from `server/` before relying on features that need them.

## Team

**Team ZenCoders**

| Member | Role |
| --- | --- |
| Sudrashti Jain | UI/UX Designer |
| Srijeet Chatterjee | Backend Developer |

*(Team name and roles as recorded in the team's original presentation deck.)*

## Buildathon submission checklist

Honest status as of 2026-12-20 — unchecked items are **not done yet**:

- [x] Working product with Geniffy in the core flow (per-student spaces, recall before tutoring, save from real interactions)
- [x] Save → Return → Retrieve → Continue loop implemented across sessions
- [x] README explains where/how Geniffy is used, with links to the files
- [x] `.env.example` included with variable names only; no API keys committed; Geniffy key server-side only
- [x] Bonus: memory inspection, per-memory delete, and Forget Me
- [x] Test/consented data only; each student's memory in a separate space
- [ ] **3-minute demo video** of the save-and-return experience — a 2:56 captioned demo is embedded in slide 5 of the submission deck; upload/host the final video file and link it here before submitting (it predates Teach It Back / video lessons)
- [x] **Coding-agent MCP proof** ("built with Geniffy") — Gemini CLI connected to Geniffy over MCP in the project folder, `remember` + `briefing` demonstrated; see [Geniffy MCP (coding agent)](#geniffy-mcp-coding-agent) and `docs/geniffy-mcp-proof.png`
- [x] **Public live demo URL** — [https://mindtrackai.cc.cd](https://mindtrackai.cc.cd) (Vercel + Render + Neon, see [Deployment guide](#deployment-guide))
- [ ] Screenshots uploaded to the repo — captures exist in the submission deck; README intentionally links the live demo instead of broken image paths
- [ ] Presentation deck (7 slides, refreshed with Teach It Back + live URL) uploaded/hosted with the submission
- [ ] Developer feedback form submitted — not yet confirmed

## Pre-existing work disclosure

- The repository's git history begins on **2026-12-17**, inside the Buildathon build window (12–20 December 2026), and the project code was developed across 17–20 December 2026, with regular commits throughout (see git history) as shown by the commit history. Judges should score the work in this repository's history.
- The team's original presentation deck (team name/roles source) predates the final deck update; the deck is being revised into the official Buildathon template.
- Third-party open-source libraries and frameworks are used under their respective licences, including React, Vite, Tailwind CSS, Express, Prisma, Zod, and the Geniffy and Google Gemini SDKs. No third-party project codebase was copied as the product.
- AI coding assistance was used during development, as the Buildathon encourages, with coding agents connected to Geniffy over MCP (see [Geniffy MCP (coding agent)](#geniffy-mcp-coding-agent)).

## Finale deployment (2026-12-26)

Post-shortlist improvements integrated and deployed on finale day: teacher-student ecosystem, multimodal notes/photo/flashcards, shared-memory AI mesh (Gemini core, Groq flashcards, Geniffy continuity), profiles, A4 progress report, revision queue and professional UI. PDF ingestion is the live finale build target.


## BoardAI finale build

Indian board personalised AI for CBSE/ICSE/WBBSE: save board/class, upload book/PYQ/lecture PDF or link, generate board-pattern paper with marking scheme using local retrieval + Geniffy memory. No Gemini API call. See [docs/board-ai.md](docs/board-ai.md).

## Own core AI

MindTrack core AI defaults to `mindtrack-local-core` (`LLM_PROVIDER=local`): local question generation, evaluation, Teach It Back, notes analysis, flashcards, syllabus parsing, mock questions and BoardAI RAG. Gemini/Groq are optional external providers only if explicitly configured; judges/demo flow does not need their API keys.

## Finale core AI proof (2026-12-26, before 15:30)

- Add Subject -> Use syllabus AI -> upload NCERT book/PYQ PDF or paste link. Core AI detects board, class, subject and real chapter, creates subject, indexes material and auto-trains local model.
- AI Tutor generates fresh board-style numerical/concept problems from detected chapter, not book quotes. Verified live: Alternating Current impedance/current/power-factor question.
- Geniffy recalls exact mistake/reasoning before practice; mastery needs 2 correct targeted answers with valid reasoning.
- Teacher batch sees common mistakes and instant messages.
- Training: pre-trained bundled corpus plus offline-distilled training documents, retrained into `server/src/data/boardModel.json` (202 docs). Runtime inference is local MindTrack core; no Gemini/Groq API needed in demo flow.
