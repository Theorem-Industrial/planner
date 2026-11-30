# Handoff — round 3: Notion import, Planner rename, Weekly Focus / All Tasks / Summary redesign

Built from Claude chat on 2026-11-29 on branch `feat/planner-round3`. `pnpm lint && pnpm typecheck && pnpm test` pass (812 tests, D1 contract suite included). Not deployed; migration 0004 not applied remotely.

## What's new
- **Notion import:** the importer reads the Weekly Project Hub export (`Calendar …_all.csv`: Task, Project, Next Action, Notes). Projects map to orgs (Theorem/AES → theorem, Arena → arena, Next Venture/Truda → truda, Personal/HD Ventures → personal). `--week <sunday>` puts open items due by that week's end into that week as C; the rest go to the backlog.
- **Rename:** Command Center → Planner (app title, iOS home-screen name, manifest, package, docs).
- **Weekly Focus:** Priority plan is the default and the first segment. A on top (Professional left, Personal right), B below, C beside Done below that. Add item is at the bottom.
- **All Tasks:** add a task at the top. "More options" picks category, due date, and Backlog or This week (C).
- **Summary (Measure What Matters):** KPIs first (this week / quarter / year signal), then the quarter's OKRs, then the year's. Each KR and objective is scored 0.0–1.0 (0.7+ green, 0.4–0.6 yellow, under 0.4 red, always with words). Objectives are Committed (target 1.0) or Aspirational (0.7 is a win). Gentle nudge toward 3–5 objectives and 3–5 KRs. Signal trend bars moved below. The Weekly Focus OKR card shows scores too. `/api/v1/okrs` adds `score`.

## Run it (Nick, on the MacBook)
See the chat for the exact commands: pull dev, `scripts/apply-migrations.sh` (applies `0004_objective_kind.sql`), dry-run then apply the Notion import with `--week 2026-11-29 --remote`, then `scripts/deploy.sh`.

## Decisions
- Existing objectives become **Committed** (migration default). Change any to Aspirational from Edit.
- Scores round down to tenths (6.9 of 10 = 0.6), as in Doerr's grading; objective score = average of its KR scores.
- All Tasks "This week" starts the current week if it doesn't exist yet.

## Still open
- Rename the GitHub repo `Theorem-Industrial/command-center` → `planner` (Settings; the API proxy can't), then update remotes and local folder names.
- P10 nightly backup. Automatic deploys from GitHub Actions (needs a Cloudflare token secret).

## Found while working
- The mobile floating + button and the All Tasks add field overlap in purpose; fine for now, could drop one later.

## 2026-11-29 (later): slot codes hidden
- A1/B6/C-style position codes are internal only: never shown on the board, cards, calendar, picker or messages. Section names instead: Top Priorities (Professional | Personal), Connections and Focus Areas, Everything Else. Status board and calendar still show the tier letter (A/B/C) where there's no section around the card.
- Connections is one column on top; Focus Areas below as three columns (one per area, ranked across then down, same order as before).
- The board check sits right under Top Priorities.

## 2026-11-29 (evening)
- Focus Areas: three separate boxes; drag jitter fixed (blocked-drop note is overlaid now).
- Every card edits status, due date, category and subcategory in place (priority plan and status board).
- Full Top Priorities: the new item takes the spot, the last one drops to the top of Everything Else (toast says which).

## 2026-11-29 (night)
- Behind and Blocked statuses; cards coloured by status.
- Focus areas no longer share one ranking: each is its own list of three.
- Migrations 0005 and 0006 run automatically in the deploy workflow (before the Worker deploy). Expect a minute of errors between the two steps on deploy day.
