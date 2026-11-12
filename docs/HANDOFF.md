# Handoff — T04 Week lifecycle and moves

## Done
- `src/domain/events.ts`: `DomainContext { now, newId }` and an `itemEvent()` builder. The caller passes in the clock and the id generator, so the domain stays pure and tests are deterministic.
- `src/domain/items.ts`:
  - `createItem` emits `created`.
  - `setTargetDate`: a later date gives `move_count + 1` and a `target_moved` event. Earlier, cleared or first-set dates give `+0` and a `target_changed` event. The same date is a no-op.
  - `setStatus` emits `status_changed` and sets/clears `completed_at`.
  - `editItem` covers title, notes and org.
  - `applyPriorityChanges` emits `priority_changed`.
- `src/domain/week.ts`:
  - `startWeek(prev, monday, ctx)` carries open items (A1–B9) and not-done connections (B10–B14) into the same slots with `carried: true`, and copies the focus-area names. Done and dropped items stay on the old week.
  - `renameFocusArea`.
  - `assignToSlot` / `clearFromSlot` wrap the T03 slot rules and emit `slot_changed` + `priority_changed`.
- 44 new tests. They cover carry-over, the flags, a second `startWeek` after clear/reassign/replace/edit/rename (nothing re-added), move counting and every event kind. Lint, typecheck and tests (150) pass.

## Decisions
- **`startWeek` is idempotent.** If the week already exists (it has a Week record *or* any assignments), it returns the state unchanged with `created: false`. That's how "carry-over runs once" holds.
- **The source is the latest existing week before `monday`**, not strictly `monday − 7`. Skipping a week still carries.
- **The board check isn't carried.** It's a per-week answer.
- **Carrying doesn't emit events.** The item's slot and priority don't change. One edge case: an open item whose org no longer fits its A slot isn't carried. It drops to C, with `slot_changed` + `priority_changed`.
- **Events go to items only.** Connections in B10–B14 get no ItemEvents.
- **`created` event:** `from: null, to: <priority>`.
- **No event for title/notes/org edits.** There's no event kind for them.
- **`PlannerUpdate` includes the full state** (weeks, assignments, items, connections) plus events, so a result can be fed straight back in.

## Stubbed
- Nothing.

## Found while working
- `editItem` doesn't police org changes. An item in A1 changed to `personal` breaks the A-slot rule until the next carry-over. The store should run `checkSlot` (or clear the slot) on org edits.
