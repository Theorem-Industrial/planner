# Command Center — Architecture

`docs/DIRECTIVES.md` is the source of truth for what the app does (screens, definitions, data model, API, tasks). This file describes how the code is laid out and the rules for working in it. Where they disagree, DIRECTIVES wins.

## Stack

- One Cloudflare Worker serves the web app (Next.js App Router + React + TypeScript strict + Tailwind v4, built for Workers with OpenNext) and the JSON API (`/api/v1`, read-only, from P6). Hosting decision: `docs/DECISIONS.md`.
- Database: Cloudflare D1 (SQLite), one database `planner`. Login: Cloudflare Access (Google, one allowed email); no in-app auth. No Supabase, Docker or LLM calls anywhere.
- Tooling: pnpm workspace, ESLint flat config, Vitest with React Testing Library and jsdom, `tsc --noEmit`.

## Layout

```
packages/domain/      Pure TypeScript, no I/O. exports "./*" -> src/*.ts
  src/                types, dates (Sunday weeks, America/Chicago), orgs, slots, items, week
                      (carry-over), signal (weekly/quarter/annual, snapshots, objective progress),
                      quick-add, day (legacy top-3 code until P4 removes it), events, result
  src/store/          planner-store.ts (the PlannerStore interface), memory-store.ts, contract.ts
apps/web/             Next.js app (the only deployable)
  app/                routes (server components and actions)
  src/features/       feature components and hooks
  src/ui/             design tokens and primitives
  src/store/          file-store.ts (local dev, Node fs) and getStore()
apps/api/             API handler code, mounted from a Next route handler (P6)
migrations/           D1 migrations (P2g)
docs/                 DIRECTIVES.md, DECISIONS.md, TASKS.md, HANDOFF.md, ARCHITECTURE.md
scripts/              run-tasks.sh, deploy scripts (run by Nick)
```

Imports: `@planner/domain/<module>` and `@planner/domain/store/<module>` for the domain package; `@/…` for `apps/web/src`.

## Rules

- All domain rules live in `packages/domain` as pure functions with unit tests. Stores and UI call them and never reimplement them.
- The app talks only to the `PlannerStore` interface. `PLANNER_STORE=memory|file|d1` picks the implementation (default `file`; `d1` from P2g). Every implementation must pass the contract suite in `packages/domain/src/store/contract.ts`.
- Validate external input (forms, server actions, quick-add, API) with zod at the boundary.
- Items belong to a week (`week_id`) and sit in a ranked lane (`lane`, `rank`); the slot label (`code`: A1…B14) is derived from them and never stored. Slot assignments are derived from items. A subcategory (`category`) is an id from the settings list. Carry-over creates new rows (`carried_from`, `carried_weeks`) and never changes a closed week's rows.
- No LLM calls or agents. New ideas go in `docs/roadmap.md`.

## Environment variables

| Name | Meaning |
|---|---|
| `PLANNER_STORE` | `memory`, `file` or `d1`. Unset: D1 when the Worker has the `PLANNER_DB` binding, else `file` |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `ALLOWED_EMAIL` | Cloudflare Access check in `worker.ts` (public values in wrangler `vars`; missing = deny everything) |
| `ACCESS_DEV_BYPASS` | `1` skips the Access check for localhost only; set in `.dev.vars` or the shell, never in wrangler config |
| `PLANNER_DATA_FILE` | Path for the file store (default `.data/planner.json`) |

## Commands

`pnpm lint`, `pnpm typecheck` (all packages), `pnpm test` (Vitest over `packages/*` and `apps/*`), `pnpm build` (Next), `pnpm cf:build` (OpenNext bundle for Workers).
