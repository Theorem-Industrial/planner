# Planner

My personal planner and Notion replacement, built around the way I run a week across several companies and my personal life. It runs on my Mac and iPhone as an installable web app.

This repo is public so people can see how it's built. It's a single-user app: there's no sign-up, and the live site is locked to my account.

## The method

Every task belongs to one org (each company I work on, plus Personal) and lands in a week. Each week has:

- **Top Priorities (A):** four slots. Two must be business and two must be personal, so neither side crowds out the other.
- **Connections (B):** the five people I most need to reach this week, and what I need from each.
- **Focus Areas (B):** up to three themes for the week, three tasks each.
- **Everything Else (C):** the catch-all, plus a backlog with no week.

Unfinished slotted items carry over into the next week in the same slot, and the app counts how many weeks each one has carried.

## What it measures

- **Weekly signal:** the share of Top Priorities I actually finished. Under 50% gets flagged as an off-focus week.
- **Quarter and year signal:** the average of the weekly signals, with trend bars.
- **Move count:** every time a due date gets pushed later, the task's counter goes up, so chronic slippage is visible.
- **OKRs, "Measure What Matters" style:** quarterly and annual objectives with key results scored 0.0 to 1.0 (0.7+ green, 0.4 to 0.6 yellow, under 0.4 red). Objectives are Committed (aim for 1.0) or Aspirational (0.7 is a win).
- **Board check:** a weekly prompt: would I be comfortable showing my board my top two business priorities?

## Features

- Weekly Focus board with drag and drop, plus a status board (including Behind and Blocked) and a calendar view.
- All Tasks view by org and subcategory.
- Quick add with natural shorthand for org, priority and due date.
- Keyboard shortcuts on desktop; iPhone-first layout with 44px touch targets, safe areas and dark mode.
- One-time import from a Notion task list.
- A read-only JSON API (`/api/v1`) for other tools to read tasks, weeks and OKRs.

## How it's built

- Next.js (App Router), React, TypeScript and Tailwind, running as a single Cloudflare Worker.
- Cloudflare D1 (SQLite) for data, with Cloudflare Access in front of everything.
- All planning rules are pure TypeScript functions in `packages/domain`, covered by Vitest and React Testing Library tests.
- Most of the code was written by Claude Code agents working through a task list, with each change reviewed and merged through pull requests.

```sh
pnpm install
pnpm dev                                  # local dev against a local file store
pnpm lint && pnpm typecheck && pnpm test  # checks
```

Architecture notes are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and the product spec is in [`docs/DIRECTIVES.md`](docs/DIRECTIVES.md).

## License

No license is granted. You're welcome to read the code and borrow ideas, but it isn't licensed for reuse.
