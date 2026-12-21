# MindTrack AI deployment

Target topology:

- Vercel serves `client/`.
- Render runs `server/` as a long-running Node.js web service.
- Neon provides PostgreSQL.

## Prisma provider split

SQLite remains the local development and test provider:

- Schema: `server/prisma/schema.prisma`
- Migrations: `server/prisma/migrations/`
- Generation: `npm run prisma:generate:sqlite`
- Migration: `npm run prisma:migrate:sqlite`

Production PostgreSQL is deliberately independent:

- Schema: `server/prisma-postgres/schema.prisma`
- Migrations: `server/prisma-postgres/migrations/`
- Generation: `npm run prisma:generate:postgres`
- Validation: `npm run prisma:validate:postgres`
- Migration: `npm run prisma:migrate:postgres`

The PostgreSQL directory contains a newly generated initial migration from
the complete current schema. It is not translated SQLite migration SQL.
Keep both schemas synchronized whenever the data model changes.

## Neon

Create a disposable PostgreSQL database first and keep two URLs:

- `DATABASE_URL`: pooled runtime URL.
- `DIRECT_URL`: direct URL used for Prisma migrations.

The current local SQLite database is not reused as a production database.
Run the independent PostgreSQL history against the disposable database before
production:

```powershell
cd server
$env:DATABASE_URL="<neon pooled url>"
$env:DIRECT_URL="<neon direct url>"
npm run prisma:validate:postgres
npm run prisma:generate:postgres
npm run prisma:migrate:postgres
```

Do not run SQLite migration SQL manually against PostgreSQL and never use
`prisma migrate reset` against a database containing student data. Run the
PostgreSQL migration command as a controlled release step before traffic is
sent to a changed schema.

## Render

Create a Node.js Web Service with root directory `server`.

- Build command: `npm ci --include=dev && npm run prisma:generate:postgres && npm run build`
- Start command: `node dist/index.js`
- Health check path: `/healthz`
- Bind address: Express listens on the platform `PORT`.

Set `NODE_ENV=production`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `STUDY_PLAN_GEMINI_API_KEY`, `STUDY_PLAN_LLM_MODEL`, `GENIFFY_API_KEY`, `LLM_PROVIDER=gemini`, `LLM_MODEL`, and `FRONTEND_ORIGIN`. `STUDY_PLAN_GEMINI_API_KEY` is a separate server-only key and must never be a `VITE_` variable.

The study planner uses `POST /api/study-plans/generate`. The server verifies
subject ownership, validates the future exam date and topics, asks Gemini for
structured JSON, validates every session and persists the plan and sessions.
Session completion is updated through the authenticated session PATCH endpoint.

Run migrations as a controlled release step with `npx prisma migrate deploy` before traffic is sent to a schema that changed. Do not put secrets in the repository or in client variables.

## Vercel

Create a separate project with root directory `client`.

- Install/build: `npm ci && npm run build`
- Output directory: `dist`
- Public variable: `VITE_API_BASE_URL=https://<render-service-domain>`

Configure SPA fallback if deploying client-side routes in the future. `VITE_` values are public and must never contain secrets.

## Smoke tests

```powershell
curl https://<render-service-domain>/healthz
curl https://<render-service-domain>/readyz
```

Then verify registration, login, subject creation, topic creation, tutor question generation, answer submission, memory inspection, and memory deletion with disposable accounts.

## Keeping the free Render service warm (UptimeRobot)

Free Render web services spin down after roughly 15 minutes without inbound
traffic, so the first request after idle can take a while. A free
[UptimeRobot](https://uptimerobot.com) monitor pinging the health endpoint
keeps the service warm and alerts you if it goes down:

1. Create a free UptimeRobot account and add a new monitor.
2. Monitor type: **HTTP(s)**.
3. Friendly name: `MindTrack AI API`.
4. URL: `https://mindtrack-ai-nz04.onrender.com/healthz`
5. Monitoring interval: **5 minutes** (the free-plan minimum at the time of
   writing; check current free limits if the option differs).
6. Add your email as the alert contact so downtime is reported.

This is a keep-warm and alerting convenience, not a guarantee of uptime:
free-tier limits, deploys, and provider incidents can still cause slow or
failed requests. Do not ping authenticated or AI endpoints for this; the
unauthenticated `/healthz` check is enough.

## Rollback

Rollback the Render service to the previous release. For schema changes, use a forward-compatible migration or restore a tested database backup; do not reset production or delete the Neon database. Rotate any credential that may have been exposed.

Free tiers may sleep, limit database connections, rate-limit AI calls, and make first requests slow. Configure a pooled Neon URL and keep AI calls bounded.

## Integrated Study Planner and Mock Exams

Render uses root `server`, build `npm ci --include=dev && npm run prisma:generate:postgres && npm run build`, start `node dist/index.js`, and health check `/readyz`. Configure server-only `NODE_ENV`, `DATABASE_URL` (pooled Neon), `DIRECT_URL` (direct Neon migrations), `JWT_SECRET`, `FRONTEND_ORIGIN`, `GEMINI_API_KEY`, `LLM_PROVIDER`, `LLM_MODEL`, and `GENIFFY_API_KEY`.

Vercel uses root `client`, build `npm ci && npm run build`, output `dist`, and only exposes `VITE_API_BASE_URL`.

Release: validate and generate PostgreSQL Prisma client, then explicitly run `npm run prisma:migrate:postgres` against the direct Neon URL. Test a disposable student through subject creation, Study Planner, Mock Exams, AI Tutor, and Geniffy historical-memory sync. Keep backups and roll back the deployment before reversing migrations.

Mock Exam Geniffy memories are historical evidence marked with `MockExamId`; sync failures preserve exam results and are retryable. They never create tutoring Attempts, misconceptions, or mastery updates.

## Email OTP, password reset & abuse protection

Email verification (6-digit OTP, 10-minute expiry, 5 attempts, hashed at
rest) and OTP password reset use the **Brevo HTTP API** (HTTPS 443 — Render free
tier blocks outbound SMTP ports, so SMTP delivery times out there) and
activate automatically
once fully configured on Render. Until then registration/login keep working
exactly as before and existing users are grandfathered as verified —
nobody is locked out by deploying this code.

Brevo setup:

1. Create a free account at brevo.com (300 emails/day).
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: enter the
   name/email you want OTP mail to come from and click the verification link
   Brevo emails to that inbox (no domain/DNS needed for a single sender).
3. **SMTP & API → API Keys**: generate an API key (starts `xkeysib-`).
   Do NOT use the SMTP login/key on Render — outbound SMTP ports are
   blocked there and delivery will time out.
4. On Render (API service → Environment) add only:
   `BREVO_API_KEY=<Brevo API key>` and
   `EMAIL_FROM=MindTrack AI <your-verified-sender-email>`.
   OTP switches on only when both are present. (SMTP env vars remain a
   supported fallback off Render, but are not needed.)
5. Test: register with a real inbox, enter the code, then test
   Forgot password. Optional `EMAIL_OTP_ENABLED=false` forces OTP off.

Database: OTP state lives in new `AuthState`/`AuthOtp` tables only (the
`User` table is untouched). **No manual migration is required:** the server
auto-provisions both tables + index idempotently on startup (and lazily on
first auth use), fail-soft. So Brevo OTP works after setting the two Render env
vars alone — phone-only friendly. The Prisma migration
`20261220120000_auth_security` is kept for formal schema history; running
`npm run prisma:migrate:postgres` later is optional (note: if tables were
auto-created first, mark that migration applied rather than re-running its
CREATE TABLE statements).

Built-in abuse protection: login lockout (5 failures / 15 min per
IP+email), register/OTP/forgot rate limits, global (300/min/IP) +
AI-endpoint (30/min/IP) rate limits, 256 KB body limit, security headers,
strict CORS allowlist. For volumetric DDoS, put the site behind Cloudflare
(free plan, proxied DNS + Bot Fight Mode + rate-limit rule on
`/api/auth/*`) and rely on Vercel/Render edge filtering; application
limits alone cannot absorb a large flood.

## Login/register log + localhost dashboard

Every register, login, Judge Sign-in, OTP verify and password-reset attempt
(success and failure, reason category only — never passwords/codes/tokens)
is recorded in an auto-provisioned `AuthEvent` table (no manual migration;
180-day retention prune). Full client IPs are stored and shown in the
dashboard (older rows may only have hashed + masked IPs); user-agents are
reduced to a coarse summary. The log is only readable with the admin token.

Reading the log requires `ADMIN_LOG_TOKEN`:

1. Generate a long random value yourself (e.g. a password manager) — never
   paste it in chat or commit it.
2. Render → API service → Environment → add `ADMIN_LOG_TOKEN=<value>` and
   redeploy. Until it is set, `GET /api/admin/auth-events` returns 404.
3. On your computer, clone the private dashboard repo
   `srijeetcoder/mindtrack-auth-dashboard`, run `node server.mjs`, open
   <http://127.0.0.1:4317> and paste the same token there (kept in
   sessionStorage only). See that repo's README.

Judge Sign-in usage is highlighted gold with a ⚖ JUDGE badge, a top banner
(count + last exact IST time), a "Judge only" filter, flash on new judge
events, and optional browser notifications.
