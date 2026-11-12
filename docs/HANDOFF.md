# Handoff — T14 Day view

## Done
- `/day/[date]` and home (`/` = today) render `DayView` (`src/features/day/`). Invalid dates 404.
- Top 3: three cards showing the suggested draft with a Draft chip and Confirm button (disabled when empty). After confirm: Confirmed chip.
- Swap/Pick per position opens a sheet: search open items, or type free text and use it. Free-text entries and items both have checkboxes (items → open ⇄ done, free text → `setDayPlanTextDone`).
- Rest of the day: open items due on or before the date, minus top-3 items, grouped by org (config order), most overdue first. Pure `restOfDay` in `src/domain/day.ts` with a unit test.
- Server actions in `src/features/day/actions.ts` (zod-validated); added day error wording to `week/messages.ts`.
- RTL tests: suggest → confirm, swap by search, free text + tick, tick item done, rest-of-day grouping, rejected swap error.
- lint, typecheck, tests (373) and `pnpm build` pass.

## Decisions
- Home renders the Day view directly instead of redirecting to the week. Removed the old "redirects home to the current week" test in `app-shell.test.tsx`, since it asserted the behaviour this task replaces.
- Unticking a done item reopens it. An item done on another day shows unticked in a past/future day's top 3 if it wasn't completed by then (uses `entryDone`).
- Ticking a rest-of-day item marks it done and removes it from the list.
- Shared loader `render-day.tsx` because Next pages can't export extra helpers.

## Stubbed
- Quick-add field on Day (ARCHITECTURE §2) not added; quick-add is its own feature and wasn't part of this task.

## Found while working
- Updates still aren't optimistic (state updates after the action returns).
- Day tab links to `/`, so on a non-today date the tab shows today.
- A swapped-out suggestion isn't re-suggested; the stored plan wins once saved.
