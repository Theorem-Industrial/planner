# Command Center

Nick's personal operating system: to-dos, weekly planning and a dashboard that other systems plug into over time. It replaces Notion. There is one user. It runs on a Mac and an iPhone as an installable PWA.

Roadmap, full data model and backlog: [`docs/roadmap.md`](docs/roadmap.md).

## Domain

**Entities.** Every item belongs to exactly one entity:

| slug | name | kind |
|---|---|---|
| `truda` | Truda (startup) | business |
| `theorem` | Theorem Industrial (consulting LLC) | business |
| `arena` | The Arena Project (nonprofit) | business |
| `hd` | HD Ventures (holding co) | business |
| `personal` | Personal | personal |
| `paintjet` | PaintJet (legacy, winding down; archivable) | business |

The UI shows an Overall tab with everything, then one tab per entity.

**Tiers:**
- **A:** exactly 4 slots per week, global across entities. A1–A2 must hold business items and A3–A4 personal items. Open A items carry over to the next week.
- **B:** grouped under up to 3 focus areas per week; anything without a focus area shows as "Unfocused".
- **C:** the backlog, done as time allows.

**Item fields:** title, detail, entity, tier, focus area, due date, status (`open` / `done` / `dropped`), notes.

**Moves:** each time a due date is pushed later, `move_count` goes up by 1 and the UI shows it (`↻3`). Pulling a date earlier is not a move.

**Weeks** run Monday to Sunday and are identified by their Monday `start_date`.

## Architecture rules

- **Supabase is the hub.** Every integration writes into Supabase (Edge Function + pg_cron → normalized tables and/or `metrics`). The app reads only from Supabase. The client never calls third-party APIs directly; actions such as creating a calendar event go through an Edge Function.
- **Rules that must always hold live in Postgres** (constraints, triggers, RPCs), not only in the UI. Use the RPCs for writes that have rules attached: `assign_a_slot`, `clear_a_slot`, `start_week`. The future MCP server will go through the same RPCs.
- **RLS is on for every table.** Every user-owned row has `user_id` and policy `user_id = auth.uid()`. Child tables check ownership through their parent.
- **Sign-in is Google OAuth via Supabase Auth**, restricted to an email allowlist by an auth hook.

## Stack

- React + TypeScript (Vite), Tailwind v4, TanStack Query/Router, dnd-kit, cmdk, chrono-node.
- Supabase: Postgres 17, Auth, RLS, Edge Functions, pg_cron. Local dev runs on the Supabase CLI with OrbStack as the container runtime.
- Cloudflare Pages hosts the static SPA. The code is on GitHub at `theoremindustrial/command-center`.

## Conventions

- Every schema change is a new SQL file in `supabase/migrations/`. Never edit a migration once it has been pushed to the hosted project.
- Every schema rule gets pgTAP coverage in `supabase/tests/`.
- DB types are generated, never hand-written: `npm run db:types` → `src/lib/database.types.ts`.
- Mutations are optimistic through TanStack Query, so common actions never show a spinner.
- Order is stored in a fractional-index `sort_key` (text), so a reorder writes one row.
- Feature code goes in `src/features/<feature>/`; shared primitives go in `src/ui/`.

## Design bar

It should look and feel like a real product, not a template.
- **Desktop:** keyboard-first. Every action has a shortcut, there is a ⌘K palette, and `?` shows the shortcut sheet.
- **iPhone:** thumb-friendly, with a bottom bar, sheets, 44px targets and safe areas respected. Every drag-and-drop action also has a "Move to…" alternative.
- **Speed:** optimistic UI, a persisted query cache, and an instant start from the PWA shell.

## Commands

```sh
npm run dev          # Vite dev server
npm run build        # typecheck + production build
npm test             # Vitest
npm run db:start     # supabase start (OrbStack must be running)
npm run db:reset     # rebuild local DB from migrations + seed
npm run db:test      # pgTAP tests (supabase test db)
npm run db:types     # regenerate src/lib/database.types.ts
```
