---
id: 073
title: Layer the round-menu-items module
status: in_review
depends_on: [072]
parallelizable_with: []
epic: layered-api-refactor
tdd: required
test_command: "pnpm test apps/api/src/modules/round-menu-items"
created: 2026-11-06
---

## Goal

Move the round menu-item curation endpoints (`POST/GET/DELETE /api/rounds/:id/menu-items`) out of `routes/rounds.ts` into their own controller/service/repository module and split their tests out of `rounds.test.ts`.

## Acceptance Criteria

- [ ] `modules/round-menu-items/{controller,service,repository}.ts` own the three endpoints; the old route code is removed.
- [ ] Service owns draft-only curation (`:330`, `:404`) and the DELETE rule that nulls submissions referencing the item (uses `clearSubmissionRefs` from `modules/submissions/repository.ts`, created in 072) in one transaction.
- [ ] `GET` still returns `[]` for a bad id (`:366`), not 404.
- [ ] The "round menu item deletion nulls a referencing submission" tests (`rounds.test.ts` ~2149-2484) and the "round menu items" block (~372-759) move to layer test files under the new module. Full `pnpm test` passes.

## Plan

Fix the `round!.status` non-null assertion (`:404`) only if it can be done without a behavior change visible to tests; otherwise leave and note it. Repository functions take `db | tx`.

Files: `modules/round-menu-items/*`, `routes/rounds.ts` (shrinks), `index.ts` if needed, tests.

Test-move protocol (see `.claude/rules/api-layers.md`): red commit relocates the existing HTTP tests for this feature word for word into controller test files (still passing) and adds the new layer tests (failing). Green commit moves the code. Account for every old `it` in the Implementation Log.

## Implementation Log

- Red commit: `20f4c8e` (`pnpm test apps/api/src/modules/round-menu-items` -> 9 failing across `repository.test.ts` and `service.test.ts`, 25 passing across `controller.test.ts` and relocated cascade tests; `pnpm test apps/api/src/modules/menu-items/repository.test.ts` -> 1 failing on `findById`; `pnpm test apps/api/src/routes/rounds.test.ts` -> 64 passing).
- Green commit: `2acbc99` (`pnpm test apps/api/src/modules/round-menu-items` -> all passing: 3 files, 34 tests).
- Full unit test suite (`pnpm test`): 62 test files, 711 tests passing.
- `pnpm lint`: 0 errors (3 pre-existing warnings in `apps/web`).
- Replaced `round!.status` with an explicit `if (!round) return fail(ERROR_MESSAGES.roundMenuItemNotFound, 404)` guard in `removeRoundMenuItem`, with no test-visible behavior change.
- Relocated tests from `apps/api/src/routes/rounds.test.ts` (all 20 moved word-for-word, none merged or dropped):
  - `modules/round-menu-items/controller.test.ts` (23 `it`s total): 18 relocated `it`s from `describe("round menu items")` + 5 new `it`s in `describe("round-menu-items controller validation and error handling")` (bad `roundId` `GET []`, bad `roundId` `POST 404`, invalid `menuItemId` `POST 400`, bad ids `DELETE 404`, structured 500s).
  - `modules/round-menu-items/repository.test.ts` (6 `it`s total): 2 relocated `it`s from `describe("round menu item deletion nulls a referencing submission")` + 4 new repository `it`s (`listByRound`, `findByRoundAndMenuItem`, `findByIdInRound`, `insert`/`deleteById`).
- New layer tests:
  - `modules/round-menu-items/service.test.ts` (5 `it`s).
  - `modules/menu-items/repository.test.ts` (+1 `it` for `findById`, 8 `it`s total).
- Kept in `apps/api/src/routes/rounds.test.ts` (64 `it`s): `public round view`, `public rounds list`, `submissions` (except the 2 relocated cascade `it`s), and `drink-only rounds (no food restaurant)`.

## Plan Deviations

- Added `findById` to `apps/api/src/modules/menu-items/repository.ts` (and a test in `apps/api/src/modules/menu-items/repository.test.ts`) so `round-menu-items/service.ts` performs its cross-domain menu-item lookup through `menu-items/repository.ts` per `.claude/rules/api-layers.md`.
- The task Acceptance Criteria's approximate line range `~2149-2484` for `"round menu item deletion nulls a referencing submission"` corresponded to lines 2149-2192 pre-task-072 (lines 759-801 post-task-072) in `apps/api/src/routes/rounds.test.ts`.
- `pnpm` commands (and `git commit` via husky/lint-staged) required `pnpm_config_pm_on_fail=ignore` because pnpm 11.17.0 could not verify/fetch `pnpm@11.9.0` offline.

## Review Notes

- Code review subagent (`git diff main...HEAD`, commits `20f4c8e` and `2acbc99`): **No defects or rule violations found.** Verified all Task 073 Acceptance Criteria, `.claude/rules/api-layers.md` (controller/service/repository boundaries, cross-domain repository reads, error-check order, `[]`-vs-404 policy, and word-for-word test-move protocol), `.claude/rules/api-error-handling.md` (`withDb`, `ERROR_MESSAGES`), and `apps/api/src/index.ts` mount order.
