# MindTrack AI deployment

Target topology:

- Vercel serves `client/`.
- Render runs `server/` as a long-running Node.js web service.
- Neon provides PostgreSQL.

## Neon

Create a PostgreSQL database and keep two URLs:

- `DATABASE_URL`: pooled runtime URL.
- `DIRECT_URL`: direct URL used for Prisma migrations.

The current local SQLite database is not reused as a production database. After the final Prisma schema is approved, create a PostgreSQL migration history and run it against a disposable Neon database before production.

```powershell
cd server
$env:DATABASE_URL="<neon pooled url>"
$env:DIRECT_URL="<neon direct url>"
npx prisma migrate deploy
npx prisma generate
```

Do not run SQLite migration SQL manually against PostgreSQL and never use `migrate reset`.

## Render

Create a Node.js Web Service with root directory `server`.

- Build command: `npm ci && npx prisma generate && npm run build`
- Start command: `node dist/index.js`
- Health check path: `/healthz`
- Bind address: Express listens on the platform `PORT`.

Set `NODE_ENV=production`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `GENIFFY_API_KEY`, `LLM_PROVIDER=gemini`, `LLM_MODEL`, and `FRONTEND_ORIGIN`.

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

## Rollback

Rollback the Render service to the previous release. For schema changes, use a forward-compatible migration or restore a tested database backup; do not reset production or delete the Neon database. Rotate any credential that may have been exposed.

Free tiers may sleep, limit database connections, rate-limit AI calls, and make first requests slow. Configure a pooled Neon URL and keep AI calls bounded.
