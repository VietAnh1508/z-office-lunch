---
id: 072
title: Layer the rounds core module
status: in_review
depends_on: [071]
parallelizable_with: []
epic: layered-api-refactor
tdd: required
test_command: "pnpm test apps/api/src/modules/rounds"
created: 2026-11-06
---

## Goal

Move the rounds CRUD and lifecycle endpoints out of `routes/rounds.ts` (1024 lines) into controller/service/repository, and start splitting `rounds.test.ts` (3199 lines) by feature.

## Acceptance Criteria

- [ ] `modules/rounds/{controller,service,repository}.ts` own `POST /`, `GET /`, `GET /:id`, `PATCH /:id`, `DELETE /:id`, `PATCH /:id/status`. The remaining rounds endpoints still work from `routes/rounds.ts` (mounted on the same `/api/rounds` path) until tasks 073-075.
- [ ] The deadline parse and the restaurant existence/type check, duplicated between POST (`:74`, `:99-123`) and PATCH (`:445`, `:475-499`), exist once.
- [ ] Service owns: draft-only edit/delete, status state machine (open preconditions, close and revert require open), "another round is open" 409, auto-curation on create and on restaurant change. The PATCH transaction (`:504-578`) is one service method that calls repository functions with a `tx`.
- [ ] A minimal `modules/submissions/repository.ts` is created with `clearSubmissionRefs` (nulls submission food/drink refs for given round menu items; it writes `submissions`, so that repository owns it). It replaces the inline copy in the PATCH path; task 073 reuses it and 075 grows the file.
- [ ] Error-check order preserved: label -> food parse -> deadline -> drink parse -> "needs a restaurant".
- [ ] Mount order in `index.ts`: the old `routes/rounds.ts` router is mounted BEFORE the new rounds controller, so `GET /public` (still in the old file) is not swallowed by the new `GET /:id`. A test (or existing public-route test) proves `GET /api/rounds/public` still works. Do not use a `:id{[0-9]+}` regex constraint - it would swap the handler's JSON 404 for Hono's default not-found.
- [ ] Tests for create+curation, status transitions, delete+update (including auto-curation on restaurant change) moved out of `rounds.test.ts` into per-layer files under `modules/rounds/`, none over ~400 lines. Full `pnpm test` and `pnpm test:e2e` pass.

## Plan

Gotchas from exploration: `inserted!.id` (`:138`) non-null assertions; both POST and PATCH do multi-step transactions - a rollback throws and must still fall into the controller's 500 path; the open-round check is a check-then-set race (leave as is). Cross-domain reads (restaurants, menu items) go through those modules' repositories, not services.

Mounting: both the new `modules/rounds` controller and the old `routes/rounds.ts` are mounted under `/api/rounds` in this interim, old router first (see criteria). Run the full rounds suite after wiring, before deleting anything.

Test-move protocol (see `.claude/rules/api-layers.md`): red commit relocates the existing HTTP tests for this feature word for word into `modules/rounds/*controller*.test.ts` files (still passing) and adds the new layer tests (failing). Green commit moves the code. Account for every old `it` in the Implementation Log.

Files: `modules/rounds/*`, `modules/submissions/repository.ts`, trimmed `routes/rounds.ts`, `index.ts`, split tests.

## Implementation Log

- Red commit: `a23f442` (`pnpm test apps/api/src/modules/rounds` -> 12 failing across `repository.test.ts` and `service.test.ts`, 57 relocated HTTP tests passing).
- Green commit: `63ceee4` (`pnpm test apps/api/src/modules/rounds` -> all passing: 7 files, 69 tests).
- Full unit test suite (`pnpm test`): 59 test files, 696 tests passing.
- `pnpm lint`: 0 errors (3 pre-existing warnings in `apps/web`).
- Relocated tests from `apps/api/src/routes/rounds.test.ts` (all 57 moved word-for-word, none merged or dropped):
  - `modules/rounds/controller-create.test.ts` (16 `it`s, 360 lines): `POST /` create, `auto-curation on round create` (4 `it`s), `POST` validation errors (7 `it`s), `GET` list + `:id` + 404 + 500 (3 `it`s).
  - `modules/rounds/controller-status.test.ts` (11 `it`s, 245 lines): `round status transitions` (open, zero-item 400, 409 another open, close, revert to draft, invalid status, 404).
  - `modules/rounds/controller-delete-validation.test.ts` (16 `it`s, 287 lines): `round deletion` (6 `it`s) + `round update` status/id/deadline/restaurant validation (10 `it`s).
  - `modules/rounds/controller-update.test.ts` (8 `it`s, 388 lines): `round update` deadline-only, restaurant purge, and submission ref/note clearing.
  - `modules/rounds/controller-update-curation.test.ts` (6 `it`s, 234 lines): `auto-curation on restaurant change`.
- Kept in `apps/api/src/routes/rounds.test.ts` (84 `it`s): `round menu items`, `public round view`, `public rounds list` (including `GET /api/rounds/public` regression guard), and `submissions`.
- New layer tests: `modules/rounds/repository.test.ts` (5 `it`s), `modules/rounds/service.test.ts` (7 `it`s), `modules/submissions/repository.test.ts` (3 `it`s).

## Plan Deviations

- Split the delete+update HTTP tests into three files (`controller-delete-validation.test.ts`, `controller-update.test.ts`, `controller-update-curation.test.ts`) instead of one or two so every test file stays under ~400 lines (max 388).
- `pnpm test:e2e` could not complete locally because Playwright's Chromium headless shell binary (`chrome-headless-shell`) is not installed in `~/Library/Caches/ms-playwright` on this machine (18 e2e specs failed at `browserType.launch`, 1 passed).
- `pnpm` commands in this environment required `pnpm_config_pm_on_fail=ignore` because pnpm 11.17.0 refused to download `pnpm@11.9.0` without network / offline registry verification.

## Review Notes

- Code review subagent (`git diff main...HEAD`, `a23f442`..`63ceee4`): **No code defects or rule violations found.** Verified all Task 072 Acceptance Criteria, `.claude/rules/api-layers.md` layer boundaries and test-move protocol, and `.claude/rules/api-error-handling.md` (`withDb`, `ERROR_MESSAGES`, and legacy `routes/rounds.ts` cleanup). Bookkeeping note to fill in `Implementation Log` addressed in this commit.
