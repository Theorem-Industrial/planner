# Handoff — T16 Item detail

## Done
- `ItemDetail` (`src/features/items/item-detail.tsx`): bottom sheet on iPhone, right-hand side panel on desktop. Edits title, notes, org, target date and status; Save sends only changed fields. Shows priority and move count, plus a History list (newest first).
- History wording in `src/features/items/history.ts`; moves read "pushed from Nov 12 → Nov 14".
- `updateItemAction` (zod-validated) returns the item and its events. Items pages load all events and pass them grouped by item.
- Items rows have a "Details" button that opens the panel.
- `Sheet` got a `side` prop for the desktop side panel.
- RTL tests: edit each field, a move shown in history (after saving and when opened), error and no-op save, opening from a row.
- lint, typecheck and tests pass. `supabase/` untouched.

## Decisions
- Priority is read-only in the panel (it follows the slot, per ARCHITECTURE).
- A separate "Details" button, not a clickable title, because the title is the done-checkbox label.
- History only has events the store records; a detail opened from the list shows events loaded at page load, updated from the save result afterwards.

## Stubbed
- None.

## Found while working
- Day and Week views don't open the detail panel yet.
- Not run: `pnpm build` or a visual check of the side panel.
