# PLANNER APP: DIRECTIVES FOR CLAUDE CODE

Source of truth. It supersedes ALL earlier plans: the Supabase plan, the kanban-board idea, and the old T18-T21 tasks.

## 0. What this is

A personal weekly planner and OKR tracker, replacing Notion. One user. Web app on laptop and iPhone.

- Target cost: $0 per month.
- NO agents and NO LLM calls anywhere in this app. It is plain CRUD plus rules.
- It is a standalone app, not a central company rollup (see section 8).
- Screens, behavior and definitions below come from a UI mockup I approved. The orientation of boxes may be adjusted later. The function must not change. Mockup numbers, names and objectives are SAMPLE DATA only. Do not hard-code them.

## 1. Final architecture (do not relitigate)

- One Cloudflare Worker serving both the web app (static assets) and a small JSON API.
- Database: Cloudflare D1 (SQLite), one database named `planner`. The CRM is a separate app and database, built later.
- Login: Cloudflare Access (Google, one allowed email). NO in-app auth, NO user tables, NO Supabase, NO Docker, NO pgTAP.
- Front end: single-page app, installable on iPhone as a PWA (manifest and icons). No offline mode, no service worker.
- Address: a subdomain of a domain I already own (for example `planner.<mydomain>`), or the free workers.dev address as a fallback.
- Hosting limits: Workers Free allows 10 ms CPU per request and a small script size. The FIRST task is a hello-world deploy to measure this on the existing Next.js scaffold.
  - If it passes, keep Next.
  - If not, move to a static SPA plus a thin API Worker (Hono or similar).
  - If still blocked, Workers Paid ($5 per month) is acceptable.
  - Spend at most one session on this decision and record it in `docs/DECISIONS.md`.
- Keep all existing framework-independent code: domain types, date and slot rules, week carry-over, the quick-add parser, the store interface and its contract tests (old T02-T08). The new `d1-store.ts` must pass the same contract suite. Reuse existing UI components where they fit the new layout. Do not rebuild what works. Existing extras (keyboard shortcuts j/k/x, drag and drop, PWA shortcut sheet) may stay if they still work with the new layout, but they are not required for v1.
- Repo layout: `apps/web`, `apps/api`, `packages/domain` (pure TypeScript with tests), `migrations/`.
- Previewing: the Mac Mini is headless, so I check the UI at the deployed URL. Keep a deployed dev environment behind the same Access policy.

## 2. Branch and cleanup

- `dev` is the source of truth. `main` is behind. Its core migration (`20261108000000_core.sql`) was never run and models only A1-A4. Retire it.
- Do NOT merge dev into main until the D1 schema exists and the app works. Then merge deliberately.
- Delete: the `supabase/` directory, `docs/draft-sql`, the old `project_id = "command-center"` config, and the old T18-T21 tasks in `docs/TASKS.md`. Replace them with the tasks in section 9.
- Duplicate `claude/t07-*` to `t10-*` branches are harmless clutter. Ignore them.

## 3. Screens

Navigation, in order: **Summary | Calendar | Weekly Focus | All Tasks**. (This replaces the earlier Week | Goals and the Day / Week / Items / Review tabs.)

**Removed from v1:** the Day tab and the top-3 day plan (`dayTop3Share` stays as legacy code until P4 deletes it), and the Review screen, including its board-check history.

### 3a. Summary (first tab)

The Goals page, unchanged. Two sections, each with its own signal card and a bar chart of signal by sub-period:
- Annual: year-to-date signal, bars by quarter.
- Current quarter: quarter-to-date signal, bars by week.

Objectives are shown as cards with key results (id, label, "current of target", progress bar). Quarterly objectives show which annual objective they support. Key results are updated by hand (editable current value). Items may optionally link to a key result, which shows a KR tag on the item. Bars under 50% signal use a warning color, and a text label too.

### 3b. Calendar

A view switcher, quick to toggle: **month, week, day**. Shows items that have a `due_date`.
- Chip = category color square + priority code + truncated title. Done items are dimmed and struck through. Category must also appear as TEXT somewhere in the view (legend or item detail). Never rely on color alone.
- Tapping a chip opens the item detail. Rescheduling is by editing the due date there (no drag and drop required).
- Week view: Sunday to Saturday, today highlighted; within each day sort by priority A1..A4, then B1..B14, then C. Day view: that day's items sorted A, B, C. Month view: a month grid of chips.
- On a phone the views fit the screen or scroll horizontally in a box.
- The real views are built after the first deployed version (task P9). P4 ships only a placeholder Calendar tab.

### 3c. Weekly Focus

> **Amended 2026-11-25 (P4b):** the tables below are shown as a kanban board with four columns, A, B, C and Done, and the focus areas B6–B14 are a 3 × 3 grid ranked row-major (a focus area is a COLUMN of the grid: B6 B9 B12 / B7 B10 B13 / B8 B11 B14). Order is the truth: slot labels are derived from an item's rank, so reordering renumbers them. Items also carry an optional subcategory. See `docs/DECISIONS.md`. The data model otherwise, rules, header cards, week picker and read-only behaviour are unchanged.

The old Week page minus the calendar. The page always opens on the CURRENT week (today's date, America/Chicago). Weeks start Sunday.

**Header, two cards:**
- This week's signal %, with a bar and a note. Under 50% means "off focus". When another week is open, this card shows that week's signal, labeled with its dates.
- Current-quarter OKR progress: one bar per quarterly objective (average of its key results' progress). It always shows current OKR state, whichever week is open.

**Week picker and history** (see below), then **tables, in this order.** Each row = checkbox, priority badge, title (with optional sub line), then "category, due day, KR tag":
1. Two side by side: Professional (A1-A2) on the left, Personal (A3-A4) on the right.
2. Top 5 connections to make: B1-B5. The person is the title and the ask is the sub line.
3. Three side by side: Focus area 1, 2, 3, each a column of the 3 × 3 focus grid, which ranks row-major (B6 B7 B8 / B9 B10 B11 / B12 B13 B14). Focus-area names are editable settings. (Amended 2026-11-25.)
4. Everything else: C, a running list.

Each table header shows done / total. Checking an item toggles done and updates the signal. An **add-item control** creates an item in the open week.

**Weekly board check:** a static reminder line only, "Would I be embarrassed to share the top 2 business A's (A1-A2) with my board?". There is NO stored answer and NO notes, and no history anywhere.

**Week history navigation:**
- A week picker in the header: previous and next arrows, plus a list of past weeks, each showing its date range and signal %. A visible "Back to this week" control whenever another week is open.
- Past weeks open on the same layout, showing items as they were that week, with that week's signal.
- Past weeks are READ-ONLY by default (checkboxes disabled) with an explicit "Edit this week" unlock for fixing mistakes. Editing a closed week recalculates its snapshot and records `corrected_at`.
- The NEXT week (one ahead) is viewable and editable for pre-planning. Do not allow navigating further ahead.

### 3d. All Tasks

The cross-week items list (today's Items view): every item across all weeks, including backlog items with no week, filterable by category, with mark done and edit (title, sub line, category, due date, status, key-result link).

### 3e. Design rules
- Real `<button>`, `<input>` and `<label>` elements. Touch targets at least 44 px. Text contrast at least 4.5:1.
- Never convey meaning by color alone.
- Works at phone width: the tables stack, and the Calendar views fit the screen or scroll horizontally.

## 4. Definitions (use these exactly)

**Priority codes:**
- A1-A2 professional.
- A3-A4 personal.
- B1-B5 connections.
- B6-B14 focus areas (3 x 3 grid, ranked row-major: B6 B7 B8 / B9 B10 B11 / B12 B13 B14). Order is the truth: the label of an item is derived from its rank in its lane, so moving an item above another renumbers the labels. (Amended 2026-11-25.)
- C = everything else.

Every item has: code or tier, title, optional sub line, category, optional due date, done, optional key_result_id, week_id, carried_from.

- **Weekly signal %** = done A items / total A items in that week. Under 50% is flagged "off focus".
- **Quarter and annual signal** = average of the weekly signals in that period (closed weeks from snapshots plus the live current week).
- **Objective progress %** = average of its key results' (current / target), each capped at 100%.
- **Snapshot:** a week is snapshotted when it has ENDED by the calendar, not when the next week is merely viewed. On any app load, if a week's end date has passed and it has no snapshot, write one (idempotent). This keeps pre-planning next week from closing the current week early. Snapshot contents: week id, signal %, A/B/C done and total counts, closed_at, corrected_at (nullable).
- **Carry-over must preserve history:**
  - Items belong to a week (week_id).
  - When a week ends, unfinished items carry into the new week as NEW rows with `carried_from` = the old item's id.
  - The original row stays in its old week, marked not done.
  - Never move or mutate a closed week's items except via the explicit "Edit this week" unlock.
  - Carried items show a small "carried" marker and how many weeks they have carried.
  - Signal must be recomputable from items and must match the stored snapshot.

## 5. Data model (D1)

Tables: `weeks`, `items`, `objectives`, `key_results`, `week_snapshots`, `settings`.

- `weeks`: id, start_date, end_date, status (open or closed), closed_at. (No `board_check`: the board check is a static reminder, nothing is stored.)
- `items`: id, week_id, lane and rank (the slot label, code or tier, is DERIVED from them), title, sub, org (the category: Truda, Theorem, Arena, Personal), category (the nullable subcategory id from the settings list; the code field is named `category`, the org is `org`), due_date, status, key_result_id, carried_from, updated_at. (Amended 2026-11-25.)
- `objectives`: id, level (annual or quarterly), parent_id, period, title, updated_at.
- `key_results`: id, objective_id, label, current, target, updated_at.
- `week_snapshots`: week_id, signal_pct, counts, closed_at, corrected_at.
- `settings`: focus-area names, categories and colors, and the subcategory list (key `categories`: a JSON list of id, label, retired; seeded fundraising, executive, finance, sales, product, family, self). Amended 2026-11-25.

Every table has a stable text ID (ULID or UUID) and `updated_at`. No cross-app foreign keys.

## 6. API

App endpoints are internal to the web app and can change.

Read-only, versioned, for future systems:
- `GET /api/v1/signal` (week, quarter, year)
- `GET /api/v1/okrs`
- `GET /api/v1/weeks` and `GET /api/v1/weeks/:id`
- `GET /api/v1/export` (full JSON)

Machine access uses a Cloudflare Access service token, separate from my login.

## 7. Backups

- Nightly: a scheduled GitHub Action calls `/api/v1/export` with the service token and commits the JSON to a private GitHub repo. D1's built-in recovery is only 7 days on the free plan.
- One-off import of my existing JSON file store into D1 (see P7).

## 8. Integration posture

This app is a standalone source of truth. It is NOT the central rollup. A future company dashboard will pull from the planner, the CRM, engineering and finance. So build only the read API above. Use stable IDs and `updated_at` everywhere.

## 9. Tasks (one per session; update docs/TASKS.md and stop)

- **P1.** Hello-world deploy. Measure CPU and bundle size. Record the hosting decision in `docs/DECISIONS.md`.
- **P2.** D1 schema (migrations) and `d1-store.ts`. The existing store contract suite must pass. The D1 schema has no `board_check`; remove it from the domain types, the store interface and the contract suite. Add domain tests for: signal, quarter and year rollups, objective progress, week-scoped items, carry-over, and "a closed week's contents and signal never change after carry-over".
- **P3.** Cloudflare Access in front of the app and API, plus the service token for `/api/v1`. Verify from a phone browser.
- **P4.** The new navigation (Summary | Calendar | Weekly Focus | All Tasks) and the Weekly Focus page per section 3c, including the week picker, read-only and unlock behavior, the add-item control and the static board-check line. Calendar is a placeholder tab. All Tasks per section 3d. Remove the Day and Review screens and `dayTop3Share`.
- **P5.** Summary page per section 3a, including objective and key-result editing and the item-to-KR link.
- **P6.** Snapshot-on-end logic (idempotent) and the read API endpoints in section 6.
- **P7.** One-off import from the existing JSON store, plus the nightly GitHub Action backup.
- **P8.** PWA manifest and real icons. Verify install on iPhone (Add to Home Screen), including the Access login.
- **P9.** Calendar month, week and day views per section 3b (after the first deployed version, i.e. after P8).

**Definition of done for v1:** I use it daily on laptop and phone, data lives in D1, login is through Access, and the nightly backup runs.

## 10. Guardrails against rabbit holes

- One task per session. When finished: update `docs/TASKS.md`, summarize, and stop.
- No features that are not listed here. New ideas go in `docs/roadmap.md` only.
- If blocked for more than about 30 minutes of effort, write down the blocker and stop. Do not work around it.
- Do not touch Supabase, Docker or pgTAP. Do not add a dependency for something the platform already provides.
- Do not build: a company dashboard, finance integrations (QuickBooks, Xero, Plaid), CRM sync, webhooks, multi-user support, offline support.

## 11. Not in v1, but do not design against it

- Daily tracking: % of each day's top 3 accomplished, shown in the calendar.
- A read-only calendar feed (ICS link) so Google or Apple Calendar can show my week.
- Rollups into a future company dashboard.
- A scheduled-job (cron) path for the weekly snapshot, if lazy snapshotting ever proves unreliable.

## 12. Things only I can do (ask me; do not attempt)

- Create the Cloudflare account and the D1 database.
- Set the Access policy with my Google email, and create the service token.
- Choose the subdomain and set its DNS.
- Create the private GitHub backup repo and its secret.

## 13. The CRM is NOT part of this brief

The CRM is a separate repo with its own D1 database, built after the planner is in daily use. It will include a Gmail read-only sync running as a scheduled job on the Mac Mini. It gets its own brief.
