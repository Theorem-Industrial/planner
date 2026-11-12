# Handoff — T07 Store interface + memory store

## Done
- `src/store/planner-store.ts` already existed with the full async interface; left unchanged.
- `src/store/memory-store.ts`: `MemoryStore` / `createMemoryStore({ now?, newId? })`. All rules go through `src/domain` (items, slots, week, day). Records are copied in and out.
- `src/store/contract.ts`: `runStoreContract(name, factory)`; the factory gets a controllable clock. 34 tests cover items, filters, events, weeks/carry-over, slots, focus areas, board check, connections and day plans.
- `src/store/memory-store.test.ts` runs the suite against the memory store. Lint, typecheck and all tests pass.

## Decisions
- `updateItem` re-checks the A-slot org rule on an org change, against the item's most recent A slot only (old weeks are history). This also covers the "editItem doesn't re-check" note from T04.
- Slot writes and board check on a week that hasn't been started return `week_not_found`.
- `saveDayPlan` accepts entries pointing at done/dropped items (a confirmed plan stays valid after completion), but rejects unknown or duplicate items, and an empty confirmed plan.
- A stored plan is never re-suggested; only an unstored date gets a fresh draft.
- Items list by `created_at`, ties keep creation order.

## Stubbed
- Nothing. `file-store.ts` and `getStore()` are still missing (T08 per the previous handoff); the contract suite is ready for them.

## Found while working
- Previous handoff says T08–T10 were marked done but never landed; re-queue them.
- `listItemEvents` ordering relies on a stable sort by `at`; a file/Supabase store should also order by insertion.
