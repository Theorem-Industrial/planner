# Roadmap

## Phase 1: To-do core (in progress)

**Done:** build steps 1–3: scaffold, repo, migration `0001_core.sql`, seed data, pgTAP tests.

**Remaining:**
4. Auth (Google OAuth + allowlist hook) and the app shell.
5. Board read path, then mutations and RPCs, then drag and drop.
6. Quick-add parser (test-first), then the quick-add UI.
7. Item detail, keyboard shortcuts, the iPhone layout pass, PWA.
8. Hosted Supabase project, Google OAuth client, Cloudflare Pages deploy.

### Data model (migration 0001)

| Table | Purpose |
|---|---|
| `allowed_emails` | Sign-in allowlist, read by the auth hook (service-only) |
| `entities` | The 6 entities; `kind` business/personal; `archived_at` |
| `weeks` | One per user per Monday `start_date` |
| `focus_areas` | Up to 3 per week (`position` 1–3) |
| `items` | Every to-do: tier, focus area, due date, status, `sort_key`, `move_count` |
| `week_a_slots` | `(week, slot 1–4) → item`; business/personal rule enforced by a trigger |
| `item_events` | Audit log (created, due_moved, tier/entity/status/focus changes) |

**RPCs:**
- `start_week(date)`: idempotent; carries open A items over from the previous week.
- `assign_a_slot(item, week, slot)`: puts an item in a slot. A displaced item drops to B, and an item already in another slot is moved.
- `clear_a_slot(week, slot)`: empties a slot; its item goes back to B.

### Screens
- **Board:** Overall and per-entity views. It has an A-slot row, B focus groups plus "Unfocused", and a collapsible C backlog.
- **Drag and drop:** between tiers, slots, focus groups and entity tabs, with a "Move to…" sheet as the alternative on mobile.
- **Quick add:** `#entity !a|!a1|!b|!c @focus <date>`, for example `Send deck #truda !a1 fri`.
- **Item detail:** a side panel on desktop and a bottom sheet on iPhone. Includes the move history.
- **Keyboard:** `j/k` navigate, `x` done, `e` edit, `1/2/3` tier, `d` due date, `m` move, `[`/`]` switch tabs, `?` shortcut sheet.
- **Settings:** entities and the account.
- **Sign-in and PWA install.**

## Phase 2: The week

- **`/week`:** Monday–Sunday columns.
- **Daily top 3:** `daily_top3` (date, position 1–3, item_id or free text, done). The UI shows a daily % and a weekly focus score.
- **Connections:** `connections` (week_id, position 1–5, name, contact_id null, done).
- **Board test:** `board_tests` (week_id, passed, notes, a-slot snapshot jsonb). The question: "Would I be embarrassed to show my board these A items?"
- **Google Calendar:**
  - The `calendar-block` Edge Function creates an event for an item and records it in `calendar_blocks`. It uses incremental OAuth for the calendar scope and keeps the refresh token in Vault.
  - The `calendar-sync` job (pg_cron) caches events in `calendar_events` for the week view. Reclaim's events show up through the same sync.

## Phase 3: Dashboard

- **`metrics`:** entity_id, metric_key, value numeric, unit, as_of date, source, unique `(entity_id, metric_key, as_of, source)`.
- **`metric_defs`:** key, label, format, tile order per entity.
- **`/dashboard`:** KPI tiles per entity (latest value, change from the previous value, sparkline). Manual entry comes first.

## Phase 4: Integrations (designed now, built later)

Each integration is one `sync-<provider>` Edge Function run by pg_cron. It writes to normalized tables and to `metrics`.

**Shared tables:**
- `integrations`: provider, entity_id, Vault-backed tokens, status.
- `sync_runs`: provider, started, finished, rows, error.
- `external_refs`: provider, external_id, local table/id, used for idempotent upserts.

**Build order:**
1. Xero for Theorem and Truda, into `fin_accounts`, `fin_transactions`, `fin_invoices` and `metrics`.
2. QuickBooks Online for Arena, into the same tables.
3. Google Calendar (already done in Phase 2).
4. Gmail, recording last-touch dates in `contact_touches`.
5. The Google Sheet contact list (investor update list), into `contacts`.

**Later:**
- A CRM module: contacts by entity, last touch, pipelines.
- An MCP server so Claude can read and write tasks through the same RPCs.

## Backlog (not scheduled)

- **Recurring items:** repeat rules on items (e.g. weekly, monthly, every N days), creating the next instance when one is completed.
- **Hide archived entities from the tab strip:** entities with `archived_at` set (e.g. PaintJet) disappear from the tabs but stay visible on Overall and in settings.
- **Offline write queue:** buffer mutations made offline and replay them on reconnect.
