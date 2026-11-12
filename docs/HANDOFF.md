# Handoff — T06 Quick-add parser

## Done
- `src/domain/quick-add.ts`: `parseQuickAdd(input, today)` returns `{title, org, priority, slot, target_date, errors}`.
- Added `chrono-node` (local parsing only, no network calls).
- `src/domain/quick-add.test.ts`: 59 tests: 57 table-driven cases plus 2 extra. Lint, typecheck and tests (246) pass.

## Decisions
- **Tokens are whitespace-separated.** `#org` and `!slot` only count at the start of a token, so `Ship it!` keeps its `!`. A lone `#` or `!` stays in the title.
- **Orgs:** the four ids plus `#ti` (theorem) and `#me` (personal), case-insensitive.
- **Priority:** `!a|!b|!c` sets the priority. A slot sets the priority from the slot. `!b !a1` is an error (`priority_slot_conflict`).
- **Dates:** `+Nd`/`+Nw` and `m/d`, `m/d/yyyy` are parsed by hand. Weekday names go through chrono with `forwardDate`.
  - Only whitelisted words go to chrono (weekdays, today, tomorrow). Otherwise titles like "Plan may trip" or "Call 5 people" would turn into dates.
  - A bare weekday that matches today means a week from now.
  - `m/d` with no year that's already past means next year. Impossible dates (`2/30`) stay in the title.
- **Errors** are typed codes: `unknown_org`, `bad_slot`, `slot_org_mismatch`, `connection_slot`, `duplicate` (second org, slot, priority or date), `priority_slot_conflict` and `empty_title`. Valid fields are still returned alongside errors.
- **`!b10`–`!b14` parse but give `connection_slot`.** Those slots hold connections only (`checkSlot`), so an item can't go there. The task listed `!b1…!b14` as valid syntax, so please say if you'd rather it not error.

## Stubbed
- Nothing.

## Found while working
- Not supported yet: two-word dates (`next fri`, `in 3 days`) and times. Single-token only.
- The note from T04 still stands: `editItem` doesn't re-check the A-slot org rule.
