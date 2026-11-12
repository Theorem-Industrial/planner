# Handoff — T15 Weekly board check and Review

## Done
- Board-check card (`src/features/week/board-check.tsx`) under A1–A2 on the Week view: the question, Pass/Fail toggle, notes, Save. Re-answering replaces the earlier answer. Server action `setBoardCheckAction` (zod-validated) uses the existing `store.setBoardCheck`.
- `/review/[monday]` (`src/features/review/`): SVG bars for the 7 days (flagged under 50% in red, "no plan" days greyed with a stub bar and "no plan" label), weekly average, last 8 weeks' averages (newest first, each links to its review), board-check history (newest first, with notes). `/review` redirects to the current week.
- Domain: `recentWeekAverages` in `src/domain/day.ts` with a unit test.
- RTL tests: saving a board check (through the memory store), validation and error, flagged-day rendering, "no plan" days, 8-week list, history.
- lint, typecheck and tests (383) pass. `supabase/` untouched.

## Decisions
- "Last 8 weeks" = the 8 weeks ending with the viewed week, so browsing back moves the window.
- Weeks with no confirmed plan show "no plan" rather than 0%.
- Board-check history lists only weeks that have an answer.
- Card keeps its own saved state; the Week view's `week` state isn't updated after saving.

## Stubbed
- None.

## Found while working
- No tests for `pnpm build` of the new review routes were run (only lint/typecheck/test).
- The Review tab links to `/review`, which redirects to the current week.
