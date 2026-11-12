# Handoff — T11 Quick add UI

## Done
- `src/features/quick-add/quick-add.tsx`: sheet with live preview chips (org, slot, priority, date) from `parseQuickAdd`. `n` opens it on desktop (ignored while typing in a field; Esc closes) and a floating + opens it on iPhone. Parse errors show inline and block saving.
- Default org: `/items/[org]` gives that org, otherwise `personal` (`defaultOrgForPath`). Mounted once in `app/layout.tsx`.
- `submit.ts`: zod-validated save (`submitQuickAdd`) that works on any `PlannerStore`. `actions.ts` is the server action wrapping it.
- Tests: RTL for typing → preview → save, parse errors, slot/org mismatch, refused save, and the `n`/Esc rules. Unit tests for the save logic. Lint, typecheck and tests pass.

## PROBLEM: earlier tasks are missing from the repo
The queue marks T08, T09 and T10 done, but those commits only edited `docs/TASKS.md`. Missing:
- `src/store/memory-store.ts`, `file-store.ts`, `contract.ts` and `getStore()`.
- The `src/ui` primitives (Sheet, Chip, Button…) and the design tokens.
- The `/items` and `/items/[org]` routes.

## Stubbed
- `src/features/quick-add/get-store.ts` throws, so **saving doesn't work in the running app yet**. Once `getStore()` exists, make it `return getStore()`. The server action needs nothing else.
- The sheet and chips are local markup using the placeholder tokens. Swap in the T09 `Sheet`/`Chip` when they exist.

## Decisions
- A slot (`!a1`) starts the current week if needed (`startWeek` is a no-op if it exists), then assigns. If assigning fails, the new item is deleted so nothing half-created remains.
- Bare `!a`/`!b`/`!c` with no slot is previewed but doesn't change the item: `NewItemInput` has no priority and priority follows the slot (ARCHITECTURE §1). The item stays C.
- `empty_title` isn't shown until something is typed.

## Found while working
- Please re-queue T08–T10 (and check which merged).
- `!b` or `!a` alone silently does nothing on save; consider a hint in the preview.
- Still open from before: `editItem` doesn't re-check the A-slot org rule (T04).
