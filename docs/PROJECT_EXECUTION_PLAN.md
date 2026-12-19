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

### Not run (2026-12-18 pass)

- [ ] Mobile-width (≤640px) browser viewport acceptance was CSS-only in this pass; superseded by the headless Chrome CDP run on 2026-12-19 below.
- [ ] Emulated `prefers-reduced-motion` browser run was CSS-only in this pass; superseded by the headless Chrome CDP run on 2026-12-19 below.
- [ ] PostgreSQL/Neon and deployment gates remain external.

## Subject library, Bengali localization polish, and responsive verification (2026-12-19)

### Data and real progress

- [x] Added migration `20261219090000_question_subject_topic_link` (`GeneratedQuestion.subjectId` / `topicId`); `prisma migrate status` reports 11 migrations applied and database schema up to date.
- [x] Submitted attempts update real `TopicProgress` rows from linked persisted attempts; subject list/detail return real `progress` (`attempts`, `correctAttempts`, `percent`, `lastStudiedAt`, `studiedTopics`) without inventing values.
- [x] Saved subjects with legacy unlinked attempts honestly display “not started / not studied yet” until linked real attempts exist.
- [x] Memory/briefing prompt-only English header is stripped before translation (`stripBriefingPromptHeader`), fixing the mixed English/Bengali briefing leak; original English remains available behind “View Original”.

### Translation safety

- [x] Translation outcomes now expose `not_needed | complete | partial | unavailable` with `failedKeys`; failed or unchanged-English results are not cached, and cache policy versioning isolates changed prompts (`display-v2`).
- [x] Bengali UI shows Bengali loading states, then an explicit Bengali unavailable notice with original-text access for failed keys instead of silently mixing untranslated English sentences into the page.
- [x] Client locale resources are split into `client/src/locales/en.json` / `bn.json` with `fallbackLng: false`; `npm run test:translations` validates 393 keys in parity, 306 used keys, and no English fallback leaks.
- [x] Language choice persists in `localStorage` (`mindtrack_lang`) and takes precedence on refresh; server preference sync is best-effort in the background so a failed preference PATCH cannot reset the selected language. Language changes also localize `document.title`.
- [x] Dates use `en-IN` for English and `bn-BD` for Bengali consistently across history, memory, timeline, and last-studied displays.

### My Subjects UX and semantic controls

- [x] My Subjects is saved-first with search, empty state, prominent Add Subject, real progress/last-studied metadata, Open Subject, Start Learning (opens AI Tutor with the correct subject), and explicit delete confirmations.
- [x] Recommended Subjects are a separate discovery section below the saved library: 10 school subjects and 11 college/university subjects in grouped catalog with search, saved badges, custom subject creation, existing-subject warning, and explicit duplicate acknowledgement before creating another copy.
- [x] Subject wheel desktop layout keeps 10 featured full-name bubbles (no truncation), balanced orbital radii, layered central learning-path focal element with connector lines/orbit accents, green selected ring, hover/selection motion, and accessible labeled controls; mobile replaces the orbit with a responsive bubble grid.
- [x] Semantic controls: primary green hover/pressed/focus, secondary neutral ivory, warning amber, destructive neutral-red default that turns solid red with white text on hover/focus-visible/pressed (verified on Sign Out: default `rgb(255, 248, 247)` → hover `rgb(163, 57, 47)` with white text).
- [x] Scroll checkpoints added for My Subjects, Progress & History, and Memory with sticky compact navigator, smooth scroll, visible-section highlight, mobile horizontal scrolling, Back to Top after sufficient scroll, and reduced-motion support.
- [x] Sidebar/drawer: 240px sticky desktop sidebar (top stays 72px after scrolling 900px), 280px mobile drawer with backdrop, body scroll lock, Escape close, page-selection close, and 48px touch-friendly nav rows. Adaptive learning-loop card sits below navigation.

### Real browser acceptance (905×886 in-app browser) and headless Chrome CDP (1440×900, 390×844)

- [x] Real browser (Bengali): saved-first My Subjects cards, checkpoint navigation highlighting, catalog search (`কম্পিউটার` → 2 results; `zzzz` → localized empty state + clear button), custom subject modal, duplicate `Science` blocked until acknowledgement checkbox, cancel, and Start Learning → AI Tutor with the selected subject.
- [x] Real browser (Bengali): loaded a real Gemini question/hints for Maths/Integration; opened the Geniffy briefing and confirmed there is no `[HISTORICAL CONTEXT ...]` header and no untranslated English sentence, only identifiers/math tokens; original-text disclosure present.
- [x] Real browser (Bengali): Progress & History and Memory checkpoints scroll smoothly and highlight the visible section; translation-loading state shows Bengali copy; dates render with `bn-BD`; misconception, timeline, memory, and synthesized-context content render in Bengali with explicit original-text controls.
- [x] Real browser: memory delete and Forget Me confirmations open localized dialogs, lock body scroll, cancel/close with Escape and restore overflow; no destructive action was confirmed against real student data.
- [x] Real browser: created a temporary custom subject (`QA Temp Subject 2026`), confirmed toast and card rendering, then deleted it via the confirmation dialog and confirmed localized toast/card removal; Science/Maths data untouched.
- [x] Real browser: language toggle switches entire UI without full page reload, shows Bengali loading state during dynamic translation, and reload keeps the chosen language (`bn` persisted; English toggle restores English).
- [x] Headless Chrome CDP at 1440×900: sidebar width 240px, `position: sticky`, top 72px before/after scrolling; saved section top 310px precedes recommended section top 836px; orbit visible with 10 bubbles 108–114px, zero clipped labels (including Computer Science), orbital radii 246–250px, selected border `rgb(49, 91, 76)`; no horizontal overflow.
- [x] Headless Chrome CDP at 390×844: sidebar hidden off-canvas, orbit hidden, mobile bubble grid shown, saved card width 358px with no horizontal overflow; drawer opens at left 0 width 280px, body overflow hidden, nav rows 237×48px; selecting Progress & History closes drawer, restores overflow, and retains Bengali.
- [x] Headless Chrome CDP with `prefers-reduced-motion: reduce`: bubble, orbit, and halo animations `none`, transitions ~0.01ms, scroll behavior `auto`.
- [x] No application console errors in the in-app browser fresh-load logs or the headless Chrome CDP runs (only transient Vite HMR errors during active file editing, gone after reload).

### Checks

```text
client: npm run typecheck           PASS
client: npm run test:translations   PASS - 393 keys in parity, 306 used keys verified, no English fallback leaks
client: npm run build               PASS - 1625 modules, vite build succeeded
server: npm run typecheck           PASS
server: npm test                    PASS - 42 tests across 6 files
server: npx prisma validate         PASS
server: npx prisma migrate status   PASS - 11 migrations, database schema up to date
browser: in-app 905x886 workflows   PASS (see above)
browser: headless Chrome CDP        PASS at 1440x900, 390x844, reduced-motion
```

### Limitations

- The in-app browser tool has a fixed ~905px viewport; desktop (1440×900), mobile (390×844), and reduced-motion acceptance were executed with headless Google Chrome over the DevTools Protocol against the live Vite/API dev servers, not by resizing the in-app browser window.
- Dynamic Bengali translation uses live Gemini and took roughly 10–15 seconds in browser runs; loading states were visible and no fallback to untranslated English sentences was observed after the fixes above.
- PostgreSQL/Neon and deployment gates remain external and were not run.
