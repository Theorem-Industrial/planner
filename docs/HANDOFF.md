# Handoff — T12 Week view

## Done
- `/week/[monday]` (404 on a non-Monday; starts the week with carry-over via `store.startWeek`). `/week` and `/` redirect to the current week.
- `src/features/week/`: `week-view.tsx` (A1–A4 grid labelled Business/Personal, 3 editable focus-area names with 3 B slots each, 5 connection slots with org, note and done checkbox), zod-validated server actions in `actions.ts`, `messages.ts` (rule error wording).
- "Move to…" sheet per slot lists open items (or connections for B10–B14, plus a new-connection form), with Clear. Rules run in the store (T03 domain); rule errors show inline in the sheet; displacement shows a toast ("X was displaced from B1 and is now C.").
- RTL tests: assign, displacement toast, wrong-kind rejection, focus-area rename, layout. Lint, typecheck, tests (360) pass.

## Decisions
- Home `/` now redirects to the current week (as the task says), so the Day tab (`/`) lands on Week until Day exists. I replaced the old "home renders Today" test in `app-shell.test.tsx` with a redirect test.
- The sheet is slot-centred (pick the item for a slot). The sheet lists all open items, not only valid ones, so wrong-kind picks surface the rule error.
- Displaced item is found in the action (occupant before assigning), since the store returns only the week view.
- UI applies the server result after the action returns (not optimistic).

## Stubbed
- Drag and drop on desktop (architecture mentions it); only the sheet exists.
- Board-check card not included (not in this task).

## Found while working
- Connections can't be renamed or have their org changed after creation; only done and note (the note editing UI isn't built either, just display).
- Optimistic updates for slot moves would match the architecture's no-spinner rule.
- Week tab href `/week` and Day tab href `/` now both go to the week.
- `pnpm build` not run.
