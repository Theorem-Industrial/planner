# Handoff — D1 decision recorded, P-series queued, P1 prepared

## Done
- `docs/DECISIONS.md` created: D1 + Access, Supabase retired, 2026-11-22.
- `BLOCKED.md` moved to `attic/BLOCKED-2026-11-14.md` (can't `rm`).
- `docs/TASKS.md`: T18–T21 removed, P1–P8 added from DIRECTIVES §9 (nothing invented). The code-vs-DIRECTIVES reconciliation is listed as items (a)–(h) inside P2.
- `docs/ARCHITECTURE.md`: banner says DIRECTIVES wins; full rewrite happens in P2.
- P1 prep: `deploy/hello/wrangler.jsonc`, `deploy/hello/worker.mjs`, `scripts/deploy-hello.sh`. Nothing deployed, no login.
- No application code changed.

## Decisions / conflicts to know
- DIRECTIVES says the store contract suite must pass "unchanged", but it encodes the old rules (Monday weeks, B10–B14 connections, carry by assignment). It has to be updated first; P2(g).
- P2 split into P2a–P2g (Nick approved, 2026-11-22). P2a updates the contract suite first, with new-rule cases gated until P2b–P2d enable them.
- Nick decided (2026-11-22): keep notes, move_count, dropped status and item events; don't rebuild or remove them.
- Day plan / top-3 code is DIRECTIVES §11 (not v1). Kept dormant; Day, Items and Review leave the nav in P4.
- P1 is a runner-visible `- [ ]` task but needs your Cloudflare credentials. If the runner picks it up it should stop as BLOCKED.

## Proposed edits to files I can't touch
- `CLAUDE.md`: drop the Supabase/Docker/pgTAP sections, the Monday/slot rules, and "read ARCHITECTURE first" (point to DIRECTIVES).
- `scripts/run-tasks.sh`: remove the supabase test lines.
- `.claude/settings.json`, `.env.example`: remove dead supabase entries.

## Found while working
- Sandbox denied `git remote -v`, `git branch -a` and one `cat package.json` chain; may affect pushing.

## P1 Next.js-on-Workers measurement (2026-11-22)
- Added devDeps `@opennextjs/cloudflare` and `wrangler`; `pnpm-workspace.yaml` allows build scripts for esbuild and workerd only; `cf:build` script; `open-next.config.ts`; root `wrangler.jsonc` (worker `planner-next-test`, workers.dev only, no routes, `PLANNER_STORE=memory` because the file store can't run on Workers); `scripts/deploy-next-test.sh` (build, dry run, y/N).
- Dry run: Total Upload 6526.53 KiB, gzip 1341.82 KiB (worker.js 6.4 MB). Limit (limits page, modified 2026-11-19): 64 MiB uncompressed, no compressed limit, startup 1 s, CPU 10 ms/request, 100,000 requests/day.
- Nothing deployed. `~/.cf-env` not read.
- Pre-existing: 2 `day-view` tests still fail (unrelated).

## P2a done: contract suite updated first (2026-11-22)
- `src/store/contract.ts` has rule gates. `gated(task, ...)` cases are the new DIRECTIVES rules and are skipped until their task lands; `legacy(task, ...)` cases encode a rule being replaced and run until then. When a task lands it adds itself to `LANDED` and deletes its legacy cases (Sunday weeks flip the `W1`/`W2`/`W3` constants automatically).
- Check: `CONTRACT_ENABLE=all pnpm test` (or `P2b,P2c`). All 7 gated cases fail on both stores there, so they test the new rules. Other failures in that run are only the suite's own week constants moving to Sundays.
- Gated cases:
  - **P2b:** Sunday-start week with `start_date`, `end_date` (Saturday) and `id`; `not_a_sunday` error code.
  - **P2c:** B1–B5 hold ordinary items with a `sub` line; B6–B14 (including B10–B14) take ordinary items.
  - **P2d:** items have `week_id`; carry-over makes new rows with `carried_from` and `code` and leaves old rows untouched; chained carry (`carried_weeks` = 2); a repeated start re-adds nothing.
- Legacy cases (retire when the task lands): "empty week shape" and "not a Monday" (P2b); "connections only in B10–B14" and the whole connection-entity block (P2c); carry-by-assignment (P2c and P2d).
- Assumed names the later tasks must follow or change in the gated cases: `not_a_sunday`, `start_date`/`end_date`/`id` on weeks, `week_id`, `code`, `carried_from`, `carried_weeks`, `sub`. Tests that assert the old `assignments` shape stay active; P2d rewrites them when it defines the new week-item API.
- **Open:** DIRECTIVES calls it `due_date`; the code has `target_date` (with the move_count rule). Not gated. P2d should decide whether `due_date` is a rename of `target_date`; I suggest yes.
- Fixed a date-dependent test: `day-view.test.tsx` used the real clock, so completing an item on 2026-11-22 never counted for the 2026-11-12 plan. The clock is now pinned. This explains the 2 failures noted earlier. Test-only change.
- lint, typecheck and tests green: 397 passed, 14 skipped (the gated cases, 7 per store).

## P2b done: Sunday weeks in America/Chicago (2026-11-22)
- `dates.ts`: `sundayOf`, `weekEnd`, Sunday-based `weekDays`; `isoDate()` now reads the Chicago date (works the same on a UTC Workers runtime); `localIsoDate()` is for chrono-node's local-field Dates (quick-add).
- `Week` is now `{ id, start_date (Sunday), end_date (Saturday), focus_areas, board_check }`; `startWeek` returns `not_a_sunday`. `SlotAssignment.monday` and the store method parameter names keep the old name until P2d replaces assignments; they now hold the Sunday date.
- Contract: P2b cases are active, legacy ones deleted, W1/W2/W3 are Sundays. Fixtures in day, review, week and types tests moved to Sunday weeks; Review day labels now start with Sun.
- Routes `app/week/[monday]` and `app/review/[monday]` keep their folder names (now take a Sunday); rename with the P4 page rework.
- **Local data:** an existing `.data/planner.json` has Monday weeks without `id`, so the file store will reject it as invalid. P7's import handles old files; do not use the old file with the app until then.
- Tests: 396 passed, 10 skipped (P2c/P2d gated cases).

## P2c done: B1–B5 connections, B6–B14 focus areas, connections as items (2026-11-22)
- `slots.ts`: `CONNECTION_SLOTS` = B1–B5, `FOCUS_SLOTS` = B6–B14 (F1 B6–B8, F2 B9–B11, F3 B12–B14). Any open item fits any B slot; the A org rule is unchanged.
- Retired the `Connection` entity: type, schema, `createConnection`/`getConnection`/`listConnections`/`updateConnection`/`deleteConnection`, `connection_slot_needs_connection`, `item_slot_needs_item`, `connections` in `WeekSlotState`/`PlannerState`/file store.
- Items gained `sub` (required string, default ""): `createItem`, `updateItem`/`editItem` accept it. For a B1–B5 connection the person is the title and the ask is `sub`.
- Quick-add: `!b1`…`!b14` all parse as B with no error (the `connection_slot` error is gone); `!b15` is a bad slot. Tests updated.
- Week view: new section order is A, B · Connections (B1–B5), B · Focus areas (B6–B14); the assign sheet creates an item with "Connection name" and "Connection ask" (`addItemToSlotAction`). The per-row done checkbox for connections is gone; P4 adds checkboxes for every row.
- `day.ts`: the top-3 suggestion now treats B1–B14 alike (slot order); dormant until the daily-tracking feature.
- Contract: P2c cases active, legacy ones deleted. Carry-by-assignment legacy case now uses items for connections and stays until P2d. Remaining gated cases are P2d only; all 3 fail on both stores under `CONTRACT_ENABLE=all`.
- Tests: 397 passed, 6 skipped (the P2d gated cases). lint and typecheck clean.
- P2d next. Reminder from Nick (2026-11-22): in P2d rename `target_date` to `due_date` everywhere, keep the move_count rule (increments only when the date moves later).

## P2d done: week-scoped items, carry-over as new rows, due_date (2026-11-22)
- **Items** now have `week_id` (null = not yet in a week), `code` (the slot they hold in their week, null = C), `carried_from` and `carried_weeks`. Slot assignments are no longer stored: `assignmentsOf()` derives them from `week_id` + `code` (read model `SlotAssignment { start_date, slot, item_id, carried }`, `carried` = row has `carried_from`).
- **Carry-over** (`startWeek`): every OPEN slotted item of the latest earlier week gets a NEW row in the new week (same slot, `carried_from` = old id, `carried_weeks` + 1, a `created` event). Old rows are never touched, so a closed week's contents and signal inputs don't change. A second `startWeek` adds nothing; cleared/reassigned/edited carried rows stay as they are. An open item whose org no longer fits its A slot is simply not carried (before, its old row was demoted to C; that mutated history).
- **Assigning** an item with no week puts it in that week. An item that belongs to another week can't be assigned (`item_in_other_week`); the week page only offers items with no week or in this week.
- **Rename:** `target_date` → `due_date` everywhere (also `setDueDate`, filters `due_from`/`due_to`/`no_due_date`, event kinds `due_moved`/`due_changed`, UI "Due date"). move_count rule unchanged (only a later date counts). `monday` → `sunday` in store/UI parameter names; `SlotAssignment.monday` → `start_date`. `app/week/[monday]` and `app/review/[monday]` folders kept for P4.
- **File store** schema version is now 2 (no `assignments`); a version-1 file gives the clear "not supported" error. P7 imports old data.
- **Kept:** notes, move_count, dropped status, item events.
- **Tests:** contract suite has no gates left (all 3 P2d cases active on memory and file stores); `week.test.ts` rewritten for week-scoped rows, including "a closed week's rows and A-done counts never change after carry-over" and a two-week chain (`carried_weeks` 2). 410 passed, 0 skipped.
- **Decision to confirm:** `week_id` is nullable so backlog (C) items can exist before any week; DIRECTIVES says every item has a week_id. P4 can decide whether the Everything-else list is per week.
- Not started: P2e.

## P2d fix and P2e done (2026-11-22)
- **P2d fix:** an open slotted item whose org no longer fits its A slot is now carried into the new week as a C row (`code` null, priority C, `carried_from` set, `carried_weeks` + 1) instead of being dropped; its old row is unchanged. Test in `week.test.ts`.
- **P2d gap closed:** my P2d summary skipped part of item (f). Added now: `key_result_id` on items (null by default; no way to set it yet, P5 adds the link), `Objective` and `KeyResult` zod schemas, and the `WeekSnapshot` schema (all in `types.ts`).
- **`src/domain/signal.ts`** (pure, 34 tests): `weeklySignal` (done A / total A in the week, percent; null with no A items; off focus under 50), `weekCounts` (A/B/C done and total), `quarterSignal` / `annualSignal` / `periodSignal` (average of weekly signals: snapshot for closed weeks, live items for the current one; weeks count in the period their Sunday falls in; future weeks and weeks with no signal are left out), `keyResultProgress` / `objectiveProgress` (capped 0–100, average).
- **Snapshots:** `snapshotWeek`, `snapshotsDue` (only weeks whose Saturday has passed and that have none; returns [] once stored; never closes the current or next week), `snapshotMatches` (stored snapshot equals the signal recomputed from items), `recalculateSnapshot` (for "Edit this week": same `closed_at`, new numbers, `corrected_at` set).
- **Not wired yet:** nothing stores snapshots or runs them on app load. That is P6 (store methods plus app-load hook) and P2g (D1 tables). The week "status/closed_at" of DIRECTIVES §5 is derived: a week is closed when it has a snapshot.
- **Legacy rename:** `signalNoise` is now `dayTop3Share` (kept, marked legacy for DIRECTIVES §11 daily tracking). The Review screen still shows it under its old "signal:noise" wording.
- Tests: 447 passed. lint and typecheck clean. P2f not started.

## Navigation change recorded (2026-11-25, docs only)
- Nav is Summary | Calendar | Weekly Focus | All Tasks. DIRECTIVES §3 rewritten (3a Summary, 3b Calendar, 3c Weekly Focus, 3d All Tasks, 3e design rules); `board_check` removed from the §5 weeks model; P4/P5 rewritten, P9 (Calendar views) added after P8, `board_check` removal added to P2g and a note to P7. No code changed.
- **Open, needs your call before P2g:** the §5 D1 schema has no day-plan table, but the store interface and contract suite still have day plans (`getDayPlan` and friends). The D1 store can't pass the contract suite with them. Proposal: remove the day-plan methods, types and contract cases in P2g together with `board_check`, and let P4 delete the Day/Review UI and `dayTop3Share`. Not changed.
- **Open:** DIRECTIVES no longer says which tab opens first; I left Summary as the first tab and Weekly Focus opening on the current week. Say if the app should open on Weekly Focus instead.

## P2f done: repo restructure (2026-11-25)
- `packages/domain` (`@planner/domain`): all of the old `src/domain` plus the store interface, memory store and contract suite (`src/store/`). `apps/web` (`@planner/web`): Next app, `src/features`, `src/ui`, file store and `getStore()`. `apps/api` and `migrations/` hold a README each (placeholders for P6 and P2g). Files were moved with `git mv`, so history follows them; no behaviour changed.
- **One Worker:** the API will be a Next route handler in `apps/web` calling code in `apps/api`. Reasoning in `docs/DECISIONS.md`.
- **Commands (from the repo root):** `pnpm lint`, `pnpm typecheck` (runs in every package), `pnpm test` (447 tests, one Vitest config for the whole repo), `pnpm build` (Next), `pnpm cf:build`. All pass.
- **OpenNext dry run** via `scripts/deploy-next-test.sh` (answered `n`, nothing deployed): 6522 KiB / 1341.83 KiB gzip, same as P1. The script now runs from `apps/web`; `wrangler.jsonc`, `open-next.config.ts` and `.open-next/` live there.
- Imports: `@planner/domain/...` for the domain package, `@/...` for `apps/web/src`. Root `pnpm-workspace.yaml` lists `apps/*` and `packages/*` (and keeps the esbuild/workerd build approval). Root `eslint.config.mjs` sets `settings.next.rootDir` to `apps/web/`.
- `docs/ARCHITECTURE.md` rewritten to match DIRECTIVES and this layout.
- **Proposed edits to files I can't touch:** `CLAUDE.md` still names `src/domain/` and `src/store/` and the old env section; update to `packages/domain/` and `apps/web/src/store/`. `scripts/run-tasks.sh` needs no change (it runs root `pnpm lint/typecheck/test`).
- Not started: P2g.

## P2g done: D1 schema and store (2026-11-25)
- **Removed first (decided today):** day plans and board check are gone from the `PlannerStore` interface, contract suite, memory/file stores, `Week` type and the D1 schema. The Day and Review screens are moved to `attic/removed-v1/` (they can't run without day plans); tabs are Week and Items until P4; `/` redirects to `/week`. The week page shows the board check as a static line. `day.ts` (`dayTop3Share`, `DayPlan` types) stays as legacy until P4. File store schema version is now 3.
- **`migrations/0001_core.sql`**, **`apps/web/src/store/d1-store.ts`**, test helper `d1-test-db.ts`, `wrangler.test.jsonc` (local D1 for tests only).
- **Tests:** the FULL contract suite passes on memory, file and a LOCAL D1 (wrangler `getPlatformProxy`, in-memory, no remote, no `.env`, no credentials). Extra D1 tests cover the schema (tables, no `board_check`, `updated_at` everywhere, foreign keys and checks), UUID ids, atomic batches, focus areas on the week row, and old rows staying byte-identical after carry-over. `getStore()` tests cover D1 selection. 457 tests pass; lint, typecheck and `pnpm build` pass.
- **Wrangler:** `apps/web/wrangler.jsonc` has the D1 binding `PLANNER_DB` (database `planner`, id from Nick, `migrations_dir` `../../migrations`) and `PLANNER_STORE=d1`. OpenNext dry run (not deployed): 6439.5 KiB / 1324.25 KiB gzip, bindings listed.
- **Not done, needs Nick:**
  1. Apply the migration to the remote DB: `scripts/apply-migrations.sh` (lists pending, asks y/N, then `wrangler d1 migrations apply planner --remote`). I did not run it.
  2. Careful: the Worker config is still named `planner-next-test` but now binds the REAL `planner` database, so a deploy writes real data. Rename or confirm before deploying.
  3. P1's open point: after 1 and a deploy, measure CPU per request on `/week` and `/items` against D1 (`wrangler tail`) and revisit the hosting decision if over 10 ms. I could not measure it without a deploy.
- **Found while working:** `getStore()` now imports `@opennextjs/cloudflare` (moved from devDependencies to dependencies of `apps/web`). `week_snapshots`/`settings` and objective/key-result rows have tables but no store methods yet. `CLAUDE.md` (updated by you) still lists the old slot numbers and day/board-check rules in "Domain rules".
- Not started: P3.

## P3 done: Cloudflare Access in front of app and API (2026-11-25)
- `apps/web/wrangler.jsonc`: Worker `planner`, `workers_dev` false, `preview_urls` false, custom domain route, Access values in `vars`, D1 binding, `main` = `worker.ts`, assets `run_worker_first` with `html_handling`/`not_found_handling` none (OpenNext requires them).
- `worker.ts` + `src/access/` (`verify-access.ts`, `worker-handler.ts`): JWT check on every request, fail closed. 26 tests (valid token passes; wrong aud, wrong issuer, expired, not-yet-valid, wrong email, missing email, missing header, wrong key, tampered, `alg: none`, HS256, JWKS failure, missing or malformed vars all 403; JWKS mocked with a local key set; bypass rules; wrangler config assertions; the Worker never reaches assets or the app on a denied request).
- Manifest: route handler plus one `<link rel="manifest" crossorigin="use-credentials">` in the layout (tested).
- `scripts/deploy.sh` replaces `deploy-next-test.sh` (moved to `attic/`). It refuses unless the name is `planner`, `workers_dev` is false and no bypass var is in the config; then OpenNext build, dry run with size, y/N, deploy. Dry run result (not deployed): 6328.6 KiB / 1299.6 KiB gzip, `jose` included.
- Tests 483, lint, typecheck and `pnpm build` pass. I did not read `~/.cf-env` or deploy.
- **Your steps:** (1) `scripts/apply-migrations.sh` if you have not yet; (2) `scripts/deploy.sh`; (3) open https://planner.theoremindustrial.com on laptop and iPhone: you should get the Access PIN page, then the app; (4) check a request without Access is refused (the Worker only answers on the custom domain). The old `planner-next-test` Worker, if deployed, can be deleted in the dashboard. Remember D1 CPU measurement from P1/P2g.
- **Local dev with the Worker:** put `ACCESS_DEV_BYPASS=1` in `apps/web/.dev.vars` (git-ignored; I did not create it).
- **Open:** service-token handling for `/api/v1` and the nightly backup (see DECISIONS).
- Not started: P4.

## P4 done: navigation and Weekly Focus (2026-11-25)
Local only; not deployed. Tests 483, lint, typecheck, `pnpm build` and the OpenNext dry run pass. I also started the production build locally and checked that `/week` redirects to this week and that `/summary`, `/calendar`, `/items` and the manifest return 200 with the expected content.

**What to click** (run `pnpm dev`, open http://localhost:3000; local dev uses the file store at `.data/planner.json`; if you have an old file from before P2 it will be refused, so move it aside first):
1. **Tabs:** Summary, Calendar, Weekly Focus, All Tasks. `/` lands on Weekly Focus. Summary and Calendar say "coming".
2. **Add:** in "Add an item", type a title, pick a category, an optional due date, and a slot (or "C: no slot"), then Add item. It appears in its table (or the C list) with category and due day as text. Try a personal item into A1: you get an error and nothing is created.
3. **Complete:** tick a checkbox. The title is struck through, the table's "n / m done" and the signal card update; untick undoes it. With fewer than half the A items done the card says "Off focus" in text.
4. **Edit:** press Edit on a row (title, sub line, category, due date, status, notes; history below).
5. **Move:** click a row's title to open "Move to…", pick an item, or add a connection (B1–B5 take a person and an ask). On a desktop, drag the ⠿ handle; keyboard: Space, arrows, Space.
6. **Carry over:** add an A item and leave it unticked, then press → to open next week. The item is there as a new row marked "Carried · 1 week"; the original stays in this week. (Weeks are copied when they are first opened, so tick things off before you open next week.)
7. **Week picker:** ← / → move between weeks, "All weeks" lists each with its date range and signal %, "Back to this week" appears on any other week. You can't go past next week.
8. **Past weeks:** ← appears once an earlier week exists (a fresh install has only this week and next week). A past week says "This week has ended, so it is read only" with everything disabled; "Edit this week" unlocks it, "Lock this week" locks again.
9. **Board check:** the line under A1–A2 is only a reminder: no buttons or fields.
10. **All Tasks:** every open item across weeks, backlog included, one row per task; filter chips by category; Mark done, Drop, Details.

**Needs your attention**
- The deployed site's data lives in D1; migrate the first time (`scripts/apply-migrations.sh`) before deploying this build.
- Gaps listed in DECISIONS (snapshots/`corrected_at` need P6; early next-week carry-over wrinkle; OKR card and Summary/Calendar are placeholders).
- Removed Day and Review screens and the top-3 code are in `attic/removed-v1/`.
- Not started: P5.

## P4b done: Weekly Focus kanban board (2026-11-25)
Local only; not deployed. 555 tests, lint, typecheck, `pnpm build` and the OpenNext dry run pass (6400 KiB / 1311 KiB gzip). Decisions are in DECISIONS ("Weekly Focus is a kanban board"). **Apply the new migration (`scripts/apply-migrations.sh`) before deploying**: it adds `items.rank`.

**What to click** (`pnpm dev`, http://localhost:3000/week):
1. **Columns:** A (A1–A4), B (Connections B1–B5, then three focus areas), C, Done. On a phone they stack. Each group shows done / total; A and B show "n / 4" and "n / 14 positions used".
2. **Add** a few items (A1–A2 business, A3–A4 personal, some B, some C). Empty positions are dashed buttons: click one to pick an item for it.
3. **Reorder:** drag a card (mouse: grab anywhere on the card or the ⠿ handle, move a few pixels) onto another position in the same column: the two cards swap. Dragging a personal card into A1 is refused with a message; a taken position in another column is refused ("A1 is taken by …"). Drop on the column background to use the first free suitable position; a full column says so.
4. **Between columns:** drag a card from C into A or B, from A to B, back to C (it becomes C and lands where you drop it: on a C card = before it, on the column = last), and onto Done (marks it done; a done A item still counts toward the signal and its position stays taken, shown greyed in the lane). Drag a card out of Done to reopen it.
5. **C order:** drag C cards up and down; reload: the order stays.
6. **Keyboard:** Tab to a card's ⠿ handle, Space to pick up, arrow keys to choose a position (A positions, B positions, C cards, the C column, Done), Space to drop, Escape cancels.
7. **Touch (iPhone):** press and hold a card for about a quarter second until it lifts, then drag; swiping normally scrolls the page. Near the screen edge the page auto-scrolls. I could not test this on a real iPhone: please try it and tell me if the delay feels wrong (it is `BOARD_SENSOR_OPTIONS` in `board.tsx`).
8. **Past weeks:** read only (no handles, no drops) until "Edit this week".

**Notes**
- The old "click an occupied row to open Move to…" is gone; empty positions still open the assign sheet. Use drag or the keyboard to move cards.
- Done cards are ordered newest first and cannot be hand-ordered.
- Not changed: carry-over timing, the OKR card placeholder, snapshots (P6).
- Found while working: local `.wrangler/` state had been committed in earlier commits; now untracked and ignored (history unchanged, nothing was pushed).
- Not started: P5.

## P4b amended: ranked lanes, row-major B grid, subcategories (2026-11-25)
Local only; not deployed. 644 tests, lint, typecheck, `pnpm build` and the OpenNext dry run pass (6465 KiB / 1329 KiB gzip). **Migration 0002 was rewritten** (still never applied remotely): `migrations/0002_ranked_lanes_and_categories.sql`. Run `scripts/apply-migrations.sh` before deploying; it converts existing slot labels to lane + rank and drops the stored `code` column. Details in DECISIONS ("Rank is the truth…").

**What changed**
- **Rank is the truth.** Items store `lane` and `rank`; the label (A1…B14) is derived. Dropping a card on a position inserts it and renumbers (B9 above B8: it becomes B8, the old B8 becomes B9). A full lane refuses an outside card. History gets a `slot_changed` event for every card that shifted.
- **B grid is row-major**: B6 B7 B8 / B9 B10 B11 / B12 B13 B14; a focus area is a column. The board shows it as a 3 × 3 grid under the three focus-area names. New B items take the next free cell in that order. A1–A4 and B1–B5 unchanged.
- **Subcategories.** Seeded fundraising, executive, finance, sales, product, family, self. A chip on every card/row; "Subcategory" select in Add item and the edit panel; board filter (dims, nothing moves) and "Group C and Done by subcategory"; All Tasks has "Any / None / each" filter chips and "Group by subcategory"; **Settings** (link in the left rail and the phone header) to add, rename, retire; retired ones stay on old items.
- **P9** (calendar) now says day/week reordering within a date writes through the same `moveItem` rank mechanism, so board and calendar agree.

**What to click** (`pnpm dev`, /week):
1. Add several items with "Where: B: next free focus grid cell": they fill B6, B7, B8 across the top row, then B9…
2. Drag the card in B9 onto B8 (or keyboard: ⠿ handle, Space, ArrowUp, Space): it becomes B8 and the old B8 shows B9. Drag a card from B14 to B6: everything between shifts one cell.
3. Drag a card out of a lane: the lane closes up (labels renumber). Fill A1–A2 with business items: a third business card is refused ("No room in the business positions"); a personal card goes to A3–A4.
4. Settings: add "Partnerships", rename "Self", retire "Finance"; then check the Add item select (retired not offered) and a card that still has Finance (shows "Finance (retired)").
5. Board: pick a subcategory in the filter (others dim); tick "Group C and Done by subcategory".
6. All Tasks: the subcategory chips and "Group by subcategory".

**Things to know**
- The file store is now version 4 (lane + rank on disk, no label); version 3 files still load. D1 needs the migration first.
- The delete/clear/sheet paths keep gaps (labels do not move) until the next drag in that lane closes them.
- `category` on an item is the subcategory; the org (Truda…) is `org` in code. UI labels: "Category" = org, "Subcategory" = `category`.
- Not changed: carry-over timing, snapshots (P6), the OKR card placeholder.
- No existing data is moved by the row-major change: B7 keeps number 7, which now sits in the second column of the top row.
