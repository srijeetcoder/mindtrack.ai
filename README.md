# MindTrack AI

MindTrack AI is an adaptive learning platform for PS-03: adaptive tutoring from past mistakes. It connects an authenticated student to real subject data, AI-generated practice, SQLite/PostgreSQL mastery state, and an isolated Geniffy memory space.

## Local development

1. Copy `.env.example` to `server/.env` and add server-only credentials.
2. Start the API:

```powershell
cd server
npm ci
npx prisma generate
npx prisma migrate deploy
npm run dev
```

3. Start the client in another terminal:

```powershell
cd client
npm ci
npm run dev
```

The API defaults to `http://localhost:3001` and the Vite client to `http://localhost:5173`.

## Verification

```powershell
cd server
npx prisma validate
npx tsc --noEmit
npm test
npm run build

cd ..\client
npm run build
```

See [docs/PROJECT_EXECUTION_PLAN.md](docs/PROJECT_EXECUTION_PLAN.md) for the implementation audit and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Vercel, Render, and Neon setup.

Never commit `.env`, database files, generated output, or API keys.
