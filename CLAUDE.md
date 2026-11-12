# CLAUDE.md — rules for working in the Command Center repo

Command Center is Nick's personal planner and Notion replacement, built on his weekly method. Read `docs/ARCHITECTURE.md` before starting any task. It's the source of truth.

## How you work here
- You usually run **unattended** under `scripts/run-tasks.sh`. Nobody is there to answer questions. Never stop to ask: make the most reasonable choice, write it down in `docs/HANDOFF.md`, and keep going.
- The runner script owns git: it creates your branch, pushes it, opens the PR and merges into `dev`. You **write code, run checks, and commit**. You can't push, switch branches or use `gh`.
- Do only the task you were given. If you notice other problems, add them to `docs/HANDOFF.md` under "Found while working".
- Commit in small logical steps with clear messages.
- If the task conflicts with ARCHITECTURE.md, don't choose: write the conflict in HANDOFF.md and do the parts that don't conflict.
- If a task needs a decision listed under "Open decisions", don't make it. Stub it behind an interface and flag it in HANDOFF.md.
- If you're truly blocked (missing credential, external account needed), write `BLOCKED: <reason>` as the first line of `docs/HANDOFF.md` and finish.
- You can't delete files with `rm`. To get rid of a file, `mv` it into `attic/` (git-ignored) and commit.
- Before you finish, everything must pass: `pnpm lint && pnpm typecheck && pnpm test` and, if `supabase/` changed, `supabase db reset && supabase test db`. The runner re-checks and rejects the task if anything fails.

## Environment
- **Local only, no hosted credentials.** Run against the local file/memory store or local Supabase (`supabase start`, ports 55321–55329). Never point code, scripts or MCP at a hosted Supabase project, and never add real credentials anywhere.
- Never run `supabase db push`, `supabase link`, or anything with `--project-ref`. Deploys happen in CI, set up by Nick.
- You can't read `.env*` files. Environment variable names are listed in ARCHITECTURE.md §4.

## Domain rules (short version; details in ARCHITECTURE.md §1)
- **Orgs:** `truda`, `theorem`, `arena` are business; `personal` is personal.
- **Week slots:** A1–A2 must be business and A3–A4 personal. B1–B9 are 3 focus areas × 3 items. B10–B14 are 5 connections. Every other open item is C.
- **Priority follows the slot.** An item that loses its slot (displaced or cleared) becomes C. A and B are unrelated; C is the catch-all.
- **Carry-over:** a new week starts with every uncompleted slotted item in the same slot, marked carried. Nick can then reassign, clear or edit them freely.
- **Moves:** pushing a target date later increments `move_count`.
- **Day:** the top 3 is auto-suggested, then confirmed. Signal:noise is the share of the confirmed top 3 that's done; under 50% is flagged.
- **Weekly board check:** pass or fail, plus notes, on the week.

## Code
- TypeScript strict. Validate external input (forms, server actions, quick-add) with zod at the boundary.
- Domain rules live only in `src/domain/` as pure functions with unit tests. The UI and stores call them and never reimplement them.
- All data access goes through the `PlannerStore` interface (`src/store/`). New store behaviour gets a contract test that runs against every implementation.
- Tests are required for: every domain rule, the quick-add parser, every store method, and key UI interactions (React Testing Library).
- UI: Tailwind tokens from `src/ui/`, 44 px touch targets, iPhone safe areas, dark mode, keyboard shortcuts on desktop. It should look like a real product, not a template.

## Database (database-phase tasks only)
- Schema changes happen only as new files in `supabase/migrations/` (`supabase migration new <name>`). Never edit a migration that is already on `dev`.
- Every table has RLS enabled, with `user_id = auth.uid()` policies and pgTAP tests in `supabase/tests/`.
- `docs/draft-sql/` holds an earlier draft that was never applied. It's for reference only, not a migration.

## Off limits
- `.github/**`, `.claude/**`, `CLAUDE.md`, `scripts/run-tasks.sh` and `docs/TASKS.md`: propose changes in HANDOFF.md, don't edit them.
- Network calls from the shell (curl, wget). Install packages through pnpm.
- Adding paid services or dependencies that call external networks without flagging them in HANDOFF.md.

## When you finish a task
Overwrite `docs/HANDOFF.md` with: what you did, decisions you made and why, anything stubbed, and found-while-working notes. Keep it short; Nick reads it on his phone.
