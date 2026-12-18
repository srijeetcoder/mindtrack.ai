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
- [x] Live Gemini/Geniffy acceptance loop with disposable student data
- [ ] PostgreSQL/Neon verification
- [x] Browser acceptance and screenshots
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

External PostgreSQL credentials and deployment accounts are still required for their respective gates. The local SQLite and live Gemini/Geniffy gates are complete.

## UI polish verification

- [x] Browser loaded the login page and screenshot verified the layered green wave atmosphere.
- [x] Browser logged in with the existing demo student and rendered the dashboard with recommended subjects.
- [x] Browser clicked the Science recommendation and opened the real subject setup modal.
- [x] Browser console had no application errors; only the pre-existing missing `/favicon.ico` request was reported.
- [x] Added a real SVG favicon; new favicon requests return 200/304.
- [x] Bengali browser check verified translated navigation, dashboard headings, recommendation wheel, and setup CTA.
- [x] Latest verification: client typecheck/build/translation check pass; server typecheck/build/tests pass (31 tests).
- [ ] Full authenticated create/AI approval/tutor/memory flow remains dependent on live AI credentials and disposable data.

## Core tutoring restoration verification

- [x] Separated lightweight subject list state from full selected-subject detail state.
- [x] Stable refresh no longer depends on selected subject or reinitializes authentication.
- [x] Tutor requests now carry owned `subjectId` and `topicId`; invalid/stale topics are not submitted.
- [x] Private subjects can tutor without a batch enrollment; batch-backed records still preserve teacher reporting.
- [x] Added migration `20261218192941_optional_private_tutoring_context`.
- [x] Added regression coverage for a newly registered student with no enrollment: **32 server tests pass**.
- [x] Live disposable journey: register → Mathematics → Fractions → Gemini question → incorrect evaluation → SQLite attempt/misconception → Geniffy memory → targeted retrieval.
- [x] Live targeted mastery: two correct answers with valid reasoning progressed `ACTIVE → REINFORCING → MASTERED`.
- [x] Live correction job persisted and completed (`attemptCount=1`, `status=COMPLETED`).
- [x] Browser rendered the selected Mathematics/Fractions tutor and question form with no console errors.
- [x] Dashboard circles were moved behind the interface stacking context and given opaque tutor surfaces for readability.

## Follow-up subject switching and quiz action verification

- [x] Tutor dropdown uses the saved subject list and fetches full details on every switch.
- [x] Added visible `Add another subject` action with manual, recommended, and custom subject paths.
- [x] New subject creation refreshes the list, selects the new subject, and returns to Tutor.
- [x] Browser verified independent Maths and Science subjects repeatedly switch with isolated topics (`Integration` vs no Science topics).
- [x] Defined Tailwind v4 semantic color tokens and added explicit green primary quiz action styles.
- [x] Browser verified `Load Next Question` is visible, enabled for Maths/Integration, and generated a real Gemini question.
- [x] Browser submitted a real answer/reasoning pair and displayed AI evaluation feedback plus `Continue Learning (Next Question)`.
- [x] Browser network verified question `200`, submission `201`, and dashboard refresh `200`; no application console errors.
