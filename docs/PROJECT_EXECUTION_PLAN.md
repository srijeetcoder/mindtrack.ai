# MindTrack AI Project Execution Plan

## Current status

- [x] Repository audit completed
- [x] Prisma schema and SQLite migration verified
- [x] Backend health/readiness endpoints implemented
- [x] Subject and topic API implemented
- [x] Gemini structured syllabus-analysis API implemented
- [x] Frontend navigation and subject workspace implemented
- [x] Server TypeScript check passes
- [x] Server regression suite passes: 40 tests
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
npm test               PASS - 40 tests across 6 files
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

## Final localization, memory consistency, and circle polish verification

### Data and provenance

- [x] Added migration `20261218202633_provenance_translation_mastery_events` (10 migrations total; `prisma migrate status` reports up to date).
- [x] `Attempt` now stores the real `generatedQuestionId`; Geniffy markers use the persisted attempt ID, never the question ID.
- [x] Attempt rows are written before Geniffy calls; Geniffy failures leave `geniffySyncStatus = FAILED` with the attempt preserved, plus `POST /api/memory/sync/:attemptId` retry support and a History retry action.
- [x] Added immutable `MasteryEvent` rows. Relapse clears the current `masteredAt`/`masteryEventId` pointer while preserving prior mastery events and correction jobs; re-mastery creates a fresh event and correction ID.
- [x] Regression test covers initial misconception → mastery → relapse → re-mastery, verifying two distinct events, two distinct correction jobs, six attempts, and dashboard agreement.
- [x] Integration test asserts the persisted `generatedQuestionId` matches the served question and that Geniffy memory text carries `AttemptId` and `GeneratedQuestionId`.
- [x] `parseMemoryProvenance` unit tests verify explicit provenance parsing without inventing links.

### Bengali localization

- [x] Added cached Gemini-backed structured translation (`ContentTranslation`, keyed by source hash + language) for dynamic history, memory context, feedback, and briefings; the original English source remains stored and viewable.
- [x] Translation falls back to the original text when Gemini is unavailable or errors, so history is never hidden.
- [x] Long historical text is chunked before translation to stay within model input limits.
- [x] Unit tests cover fallback without provider support, provider failure, cache reuse (single provider call), English pass-through, and multi-chunk translation.
- [x] History and Memory screens localize headings, statuses, timeline labels, sync state, provenance labels, provider relation labels, dates (`bn-BD`), and errors; teacher shell strings are localized too.
- [x] `npm run test:translations` passes for 189 literal keys.

### Dashboard circles

- [x] Circles are fully inside the viewport at the tested 905×886 viewport (`getBoundingClientRect` verified for all three orbs).
- [x] Animation is horizontal only: keyframes translate X only, and measured transforms stay `matrix(1, 0, 0, 1, x, 0)` with constant `top` over a 9-second sample.
- [x] Container is `position: fixed` with `pointer-events: none`; orbs never intercept clicks.
- [x] Responsive `clamp()` sizing plus `max-width: 1023px` and `max-width: 640px` rules keep circles proportional on tablet and mobile widths.
- [x] `prefers-reduced-motion: reduce` disables orb, wave, and subject-orbit animations.
- [x] Atmosphere lives outside the routed screen container, so circles stay stable across navigation.

### Browser acceptance

- [x] Bengali dashboard, tutor, progress/history, and memory screens rendered localized dynamic content, including statuses, timeline, provenance IDs, and original-source disclosures.
- [x] Browser network verified question `200`, submission `201`, and localized dashboard refresh `200`/`304`; no application console errors on a fresh load.
- [x] Real attempt submitted through the UI produced a new persisted attempt and updated the current learning status.

### Checks

```text
server: npx tsc --noEmit            PASS
server: npm test                    PASS - 40 tests across 6 files
client: npm run typecheck           PASS
client: npm run test:translations   PASS - 189 keys
client: npm run build               PASS
prisma: npx prisma validate         PASS
prisma: npx prisma migrate status   PASS - up to date
```

### Not run

- [ ] Mobile-width (≤640px) browser viewport acceptance; responsive rules are CSS-verified only because the browser tooling exposes no viewport emulation.
- [ ] Emulated `prefers-reduced-motion` browser run; the media query rule is present and verified in the compiled stylesheet.
- [ ] PostgreSQL/Neon and deployment gates remain external.
