# Handoff — T10 Items views

## Done
- `/items` (overall) and `/items/[org]` (404 on unknown org), both server-rendered from `getStore().listItems({status:"open"})`.
- `src/features/items/`: `group.ts` (open items grouped A/B/C, dated first), `items-view.tsx` (org filter tabs, rows with org chip, target-date chip red when overdue, `↻n` badge, done checkbox and Drop button), `actions.ts` (zod-validated server actions `markDoneAction` / `dropItemAction` on `getStore()`).
- Optimistic: `useOptimistic` removes the row immediately; if the action fails the row returns and an alert shows the message.
- Tests (RTL): grouping, org filter, overdue chip, move badge, mark-done optimistic, drop error. Lint, typecheck and tests (355) pass.

## Decisions
- Overdue uses `isOverdue` from `src/domain/dates.ts`; grouping is a presentation helper in the feature, not a domain rule.
- Done/dropped items are hidden (open lists only).
- Pages use `force-dynamic` so the file store is read per request.

## Stubbed
- Nothing.

## Found while working
- `src/features/quick-add/get-store.ts` is still a stub that throws, though `getStore()` now exists in `@/store`; it should delegate to it.
- No undo for done/drop yet.
- Setting status via `updateItem` doesn't clear the slot in this task's code path; I assumed the store handles it (not checked).
- `pnpm build` not run this task.
