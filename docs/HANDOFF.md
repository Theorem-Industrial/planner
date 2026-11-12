# Handoff — T03 Slot rules

## Done
- `src/domain/result.ts`: `Result<T, E>` with `ok()` / `err()`. Rule violations return errors; nothing throws for them.
- `src/domain/slots.ts`:
  - `assignSlot(state, slot, id)`, `clearSlot(state, slot)`, `priorityFor(slot | null)`.
  - Helpers: `checkSlot`, `slotOf`, `occupantOf`, `requiredOrgKind`, `focusAreaFor`, `slotsForFocusArea`, `isASlot` / `isFocusSlot` / `isConnectionSlot`.
- Input is a `WeekSlotState`: `{ monday, assignments, items, connections }`. Output is `{ assignments, priorityChanges, displaced, movedFrom }`. The store applies the priority changes and can log `priority_changed` / `slot_changed` events from them.
- Error codes: `not_found`, `item_not_open`, `wrong_org_kind`, `connection_slot_needs_connection`, `item_slot_needs_item`.
- 33 new tests cover each rule, including: displaced from A → C, displaced from B → C, clearing → C, the wrong-kind rejections in both directions, moves, other weeks left alone, and no mutation of the input. Lint, typecheck and tests (106) pass.

## Decisions
- **The functions return priority changes, not updated items.** That keeps them pure and free of clocks (no `updated_at`). The store applies the changes.
- **Done or dropped items can't be assigned** (`item_not_open`). Ones already in a slot stay there as history.
- **B1–B9 don't require a named focus area.** The architecture says "up to 3", so an unnamed F2 still accepts B4–B6.
- **A moved item gets `carried: false`.** A no-op re-assign to the same slot keeps the existing record.
- **Clearing an empty slot succeeds** and changes nothing.
- A displaced or cleared connection just leaves its slot. Connections have no priority.
- `priorityFor` maps B10–B14 to B for consistency, but connections never get priority changes.
- Assignments for other weeks are passed through untouched.

## Stubbed
- Nothing.

## Found while working
- None.
