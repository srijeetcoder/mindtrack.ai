# MindTrack AI Project Execution Plan

## Current status

- [x] Repository audit completed
- [x] Prisma schema and SQLite migration verified
- [x] Backend health/readiness endpoints implemented
- [x] Subject and topic API implemented
- [x] Gemini structured syllabus-analysis API implemented
- [x] Frontend navigation and subject workspace implemented
- [x] Server TypeScript check passes
- [x] Server regression suite passes: 31 tests
- [x] Client production build passes
- [x] Follow-up startup regression fixed on 2026-12-19
- [ ] Dedicated subject route tests
- [ ] Live Gemini/Geniffy test
- [ ] PostgreSQL/Neon verification
- [ ] Browser acceptance and screenshots
- [ ] Vercel and Render deployment
- [x] Premium animated login atmosphere and reduced-motion fallback
- [x] Dashboard floating background orbs with pointer-events isolation
- [x] Interactive recommended-subject wheel with accessible selector list
- [x] Manual and AI-assisted subject setup with editable topic approval
- [x] Guided no-topic tutor state and persistent topic quick-add
- [x] Persisted language preference endpoint and bilingual setup/discovery copy
- [x] Translation key completeness script (`client npm run test:translations`)
- [x] Responsive touch targets and mobile-safe wheel fallback list added

## Follow-up incident

`server/src/routes/subject.ts` had been restored to a malformed version containing duplicate `updateSubjectSchema` and `router` declarations plus a broken closing delimiter. The route module was replaced with one clean implementation preserving subject CRUD, topic CRUD, ownership checks, archive, reorder, progress, resources, syllabus analysis, and confirmed curriculum creation.

## Verification

```text
npx tsc --noEmit       PASS
npm test               PASS - 31 tests across 5 files
npm run dev            PASS - server listens on port 3001 and starts the worker
```

## Remaining blockers

External PostgreSQL credentials, live AI/memory credentials, deployment accounts, and browser runtime resources are still required for their respective acceptance gates. No deployment or commit has been performed.

## UI polish verification

- [x] Browser loaded the login page and screenshot verified the layered green wave atmosphere.
- [x] Browser logged in with the existing demo student and rendered the dashboard with recommended subjects.
- [x] Browser clicked the Science recommendation and opened the real subject setup modal.
- [x] Browser console had no application errors; only the pre-existing missing `/favicon.ico` request was reported.
- [x] Added a real SVG favicon; new favicon requests return 200/304.
- [x] Bengali browser check verified translated navigation, dashboard headings, recommendation wheel, and setup CTA.
- [x] Latest verification: client typecheck/build/translation check pass; server typecheck/build/tests pass (31 tests).
- [ ] Full authenticated create/AI approval/tutor/memory flow remains dependent on live AI credentials and disposable data.
