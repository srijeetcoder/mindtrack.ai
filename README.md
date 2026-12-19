# MindTrack AI

MindTrack AI is an adaptive tutor that helps a student **save a mistake, return to it later, retrieve the context, and continue with targeted practice**. It turns incorrect answers and reasoning into a persistent learning loop instead of treating every question as an isolated chat.

## What it does

- Private subjects and topics with progress and study history
- Gemini-powered question generation, hints, and reasoning-based evaluation
- Misconception detection and targeted revision
- Two consecutive correct targeted answers move a misconception through `ACTIVE → REINFORCING → MASTERED`
- Geniffy long-term memory for prior mistakes, context, and mastery corrections
- English and Bengali UI with localized dates and dynamic historical translation
- Progress, provenance, synchronization status, and original-text disclosure
- AI Exam Preparation Center with saved-subject planning, persisted study sessions, and completion tracking
- Recoverable memory synchronization and idempotent correction jobs

## Architecture

```text
Student
  → React/Vite client
  → Express API
  → Gemini question generation and evaluation
  → Prisma persistence (SQLite locally, PostgreSQL in deployment)
  → Geniffy student-isolated memory
  → later context retrieval
  → targeted revision
```

Prisma is authoritative for the current learning state: attempts, misconception status, mastery events, topic progress, and correction-job state. Geniffy supplies durable semantic memory and historical context. A failed Geniffy call never removes the persisted attempt; the attempt remains marked for synchronization retry.

## Geniffy integration

The implementation is in:

- `server/src/services/memory.ts`
- `server/src/services/tutor.ts`
- `server/src/services/worker.ts`
- `server/src/services/studyPlan.ts`

Each student is bound to a separate Geniffy space with `space_for(studentId)`. An incorrect evaluated attempt is persisted first, then written to that space with explicit `AttemptId`, `GeneratedQuestionId`, misconception, and answer/reasoning provenance. The memory payload includes `saidAt` from the attempt date. The resulting Geniffy source ID and memory ID are stored on the Prisma attempt and misconception records.

Tutor startup retrieves the student's Geniffy briefing/context and combines it with the authoritative Prisma misconception state. Historical context can influence which misconception is targeted, but it cannot override the current SQLite/PostgreSQL status. The Bengali display layer translates retrieved historical text without changing the original stored content and exposes the original when needed.

When a misconception reaches mastery, the application creates an immutable `MasteryEvent`, a deterministic correction ID, and a `CorrectionJob`. The worker uses Geniffy `memories.correct()` to update the related memory. Correction IDs are embedded and checked before execution, so retries are idempotent. Worker leases, retry delays, and exhausted-job states make failed synchronization recoverable. A relapse clears the current mastery pointer but preserves the old event and creates a fresh mastery event and correction identity for the next cycle.

## Technology

- React 19, Vite, TypeScript, Tailwind CSS
- Node.js, Express, Prisma
- SQLite for local development/testing; PostgreSQL/Neon deployment target with an independent Prisma schema and migration history
- Google Gemini via `@google/genai`
- Geniffy `0.8.0`

## Local development

```powershell
git clone https://github.com/srijeetcoder/mindtrack.ai.git
cd mindtrack.ai

Copy-Item .env.example server/.env

cd server
npm ci
npm run prisma:generate:sqlite
npm run prisma:migrate:sqlite
npm run dev
```

In another terminal:

```powershell
cd mindtrack.ai\client
npm ci
npm run dev
```

The API defaults to `http://localhost:3001` and the Vite client to `http://localhost:5173`.

For a disposable seeded database, use the Prisma seed configured in `server/package.json`:

```powershell
cd server
npx prisma db seed
```

Do not use `prisma migrate reset` against a database containing student data.

Production uses `server/prisma-postgres/schema.prisma` and its independent
`server/prisma-postgres/migrations/` directory. With Neon `DATABASE_URL` and
`DIRECT_URL` set, validate, generate, and deploy that history:

```powershell
npm run prisma:validate:postgres
npm run prisma:generate:postgres
npm run prisma:migrate:postgres
npm run build
```

Run this migration command against a disposable PostgreSQL database before
the first production deployment, and again only when a new PostgreSQL
migration is committed. Never point the SQLite migration directory at Neon.

## Environment variables

Copy `.env.example` to `server/.env`. It contains placeholders only.

| Variable | Purpose |
| --- | --- |
| `PORT` | Express port, normally `3001` locally |
| `DATABASE_URL` | Prisma database URL, `file:./dev.db` locally |
| `DIRECT_URL` | Direct PostgreSQL URL for migrations when required |
| `JWT_SECRET` | Strong server-only signing secret |
| `FRONTEND_ORIGIN` | Allowed client origin |
| `GEMINI_API_KEY` | Server-only Google Gemini credential |
| `LLM_PROVIDER` / `LLM_MODEL` | Provider and model selection |
| `GENIFFY_API_KEY` | Server-only Geniffy credential |
| `VITE_API_BASE_URL` | Public client API URL; contains no secret |

Never commit `.env`, database files, backups, or API keys.

## Demo workflow

1. Register a disposable student.
2. Create **Mathematics** and add **Fractions**.
3. Open AI Tutor and generate a question.
4. Submit an incorrect answer with incorrect reasoning.
5. Inspect the saved misconception and Geniffy memory.
6. Return to the tutor and retrieve the earlier context.
7. Answer targeted revision questions correctly twice.
8. Show the `ACTIVE → REINFORCING → MASTERED` progression and correction record.

## Project structure

```text
client/
  src/App.tsx                 application shell and navigation
  src/components/             tutor, history, memory, and subject UI
  src/locales/                English and Bengali resources
  scripts/check-translations.mjs
server/
  src/routes/                 authenticated API routes
  src/services/ai.ts          Gemini question/evaluation integration
  src/services/tutor.ts       attempts, mastery, and correction orchestration
  src/services/memory.ts      Geniffy spaces, recall, remember, and provenance
  src/services/worker.ts      correction retry worker
  prisma/schema.prisma        authoritative data model
  prisma/migrations/          schema history
docs/
  PROJECT_EXECUTION_PLAN.md   implementation and verification record
  DEPLOYMENT.md               Vercel, Render, and Neon deployment notes
```

## Verification

Latest release audit results:

- Server typecheck: **PASS**
- Server production build: **PASS**
- Server Vitest suite: **PASS**, 42 tests across 6 files
- Live Geniffy integration test: **PASS**, disposable student space, save/retrieve/correct/erase
- Prisma validation: **PASS**
- Prisma migration status: **PASS**, 11 migrations up to date
- Client typecheck: **PASS**
- Translation completeness: **PASS**, 393 keys in parity and 306 used keys verified
- Client production build: **PASS**, 1,625 modules
- `/healthz` and `/readyz`: **PASS** locally
- Browser and responsive acceptance evidence: recorded in `docs/PROJECT_EXECUTION_PLAN.md`

PostgreSQL/Neon deployment verification and hosted Vercel/Render smoke tests remain external release gates. Live Gemini question-generation acceptance requires valid server credentials and a disposable student account.

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the Render API, Vercel client, Neon PostgreSQL, migration, health-check, and rollback instructions. See [docs/PROJECT_EXECUTION_PLAN.md](docs/PROJECT_EXECUTION_PLAN.md) for the detailed audit history.
