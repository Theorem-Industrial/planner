# Handoff — T02 Domain basics

## Done
- Added `zod` (4.6, no network calls).
- `src/domain/dates.ts`: `isoDate(Date)`, `mondayOf`, `weekDays`, `addWeeks`, plus `addDays`, `weekday` (1 = Mon … 7 = Sun), `daysBetween`, `compareDates`, `isIsoDate`, `isOverdue`. All work on `YYYY-MM-DD` strings.
- `src/domain/orgs.ts`: `ORGS` (id, label, kind), `ORG_IDS`, `isOrgId`, `getOrg`, `orgKind`, `orgsOfKind`.
- `src/domain/types.ts`: zod schemas and inferred types for Item, Week (focus areas, board check), SlotAssignment, Connection, DayPlan (entries), ItemEvent, plus `SLOTS`, `A_SLOTS`, `B_SLOTS`, priorities and statuses.
- Tests: 71 new tests covering Sunday→Monday, year boundaries, leap days, DST weeks in New York and Amsterdam (TZ is switched inside the test), overdue logic, and accept/reject cases for every schema. Lint, typecheck and tests all pass.

## Decisions
- **Only `isoDate()` reads the local zone.** All other date arithmetic runs on UTC midnights, so DST can't shift a day.
- `isOverdue` means strictly before today. Due today isn't overdue, and no date is never overdue.
- Bad date strings throw `RangeError`. These are programmer errors; user input goes through `isoDateSchema` first.
- `weekDays(monday)` throws if it isn't given a Monday. `weekSchema.monday` must be a Monday.
- Item follows §5, so it has **no `slot` field**. §1 lists one, but the slot lives in SlotAssignment. Getting an item's slot is a lookup.
- A DayPlan entry has exactly one of `item_id` or `text`, the other is `null`. Positions are unique, with at most 3 entries.
- ItemEvent `from`/`to` are `string | null`, holding a date, priority, status or slot.
- Timestamps are ISO 8601 with an offset. IDs are non-empty strings, with no UUID requirement yet.
- The schemas don't enforce uniqueness across records (one slot per item per week). That's for the T03 slot rules and the store.

## Stubbed
- Nothing.

## Found while working
- None.
