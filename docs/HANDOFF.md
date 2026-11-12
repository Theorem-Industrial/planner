# Handoff — T05 Day plan logic

## Done
- `src/domain/day.ts`:
  - `suggestTop3(items, assignments, date)` uses the §1 order: overdue A, A due today, other A, B due/overdue, other B by focus area. `rankCandidates` returns the full ranked list with buckets, so the UI can use it for swap hints.
  - `draftDayPlan`, `redraftDayPlan` (drafts only), `confirmDayPlan`, `swapEntry` (any open item or free text, at any position 1–3) and `setFreeTextDone`.
  - `signalNoise(plan, items, date)`, `completedBy`, `entryDone` and `isFlagged`.
  - `weekTrend(plans, monday, items)` returns 7 days `{date, value, flagged}`, the `average` and the `flagged` dates.
- 37 new tests. They pass in UTC+14 and UTC−11 too. Lint, typecheck and tests (187) pass.

## Decisions
- **A/B comes from the slot, not `item.priority`.** The suggestion reads the slots of the week that contains `date`, so Sunday belongs to the week before. It covers open items in A1–B9 only. Connections and C items are never suggested, so a thin week gives fewer than 3.
- **Ties:** in "overdue A" and "B due/overdue", the earliest target date comes first, then slot order. Every other bucket uses slot order (A1→A4, B1→B9 = F1→F3). Slots are unique, so the order is always fully determined.
- **`weekTrend` takes `items` as a 3rd argument.** The task signature was `(plans, monday)`, but working out signal:noise needs to know when each item was completed.
- **Values are fractions from 0 to 1,** not percentages. The flag is strictly `< 0.5`, so exactly 50% isn't flagged.
- **"No plan" (null):** no plan, a draft, a confirmed plan with no entries, or a plan dated another day. Null days don't count toward the average. If no day has a plan, the average is null.
- **The denominator is the number of entries** (≤ 3), so a confirmed 2-entry plan with 1 done gives 50%.
- **Item entries take done from the item:** `status === done` and `completed_at` on or before the date, in the local zone. The entry's `done` flag only matters for free text. `setFreeTextDone` rejects item entries.
- **Swapping keeps the status.** Swapping on a confirmed plan leaves it confirmed. Duplicates are rejected, and so are items that aren't open.
- **An empty plan can't be confirmed.** Confirming twice is a no-op.

## Stubbed
- Nothing.

## Found while working
- The note from T04 still stands: `editItem` doesn't re-check the A-slot org rule.
