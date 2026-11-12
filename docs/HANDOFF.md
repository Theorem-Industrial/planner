# Handoff — T13 Week drag and drop

## Done
- `@dnd-kit/core` added (client-only, no network calls).
- `src/features/week/drop.ts`: pure `dropToCommand` (drop on slot → `assignSlot`, drop on clear zone → `clearSlot`, own slot/outside → nothing) and `nextDropId` (keyboard order). Unit tests in `drop.test.ts`.
- Week view: occupied slots get a drag handle ("Pick up X from A1", desktop only, `md:` up). Drop on any slot assigns it (store moves it, displaces the occupant to C, enforces A business/personal rules). A "clear" drop zone appears while dragging.
- Keyboard: focus handle, Space picks up, arrows step through A1…B14 then the clear zone, Space drops, Esc cancels. RTL tests: valid move, wrong-kind rejection (inline error), clear via keyboard.
- lint, typecheck, tests (367) and `pnpm build` pass.

## Decisions
- Separate drag handle rather than dragging the whole slot button, so Space on the button keeps opening the Move to… sheet and clicks aren't swallowed.
- Keyboard targeting uses slot order, not screen geometry (arrows = next/previous slot), which is deterministic and testable in jsdom.
- Rule errors from a drop show in the page-level alert; the toast for displacement/clear is reused.
- dnd-kit's live region also has `role="status"`, so the displacement test now finds the toast by text.

## Stubbed
- None. Mobile still uses the Move to… sheet only.

## Found while working
- Updates are still not optimistic (server result applied after the action).
- A connection dragged onto a non-connection slot (or an item onto B10–B14) is only rejected by the store; no drop-target highlighting for invalid targets.
- Dependency added: `@dnd-kit/core` (flagging per CLAUDE.md; no external network use).
