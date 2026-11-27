# Handoff — P7 import script built (not run), queue reordered, P4c queued

## Done
- **docs/TASKS.md** (Nick approved the edit, 2026-11-27): open order is P7, P4c, P8, P5, P6, P9, P10. P4c (status-column kanban, migration 0003) added after P7. P10 is the nightly export Action, split out of P7 because it needs P6's `/export`.
- **P7 import** built, tested on local D1, **not run against remote**. Nothing deployed.
  - `packages/domain/src/import/`: `legacy.ts` (old file → plan), `notion.ts` (CSV → plan), `sql.ts` (plan → INSERT OR IGNORE), `ids.ts`, `run.ts`. Tests beside them, plus `apps/web/src/store/import-d1.test.ts` on a local D1.
  - `scripts/import-legacy.ts`, run as `pnpm import:legacy …`.

## Run it (Nick)
1. Apply migration 0002 to remote first: `scripts/apply-migrations.sh` (the script refuses otherwise).
2. Dry run, nothing contacted or written:
   `pnpm import:legacy --legacy .data/planner.json --notion ~/Downloads/todo.csv`
3. Optional rehearsal on local D1: `cd apps/web && pnpm exec wrangler d1 migrations apply planner --local`, then add `--apply --local`.
4. The real one: same command with `--apply --remote`. It prints the summary, checks the columns, asks y/N, then reports rows inserted per table. Run it again: every line must say 0 inserted.
- Either source can be left out. Notion rows are idempotent by their ID/URL column if present, else by title + org + due date.

## Mapping decisions
- Monday week → the Sunday-start week containing that Monday (Sunday = Monday − 1).
- One old item in several weeks → one row per week. Chained with `carried_from`/`carried_weeks` only where the old assignment was `carried` and last week's row exists. Earlier rows stay open; the last row takes status, `completed_at` and `move_count`.
- Old B1–B9 → B6–B14; old B10–B14 (connections) → B1–B5 as items (name = title, note = `sub`, done → done). A1–A4 unchanged. Rank comes from the lane position.
- Never-slotted items and connections → backlog C rows (no week). An item displaced to C and still open also gets a backlog row, so its C state survives.
- Events move to the item's current row; `target_moved/changed` become `due_moved/changed`; slot values in `slot_changed` are renumbered.
- Weeks stay `open`: P6 will snapshot them. Day plans and board checks are not imported (reported as warnings).
- Only schema **version 1** files are accepted (the Monday-week format). Version 3/4 files are refused with a message. I couldn't see your real file (`.data/` isn't in this checkout), so check its `version` field.

## Assumptions to confirm
- **Notion export is the CSV export.** Column names are matched loosely (Name/Title/Task, Status, Due date, Category/Org/Project, Notes, ID/URL, Created). No real export seen. Dates like "November 12, 2026" are read; unknown orgs become `personal` and are counted in the warnings.
- Orgs not in truda/theorem/arena/personal (and `ti`, `me`) are not guessed beyond that.

## Added
- Dev dependency `tsx` (runs the script; no network calls). `import:legacy` script in package.json.

## Found while working
- `pnpm typecheck` doesn't cover `scripts/`. I checked `import-legacy.ts` once by hand with tsc (clean). Consider a scripts tsconfig.
- P4c changes the status values (migration 0003). P7 writes `open/done/dropped`, which P4c must keep valid or map; P7 runs first so this is safe now.
- P4c replaces the A/B/C lane columns; I haven't re-read DIRECTIVES §3c against it. Check for a conflict before starting P4c.
- Remote `wrangler d1 execute --file` with a `;` inside a note string should be fine (the SQL is parsed, not split), but only a real remote run proves it; the dry run lets you eyeball the rows first.
