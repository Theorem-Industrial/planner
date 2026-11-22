# Command Center — Architecture (v0.2, Nov 2026)

> **Superseded in part (2026-11-22).** `docs/DIRECTIVES.md` is the source of truth and wins on any conflict. Known differences from this file: weeks start Sunday (America/Chicago), B1–B5 are connections and B6–B14 are focus areas, carry-over creates new rows with `carried_from`, screens are Week | Goals, signal is done A items / total A items, and the repo layout is `apps/web`, `apps/api`, `packages/domain`, `migrations/`. The reconciliation work is listed in the P-series in `docs/TASKS.md`; this file is rewritten as part of P2.

Nick's personal planner: a Notion replacement built on his weekly method. There is one user. It's responsive web first, with an iPhone-friendly PWA. Calendar sync and a native app come later.

## 1. The method (source of truth for the domain)

**Orgs** (categories). Every item has exactly one:

| id | label | kind |
|---|---|---|
| `truda` | Truda | business |
| `theorem` | Theorem | business |
| `arena` | Arena | business |
| `personal` | Personal | personal |

The list is a config constant in `src/domain/orgs.ts`; Settings can extend it later.

**Items.** Each has:
- `title`, `notes`
- `org`
- `priority`: `A`, `B` or `C`
- `target_date`: optional date
- `status`: `open`, `done` or `dropped`
- `slot`: the week slot the item is in, or none
- `move_count`, `created_at`, `updated_at`, `completed_at`

**A week** runs Monday to Sunday and is identified by its Monday date (`YYYY-MM-DD`). It has 18 slots:

| Slots | Meaning | Rule |
|---|---|---|
| A1–A2 | top 2 **business** items | item org kind must be `business` |
| A3–A4 | top 2 **personal** items | item org kind must be `personal` |
| B1–B3, B4–B6, B7–B9 | 3 focus areas × 3 items | the week has up to 3 named focus areas (F1–F3); B1–B3 belong to F1, B4–B6 to F2, B7–B9 to F3 |
| B10–B14 | 5 connections | people to reach out to: name, org, optional note, done |

- **Priority follows the slot.** An item in an A slot has priority A. An item in a B slot has priority B. Every other open item is C.
- **Assigning a slot:**
  - An item is in at most one slot per week. Assigning it moves it from its old slot.
  - If the target slot is taken, the item already there is displaced and becomes C. Clearing a slot does the same. A and B are unrelated; C is the catch-all.
  - The A slot business/personal rule is checked on every write.
- **Carry-over:** starting a new week copies every **uncompleted** slotted item (A, B and connections not done) into the same slots, marked `carried`. Focus-area names carry over too. Done and dropped items stay as history on the old week. Carry-over runs once, when the week is created. After that, carried items are ordinary assignments that Nick can reassign, clear (→ C) or edit, and a cleared item is never re-added.
- **Moves:** pushing `target_date` later increments `move_count`. Clearing the date or pulling it earlier doesn't count.

**Day plan.** Each date has a **top 3** (positions 1–3).
- **Auto-suggest, then confirm:** the app proposes 3 items in this order:
  1. overdue A items
  2. A items due today
  3. other A items
  4. B items due today or overdue
  5. other B items in focus-area order (F1 first)

  The suggestion stays a draft until Nick confirms it. He can swap any position for any open item or a free-text entry.
- **Signal:noise:** the share of a day's confirmed top 3 that are done, from 0 to 100%. A top-3 entry counts as done when its item is marked done on or before the end of that day, or when a free-text entry is ticked.
- **Days below 50% are flagged.**
- **Weekly trend:** the 7 daily values plus the weekly average. Days without a confirmed top 3 show as "no plan", not as 0%.

**Weekly board check.** Once per week, Nick answers "Would I be embarrassed to share my top 2 business A's with my board?" next to A1–A2. The answer is pass or fail, plus notes, stored on the week.

## 2. Screens

The app has four tabs: Day, Week, Items and Review. On iPhone these sit in a bottom tab bar; on desktop, in a left rail.

- **Day** (`/day/[date]`, home = today):
  - At the top: the top 3, as suggested/confirmed cards with checkboxes.
  - Below: the rest of the day, meaning open items with a target date on or before that day, grouped by org.
  - A quick-add field.
- **Week** (`/week/[monday]`):
  - The A1–A4 grid, the three focus areas with three B slots each, and five connection slots.
  - The board-check card.
  - Moving items: drag on desktop, or a "Move to…" sheet on iPhone.
- **Items** (`/items` = overall, `/items/[org]` = one org):
  - Lists grouped A / B / C.
  - Each row shows its org, a target-date chip (red when overdue) and a move badge such as `↻2`.
- **Review** (`/review/[monday]`): the signal:noise chart for the week, flagged days, the board-check history and the weekly average trend across recent weeks.
- **Quick add** (from any screen; `n` on desktop):
  - Shorthand: `#truda|#theorem|#arena|#personal`, `!a|!b|!c|!a1|!b4`, plus a date (`fri`, `tomorrow`, `11/20`, `+3d`).
  - Everything else becomes the title.
  - A live preview of the parsed fields is shown before saving.

**Design bar:** it should look like a real product.
- Typography and spacing come from design tokens, with a consistent org colour system and dark mode.
- 44 px touch targets and iPhone safe areas.
- Keyboard shortcuts on desktop, with `?` showing the list.
- No spinners on common actions: updates are optimistic.

## 3. Stack

- **Toolchain:** Next.js (App Router) + React + TypeScript (strict) + Tailwind v4, with pnpm. A single app, not a monorepo.
- **Tooling:** ESLint (flat config), Vitest with React Testing Library and jsdom for logic and components, and `tsc --noEmit` for typechecking.
- **Hosting:** Cloudflare via OpenNext (`@opennextjs/cloudflare`). Deploys happen later, from CI.
- **Database:** Cloudflare D1 (SQLite), one database per app (`planner`; the CRM is a separate app with its own `crm` database). Auth is Cloudflare Access (Google, one allowed email), not in-app. No Supabase, Docker or LLM calls.

## 4. Code layout

```
app/                      Next.js routes: day, week, items, review; server actions
src/domain/               Pure TypeScript, no I/O: types, orgs, week dates, slot rules,
                          carry-over, moves, top-3 suggestion, signal:noise, quick-add parser
src/store/                PlannerStore interface + implementations
  planner-store.ts        interface (async)
  memory-store.ts         in-memory, for tests
  file-store.ts           JSON file at .data/planner.json (git-ignored), for local dev
  d1-store.ts             backend phase (Cloudflare D1)
src/ui/                   design tokens, primitives (Button, Sheet, Chip, Card, TabBar…)
src/features/<feature>/   feature components and hooks
docs/                     ARCHITECTURE.md, TASKS.md, HANDOFF.md, draft-sql/
```

**Rules:**
- All domain rules live in `src/domain` and are unit-tested. Stores call the domain functions; UI code never reimplements a rule.
- The app talks only to the `PlannerStore` interface. `PLANNER_STORE=memory|file|d1` picks the implementation; the default is `file`.
- Server actions run the writes, and the UI updates optimistically.

## 5. Data model (store-level, mirrored in Postgres later)

| Record | Fields |
|---|---|
| `Item` | id, title, notes, org, priority, target_date, status, move_count, created_at, updated_at, completed_at |
| `Week` | monday, focus_areas: [{position 1–3, name}], board_check: {passed, notes, answered_at} or null |
| `SlotAssignment` | monday, slot (`A1`…`A4`, `B1`…`B14`), item_id, carried (bool). Unique per (monday, slot) and per (monday, item_id) |
| `Connection` | id, name, org, note, done. Lives in slots B10–B14 through `SlotAssignment` (the `item_id` points at the connection) |
| `DayPlan` | date, status (`draft` or `confirmed`), entries: [{position 1–3, item_id or text, done}] |
| `ItemEvent` | id, item_id, kind (created, target_moved, target_changed, priority_changed, status_changed, slot_changed), from, to, at |

### Environment variables

Unattended tasks can't read `.env*` files, so these are the names to use:

| Name | Meaning |
|---|---|
| `PLANNER_STORE` | `memory`, `file` (default) or `d1` |
| `PLANNER_DATA_FILE` | Path for the file store (default `.data/planner.json`) |
| `ALLOWED_EMAIL` | The sign-in allowlist, seeded for local dev |

## 6. Backend phase (Cloudflare D1)

- A D1 migration rebuilds this model in SQLite. `docs/draft-sql/` is the old Postgres draft, reference only. Slot, week and signal:noise rules stay as plain code in `src/domain`.
- Single user: no RLS, no in-app auth, no allowlist table.
- Cloudflare Access (Google, one allowed email) sits in front of the app.
- `d1-store.ts` implements `PlannerStore` and must pass the existing contract suite unchanged. Backups: scheduled export to the JSON store format.

## 7. Later (not scheduled)

- Google Calendar: block time for an item, and show events in Day and Week.
- Gmail last-touch dates for connections.
- A dashboard of metrics per org.
- An MCP server so Claude can read and write tasks.
- A native iPhone app.
- Recurring items.

## Open decisions

- **D1** Whether Next/OpenNext fits Workers Free limits (task P1); fallback is a static SPA plus a thin API Worker.
