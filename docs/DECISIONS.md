# Decisions

Newest last. `docs/DIRECTIVES.md` is the source of truth; this file records decisions made on top of it.

## 2026-11-22 — Backend is Cloudflare D1 + Cloudflare Access; Supabase is retired

- **Backend:** Cloudflare D1 (SQLite), one database named `planner`, behind one Cloudflare Worker.
- **Login:** Cloudflare Access (Google, one allowed email). No in-app auth, no user tables.
- **Supabase retired for good.** Nick's earlier "keeping Supabase" message is void. No Supabase, Docker or pgTAP.
- **Why:** $0/month target, web app on laptop and iPhone, single user.
- **Kept:** commits `d55b3cb` (supabase/ moved to attic, ARCHITECTURE for D1) and `0f5ffa8` (DIRECTIVES.md added, draft-sql retired).
- **Superseded:** old T18–T21 (Supabase plan), removed from `docs/TASKS.md` and replaced by P1–P8.
- **Conflict rule:** where `docs/DIRECTIVES.md` and existing code or `docs/ARCHITECTURE.md` disagree, DIRECTIVES wins. The reconciliation list is in the P-series tasks in `docs/TASKS.md`.

## 2026-11-22 — Hosting: keep Next.js on Workers Free (PROVISIONAL)

- **Measured (P1):** `planner-next-test` (OpenNext on Workers Free) deployed fine. Gzip bundle 1341.81 KiB (limit: 64 MiB uncompressed, no compressed limit). Startup 29 ms (limit 1 s). `/`, `/week`, `/items` and `/day/2026-11-22` loaded several times with no Error 1102.
- **Not measured:** CPU ms per request. No numbers were captured, and the app ran on the in-memory store, not D1.
- **Decision rule (DIRECTIVES §1):** if it passes, keep Next. If not, static SPA plus a thin API Worker (Hono or similar). If still blocked, Workers Paid ($5/month) is acceptable.
- **Decision:** keep Next.js, provisionally.
- **Revisit:** re-measure CPU per request against D1 at the end of P2g. If it exceeds the 10 ms Free limit, revisit this decision using the rule above.

## 2026-11-25 — Repo layout: one Worker, pnpm workspace (P2f)

- **Layout:** `packages/domain` (pure TypeScript, no I/O: types, dates, slot rules, carry-over, signal, quick-add, the `PlannerStore` interface, the memory store and the contract suite), `apps/web` (the Next.js app plus the file store and `getStore`, which need Node), `apps/api` (API handler code, placeholder until P6), `migrations/` (D1, from P2g).
- **Why one Worker:** Next.js stays (P1 provisional decision) and OpenNext already produces one Worker that serves pages, static assets and route handlers, so the JSON API is mounted from a Next route handler in `apps/web` and `apps/api` is a code folder, not a second deployable. A separate API Worker would add a second deploy, a second Access policy and a service binding for no gain on the Free plan, and it can still be split out later because the API code is already isolated. The domain package ships TypeScript source (`exports` point at `src/*.ts`) and Next compiles it through `transpilePackages`, so there is no build step to keep in sync. The memory store and contract suite live in the domain package so the future `d1-store.ts` is tested against the same suite; the file store stays in the web app because it uses Node `fs`.
- **Check:** the OpenNext dry run after the move is 6522 KiB uncompressed / 1341.83 KiB gzip, unchanged from the P1 measurement (Workers Free limit: 64 MiB uncompressed).

## 2026-11-25 — Day plans and board check are out of v1; landing page (P2g)

- **Day plans:** dropped from the `PlannerStore` interface, the contract suite, the stores and the D1 schema (out of v1, with the board-check answer). `dayTop3Share` and the rest of `day.ts` stay as legacy domain code until P4 deletes them. The Day and Review screens were removed now (moved to `attic/removed-v1/`) because they cannot run without day plans; the app's tab bar is Week and Items until P4 builds the new navigation, and `/` redirects to `/week`.
- **Board check:** the weekly board check is a static reminder line; `board_check` is gone from the `Week` type, the store and the schema.
- **Landing page:** the app opens on Weekly Focus. Summary is first in tab order but is not the landing page.

## 2026-11-25 — D1 schema notes (P2g)

- **Tables** (`migrations/0001_core.sql`): `weeks`, `items`, `objectives`, `key_results`, `week_snapshots`, `settings` per DIRECTIVES §5, plus `item_events` (item events are kept). No `board_check`, no day plans, no user tables. Every table has a text id (UUIDs from `crypto.randomUUID()`) and `updated_at`.
- **Deviations from the §5 column lists:** `weeks.focus_areas` (JSON) holds the per-week focus-area names that carry over to the next week (§5 only lists names under `settings`); `items.status` (open/done/dropped), `notes`, `move_count`, `code`, `carried_weeks` and `sub` are kept as decided earlier. `weeks.status/closed_at` exist but stay `open`/NULL until P6 writes snapshots. `week_snapshots` and `settings` have no store methods yet (P6 and later).
- **Store:** `d1-store.ts` runs the same domain functions as the memory store and writes each change in one D1 `batch` (a transaction). `getStore()` uses D1 when the Worker has the `PLANNER_DB` binding, or when `PLANNER_STORE=d1`.
- **Tests:** the full contract suite runs against a local, in-memory D1 (wrangler `getPlatformProxy`, Miniflare under the hood, `persist: false`, no remote bindings, no `.env` files).
- **Still open (P1):** CPU per request against D1 has not been measured; that needs the migrations applied and a deploy, which Nick runs.

## 2026-11-25 — Cloudflare Access setup (P3)

- **Access app** (configured in the dashboard by Nick): `planner.theoremindustrial.com`, one-time PIN, policy allows only `nick@theoremindustrial.com`. Team domain `wild-queen-2809.cloudflareaccess.com`; AUD tag `4671b4e9…12ad3` (full value in `apps/web/wrangler.jsonc`). These are public identifiers, so they are plain `vars`, not secrets.
- **Worker:** final name `planner`; `workers_dev` and `preview_urls` are false, so the only way in is the custom domain behind Access. `routes` is the custom domain `planner.theoremindustrial.com`. The D1 binding is unchanged.
- **Defense in depth:** `apps/web/worker.ts` wraps the OpenNext Worker. Every request, static files and API routes included (`assets.run_worker_first`), must carry a valid `Cf-Access-Jwt-Assertion` header or gets a bare 403. `src/access/verify-access.ts` uses `jose` with a cached remote JWKS (10 minute cache) from `https://wild-queen-2809.cloudflareaccess.com/cdn-cgi/access/certs` and checks: RS256 only, issuer `https://wild-queen-2809.cloudflareaccess.com`, audience contains the AUD tag, `exp` and `nbf`, and the `email` claim equals `ALLOWED_EMAIL`. It fails closed: a missing or malformed var, a missing token, a failed key fetch, anything else wrong, all return 403.
- **Local development:** `ACCESS_DEV_BYPASS=1` skips the check, only for requests to localhost, 127.0.0.1 or [::1]. It is read from the environment only (`.dev.vars` or the shell) and a test and `scripts/deploy.sh` both fail if it appears in wrangler config. `next dev` has no Worker, so it never checks.
- **Manifest:** served by a route (`app/manifest.webmanifest/route.ts`) and linked once from the root layout with `crossorigin="use-credentials"`, so the browser sends the Access cookie when it fetches it. (Next's `manifest.ts` file convention adds a bare link instead, so it was dropped.)
- **Not covered yet:** an Access service token (for the nightly backup and `/api/v1`, P6/P7) has no `email` claim, so this strict check would reject it. When P6/P7 need it, allow it for `/api/v1/*` only, by `common_name`, as a recorded change.

## 2026-11-25 — Navigation and Weekly Focus behaviour (P4)

- **Tabs, in order:** Summary | Calendar | Weekly Focus | All Tasks (`/summary`, `/calendar`, `/week`, `/items`). The app opens on Weekly Focus (`/` redirects to `/week`, which redirects to this week). Summary and Calendar are placeholder pages until P5 and P9.
- **Which weeks open:** any week that exists, this week, and next week (pre-planning). Anything further ahead redirects to next week. A past week that was never started is not created: it redirects to this week. Opening this week or next week starts it (idempotent), and starting a week carries over.
- **Read only:** a week whose Saturday has passed opens read only (checkboxes, slots, add form and edit are off). "Edit this week" unlocks it in the page; every server action then sends `unlocked: true`, and without it the actions refuse changes to an ended week. The unlock is a guard against accidents, not security (one user).
- **Known gap, P6:** "Edit this week" is meant to recalculate the week's snapshot and record `corrected_at`. Snapshots are not stored yet, so for now the week's signal is always computed live from its rows. P6 writes snapshots and the correction.
- **Known wrinkle, carry-over timing:** carry-over copies the open slotted items when a week is created. If next week is opened early for pre-planning, items finished later in the current week stay open in next week's copy; clear or complete them there. A "carry again when the week starts" sync is a possible later task.
- **All Tasks:** every open item across all weeks, backlog items (no week) included, one row per task: old rows that a newer carried row replaced are hidden (`currentRows`). Filter by category via the chips; mark done, drop and edit as before.
- **Header cards:** weekly signal from the week's rows (`weeklySignal`), shown as a number, a bar and a text note ("Off focus: under 50%…"). The quarter OKR card shows an empty state until objectives exist (P5).
- **Removed:** the legacy top-3 code (`day.ts`, `DayPlan` types) is deleted (`attic/removed-v1/`).

## 2026-11-25 — Weekly Focus is a kanban board (P4b)

> **Partly superseded the same day** by "Rank is the truth; B grid is row-major; subcategories" below: a drop on a taken position now INSERTS and renumbers instead of swapping, a lane that is full refuses an outside card (`lane_full`, was `slot_taken`), and the focus grid is row-major. Everything else here stands.

- **Columns:** A (A1–A4), B (B1–B5 connections, then focus areas B6–B14 in three named groups), C, Done. This replaces the stacked tables of DIRECTIVES §3c; the data and rules are the same.
- **Position is the slot.** In A and B a card's position is its slot, so dragging it to another position is reprioritising it, and priority follows the slot as before. A and B show every position (empty ones are drop targets that also open the assign sheet); A has four, B has fourteen.
- **What a drop does** (`planDrop` in the UI, `moveItem` in the domain and every store; the UI blocks first, the store refuses again):
  - Free position: the card takes it.
  - Taken position in the SAME column (A on A, B on B): the two cards swap, so reordering never pushes anything to C. Both must pass the slot rules (business in A1–A2, personal in A3–A4); otherwise it is refused and nothing changes.
  - Taken position in ANOTHER column: refused (`slot_taken`). That is the "block drops past capacity" rule: a drag never displaces a card to C.
  - Dropped on a column rather than a position: the first free position that suits the card (A: the right org kind); if the column is full or has no suitable free position, the drop is blocked with the reason.
  - C: frees the slot and the card becomes C. Dropping on a C card puts it just before that card; dropping on the column puts it last. Order among C cards is stored as `items.rank` (1 = top; unranked rows sort after ranked ones). C order is per week.
  - Done: marks the card done. **A done card keeps its slot**, because a done A item must still count in the weekly signal (done A / total A); its position stays taken (shown as a muted "done" row in the lane, and the card sits in the Done column with its slot as the badge). Dragging a done card out reopens it where it lands. Done is ordered by completion time (newest first), not by hand; "reorder" applies to A, B and C.
- **One store method:** `moveItem(sunday, id, { to?: slot | "C", index?, done? })`. It runs the same domain function on memory, file and D1 (one D1 batch, so a drag is atomic), emits `slot_changed` / `priority_changed` / `status_changed` events, and never touches rows of other weeks (an item of another week is refused: `item_in_other_week`). Contract tests cover it on all three stores, including closed-week immutability.
- **Closed weeks:** read only in the UI; the server action `moveItemAction` refuses an ended week unless "Edit this week" is on (same guard as the other week actions). Real snapshot-based closing is still P6.
- **Touch, mouse, keyboard** (dnd-kit core, already in the bundle): touch drags start after a 250 ms press (tolerance 8 px), so a normal swipe scrolls the page; mouse drags start after 6 px so clicks work; keyboard: Space on a card's ⠿ handle, arrow keys to choose a position (A positions, B positions, C cards, the C column, the Done column), Space to drop. The board stacks on a phone (one column under another) and shows two or four columns on wider screens; dnd-kit auto-scrolls while dragging. I could not test long-press on a real iPhone from here; the activation settings are unit-tested and the rest needs a hands-on check.
- **Migration `0002_item_rank.sql`** adds the nullable `items.rank` column. Apply it with `scripts/apply-migrations.sh` before deploying this build. Old local JSON files without `rank` still load (it defaults to null).
- **Bundle:** the OpenNext dry run is 6400 KiB uncompressed, 1311 KiB gzip (about +12 KiB gzip over P4); no new dependency. Note on the limit: Cloudflare's limits page (modified 2026-11-19) now says Workers Free is 64 MiB uncompressed with no compressed limit (the old "3 MiB gzip" cap was removed in September 2026), so there is a very wide margin either way.
- **Housekeeping:** local wrangler/Miniflare state (`.wrangler/`) had been committed by mistake; it is untracked and git-ignored now (it stays in earlier commits).

## 2026-11-25 — Rank is the truth; B grid is row-major; subcategories (P4b amendment)

**Ranking model.** Order is the source of truth and the slot labels are derived from it, never stored as independent text.
- An item in the week holds a `lane` and a `rank` (its 1-based position in the lane). The four lanes: `a_pro` (A1–A2, business), `a_personal` (A3–A4, personal), `b_conn` (B1–B5, the connections), `b_focus` (B6–B14, the focus grid). The label is `slotAt(lane, rank)` (`packages/domain/src/lanes.ts`). The D1 `items` table has `lane` and `rank` and no `code` column; the file store writes lane and rank and derives the label on load (it still reads version 3 files); the memory store keeps the derived `code` on each item and every write sets lane, rank and code together. A contract test checks `code === slotAt(lane, rank)` after every kind of move.
- Why lanes rather than one rank per column: the A rule (A1–A2 business, A3–A4 personal) and the split between connections and the focus grid are real groups with their own capacity (2, 2, 5, 9). A single rank per column could not say that the first two A items must be business items.
- **Moving a card inserts it** at the position it is dropped on and renumbers the lane. Moving the item labelled B9 above the one labelled B8 makes it B8 and the old B8 B9; a longer move shifts every card it passes; the lane it left closes up; dragging down works the same way. This replaces the swap rule from the first P4b cut. A full lane refuses an outside card (`lane_full`: a move never pushes a card to C); reordering inside a full lane is fine. The business/personal rule is checked on every move.
- Renumbering writes `slot_changed` events for every card whose label changed, so the history shows B8 → B9 on the card that was pushed down.
- `assignSlot`/`clearSlot` (the "Move to…" sheet, the add form with a position, deleting) keep the older meaning: they put a card at a position or free one, so a lane can have gaps until the next drag, which closes them. A done card keeps its place in its lane (it still counts as an A item for the signal).
- **Carry-over** copies lane and rank, so a carried card keeps its place; labels follow its rank in the new week.
- **Closed weeks:** a move only touches rows of its own week, and an item of another week is refused (`item_in_other_week`); the server action also refuses an ended week unless "Edit this week" is on. Contract tests check the old week's rows byte for byte after moves, renumbering and done in the new week.
- **One mechanism for the board and the calendar:** the board drag calls `moveItem`. P9's Calendar day and week views reorder items within a date through the same call (the dragged item takes the lane position or C index of the item it is dropped on), so the two views cannot disagree; items of different tiers are not reordered past each other. Recorded on P9 in TASKS.

**B grid.** The B6–B14 focus grid is 3 × 3 and ranks row-major: B6 B7 B8 / B9 B10 B11 / B12 B13 B14. A focus area is a COLUMN of the grid (area 1: B6, B9, B12; area 2: B7, B10, B13; area 3: B8, B11, B14), so the top row outranks the rows below it whatever the column; before, the whole first column (B6–B8) outranked the others. `focusAreaFor`, `slotsForFocusArea` and `focusGridRows` follow this. The board shows the grid as three columns headed by the editable focus-area names. New B items default to the next free cell in row-major order (the add form's "B: next free focus grid cell", and a drop on the B column). A1–A4 and B1–B5 are unchanged. This amends DIRECTIVES (focus area 1 used to be B6–B8). No existing data is rewritten: a slot number keeps its number, and under the new numbering a card in B7 now sits in the second column of the top row.

**Subcategories.** Items get a nullable `category` (the code uses `org` for what DIRECTIVES calls the category: Truda, Theorem, Arena, Personal; `category` is the subcategory, shown in the UI as "Subcategory").
- The list lives in settings (`settings` key `categories`, a JSON list of `{id, label, retired}`), seeded with fundraising, executive, finance, sales, product, family, self; migration 0002 inserts the seed and a store reads a missing row as the same default. Items store the stable `id`, so renaming changes the label everywhere and touches no item.
- Add, rename and retire in Settings (`/settings`, linked from every page). Retired subcategories cannot be chosen for new work but stay on the items that have them (shown as "Name (retired)"); an item may keep its retired value when edited, and clearing or changing away is allowed. Names are unique ignoring case, retired ones included.
- Shown as a chip on each card and row, chosen when adding or editing an item, filterable and groupable. Board: a filter that dims the other cards (nothing moves, so positions stay put) and a switch that groups the C and Done columns by subcategory (A and B are positional, so they are never grouped). All Tasks: `?cat=` filter chips and `?group=category`.
- Carry-over keeps the subcategory. No new item event kind for a subcategory change (like other plain edits).

**Migration 0002** was rewritten in place (it was only committed locally, never pushed or applied): `0002_ranked_lanes_and_categories.sql` adds `lane`, `rank`, `category`, converts existing slot labels to lane and rank, drops `code`, indexes `category`, and seeds the list. The earlier rank-only file is in `attic/`. Apply it with `scripts/apply-migrations.sh` (not run).

## 2026-11-28 — Status board as a separate `stage`; OKRs, snapshots, API, calendar (P4c, P5, P6, P8, P9)

Built in one pass from Claude chat on branch `feat/finish-planner` (Nick asked for the rest of the planner, including Summary and Calendar).

- **Status board (P4c) uses a separate `stage` field, not new `status` values.** P4c's text said to replace open/done/dropped with todo/scheduled/delegated/in_progress/done/dropped. Instead `status` stays open/done/dropped and a new `stage` (todo, scheduled, delegated, in_progress) says where an OPEN item sits; Done is `status = done`. The board looks and behaves exactly as specified, but the weekly signal, carry-over, the All Tasks "open" filter and the P7 importer (which writes open/done/dropped) all keep working untouched. Scheduled needs a due date and Delegated needs `delegated_to` (enforced in `setStage`, packages/domain/src/items.ts); moving a done card to a stage reopens it. Carry-over copies stage and delegate. Migration `0003_status_columns.sql` adds `stage` (default todo, CHECK) and `delegated_to`.
- **Two views of Weekly Focus.** The status board is the default; the A/B/C board from P4b stays as "Priority plan", because it is where the focus-area names and the 3 × 3 grid live and where empty positions are filled. Both write through `moveItem`.
- **Reprioritizing on the status board:** within a column, cards are in priority order (A1…A4, B1…B14, C by rank); dropping a card on another takes that card's position (same insert-and-renumber as P4b). Across columns, a drop only changes the stage. Each card also has a priority button that opens a position picker (full lanes and wrong-kind positions disabled), which is where "the A cap is enforced when priority is set".
- **OKRs (P5):** rules in `packages/domain/src/okrs.ts`. Periods are `2026` (annual) and `2026-Q4` (quarterly); only a quarterly objective has a parent, which must be an annual objective of the same year. Key result targets must be > 0. Deleting a key result unlinks its items; deleting an objective deletes its key results and orphans its quarterly children. Summary bars under 50% use the warning color AND an "Off focus" text label.
- **Snapshots (P6):** `snapshotEndedWeeks(today)` runs on every page load (`openStore()`) and on every API call; it is one indexed query that usually finds nothing. It also sets `weeks.status = closed`. Any write to an ended week (only possible with "Edit this week") calls `correctSnapshot`, which recomputes it and sets `corrected_at`, keeping `closed_at`.
- **API (P6):** `GET /api/v1/signal | okrs | weeks | weeks/:id | export`, read only, `api_version: 1` in every body, mounted from one Next route handler; the logic is in `apps/web/src/api/v1.ts`. **Service token:** the Worker accepts an Access service token (no `email` claim) ONLY for GET/HEAD under `/api/v1/` and only when its `common_name` equals the `ACCESS_SERVICE_CLIENT_ID` var. Unset (today), no service token is accepted anywhere. This is the change flagged in the P3 entry.
- **Calendar (P9):** month, week and day views of dated items (current rows only, no dropped). Reordering within a day in week/day view goes through `moveItem`, so labels renumber exactly as on the board; tiers cannot cross, both items must be in the same week, and an ended week is read only from the calendar (unlock it on Weekly Focus). No drag-to-reschedule: change the due date in the item panel.
- **Icons (P8):** new mark (three fading priority bars and a done check, indigo), separate padded maskable icon, 64 px favicon.
- **Bundle:** OpenNext dry run 6893 KiB uncompressed, 1428 KiB gzip.

## 2026-11-28 — Apple HIG pass (iPhone first)

Reviewed against Apple's Human Interface Guidelines from screenshots at 390 pt (iPhone) and 1440 px.
- **No sideways-scrolling page on iPhone.** The status board shows one column at a time behind a segmented picker with counts; its segments are also drop targets, and every card has a Status menu (HIG: give drag a non-drag alternative). Calendar week becomes a vertical day list and month a dot grid on iPhone (as in Apple's Calendar); desktop keeps columns. Done with responsive classes only, so the DOM and tests are the same at every size.
- **Content first:** adding an item is one line; the other fields sit under "More options".
- **Controls:** iOS-style segmented controls (gray track, raised thumb); A/B/C filters are toggle pills with ✓ and strike-through when off; the tab bar has icons and one-word labels (Focus, Tasks) with the full names as accessible names.
- **Rows and cards:** the card or row itself opens the item (no "Edit"/"Details" buttons); one secondary line with readable dates ("Tue Nov 24"); "Overdue" said in text, not just red.
- **Sheets:** grabber, sticky header with Cancel (left) and Save (right); new Button variants `link` (tint) and `destructive` (red text) for those and for Drop/Delete.
- **System font** (-apple-system / SF Pro first) and `prefers-reduced-motion` respected. Wide pages (Weekly Focus, Calendar) use the full desktop width.
- **Bugs fixed:** nested `<li>` on the Priority plan (hydration error); dnd-kit accessibility id mismatch (stable `DndContext` ids); plan columns overflowing on iPhone.
- Not changed: the floating + button (quick add) stays; it is not an iOS idiom, but it is the fastest capture path and is already keyboard-shortcut backed.

## 2026-11-29 — Top Priorities overflow, inline card edits (Nick)
- A move into a full Top Priorities lane (A1–A2 or A3–A4) no longer refuses: the item takes the spot and the lane's last item drops to the TOP of C. Applies to drag, the priority picker, and Add item. Full B lanes still refuse. Rule lives in `moveItem` (packages/domain/src/week.ts).
- Cards edit status, due date, category (org) and subcategory in place (InlineFields). Scheduled without a date asks for one; Delegated without a name opens Edit. A Top Priorities card only offers categories its spot allows.
- Focus Areas are three separate boxes (one column each); the "Not allowed here" drag note no longer pushes cards down (that shifting caused the jumping).

## 2026-11-29 — Behind/Blocked, status colours, independent focus areas (Nick)
- Two new statuses, Behind and Blocked (migration 0005 swaps the `stage` column to widen its CHECK). Status board has 7 columns.
- Cards are tinted by status with Apple system colours: To do white, Scheduled purple, Delegated light blue (cyan), In Progress yellow, Behind orange, Blocked red, Done green (tokens `--color-tone-*`, dark-mode variants).
- Each focus area is its own lane of three (b_focus1 = B6 B9 B12, b_focus2 = B7 B10 B13, b_focus3 = B8 B11 B14; migration 0006, file store upgrades on read). A move in one area never reshuffles the others. New focus cards go to the emptiest area (fills across first, as before).

## 2026-11-29 — Delegated needs no name; Everything Else by due date (Nick)
- Delegated is just a status now: no name prompt anywhere (card dropdown, status board drag). `delegated_to` stays optional in the Edit panel.
- Everything Else (C) lists soonest due date first, undated last; same-day items keep their manual order. A card pushed out of Top Priorities lands by its date, not at the very top.

## 2026-11-29 — Every full list overflows; Top Priorities as two boxes (Nick)
- A move into ANY full list (Top Priorities, Most Important Connections, each Focus Area) inserts the card and drops that list's last card to Everything Else (C). `lane_full` is no longer returned by `moveItem`. Dropping on the Connections box when full takes its last spot.
- Top Priorities is laid out like Focus Areas: a heading with the board-check line, then Professional and Personal as separate boxes side by side.

## 2026-11-29 — Everything open is on Weekly Focus; Delete (Nick)
- Opening the current week pulls every open item with no week (All Tasks, quick add, import backlog) into Everything Else (`pullBacklogIntoWeek`). Due date decides where it sorts; undated last.
- Carry-over now brings every open item, Everything Else included (as C, same order), not just slotted ones. Old rows stay in their week.
- Edit panel has "Delete task" with a confirm step; it deletes the item and its history for good (`deleteItemAction`).

## 2026-11-29 — Simpler "fill a spot" panel; Scheduled needs no date (Nick)
- Tapping an empty spot opens one panel for every section: "Add something new" (title + category) or pick a task (search, tasks that fit the spot only, Everything Else first). No connection-specific form; spot names instead of codes.
- No status needs anything extra any more: Scheduled works without a date (no date prompt, no jump to the date picker).

## 2026-11-29 — Calendar: drag a card to another day (Nick)
- In Month and Week views, dragging a card onto another day (its cell or one of its cards) sets the due date to that day (`plannedNewDate`, saved with updateItem). Dropping on a card of the same day still reorders. The A line is bold ink; the B line stays light.

## 2026-11-30 — Quick add fixed; one Status field; Save closes (Nick)
- Quick add never had a store (a leftover stub threw "Couldn't save"). It now uses the real store, puts the item straight into this week, and refreshes the page.
- The Edit panel has one Status field: To do … Blocked, Done, Dropped (the old open/done/dropped field is gone).
- Edit panel follows the iOS sheet pattern: Cancel discards, Save keeps the change and closes (with nothing changed it just closes).
