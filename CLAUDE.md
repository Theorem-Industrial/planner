# CLAUDE.md — rules for working in the Planner repo

Planner (planner.theoremindustrial.com) is Nick's personal planner and Notion replacement, built on his weekly method. Read `docs/ARCHITECTURE.md` before starting any task. It's the source of truth.

## How you work here
- You usually run **unattended** under `scripts/run-tasks.sh`. Nobody is there to answer questions. Never stop to ask: make the most reasonable choice, write it down in `docs/HANDOFF.md`, and keep going.
- The runner script owns git: it creates your branch, pushes it, opens the PR and merges into `dev`. You **write code, run checks, and commit**. You can't push, switch branches or use `gh`.
- Do only the task you were given. If you notice other problems, add them to `docs/HANDOFF.md` under "Found while working".
- Commit in small logical steps with clear messages.
- If the task conflicts with ARCHITECTURE.md, don't choose: write the conflict in HANDOFF.md and do the parts that don't conflict.
- If a task needs a decision listed under "Open decisions", don't make it. Stub it behind an interface and flag it in HANDOFF.md.
- If you're truly blocked (missing credential, external account needed), write `BLOCKED: <reason>` as the first line of `docs/HANDOFF.md` and finish.
- You can't delete files with `rm`. To get rid of a file, `mv` it into `attic/` (git-ignored) and commit.
- Before you finish, everything must pass: `pnpm lint && pnpm typecheck && pnpm test`. The runner re-checks and rejects the task if anything fails.

## Environment
- **Local only, no hosted credentials.** Run against the local file/memory store or local D1 (wrangler/miniflare). Never read `~/.cf-env` or any Cloudflare credential, and never add real credentials anywhere.
- Never run `wrangler deploy`, `wrangler d1 ... --remote`, or anything that changes the hosted account. Nick runs deploys and remote migrations himself.
- You can't read `.env*` files. Environment variable names are listed in ARCHITECTURE.md §4.

## Domain rules (short version; details in ARCHITECTURE.md §1)
- **Orgs:** `truda`, `theorem`, `arena` are business; `personal` is personal.
- **Week slots:** weeks start Sunday (America/Chicago). A1–A2 must be business and A3–A4 personal. B1–B5 are connections (the person is the title, the ask is the sub line). B6–B14 are 3 focus areas × 3 items. Every other open item is C.
- **Priority follows the slot.** An item that loses its slot (displaced or cleared) becomes C. A and B are unrelated; C is the catch-all.
- **Carry-over:** when a week ends, each unfinished slotted item is carried into the new week as a NEW row (carried_from = the old item id, carried_weeks + 1) in the same slot. The old row stays in its week, untouched. Closed weeks change only via the explicit `Edit this week` unlock. Nick can then reassign, clear or edit carried items freely.
- **Moves:** pushing a due date later increments `move_count`.
- **Signal:** weekly signal = done A items / total A items in the week; under 50% is flagged off focus. Quarter and annual signal average the weekly signals. The old top-3 day plan is out of v1 (`dayTop3Share` is legacy until P4).
- **Weekly board check:** a static reminder only (would I be embarrassed to share the top 2 business A's with my board?). Nothing is stored.

## Code
- TypeScript strict. Validate external input (forms, server actions, quick-add) with zod at the boundary.
- Domain rules live only in `packages/domain/` as pure functions with unit tests. The UI and stores call them and never reimplement them.
- All data access goes through the `PlannerStore` interface (`apps/web/src/store/`). New store behaviour gets a contract test that runs against every implementation.
- Tests are required for: every domain rule, the quick-add parser, every store method, and key UI interactions (React Testing Library).
- UI: Tailwind tokens from `src/ui/`, 44 px touch targets, iPhone safe areas, dark mode, keyboard shortcuts on desktop. It should look like a real product, not a template.

## Database (database-phase tasks only)
- Schema changes happen only as new files in `migrations/` (D1). Never edit a migration that is already on `dev`.
- There is no RLS and no user table. Access control is Cloudflare Access in front of the app and API (P3).
- `docs/draft-sql/` holds an earlier draft that was never applied. It's for reference only, not a migration.

## Off limits
- `.github/**`, `.claude/**`, `CLAUDE.md`, `scripts/run-tasks.sh` and `docs/TASKS.md`: propose changes in HANDOFF.md, don't edit them.
- Network calls from the shell (curl, wget). Install packages through pnpm.
- Adding paid services or dependencies that call external networks without flagging them in HANDOFF.md.

## When you finish a task
Overwrite `docs/HANDOFF.md` with: what you did, decisions you made and why, anything stubbed, and found-while-working notes. Keep it short; Nick reads it on his phone.
