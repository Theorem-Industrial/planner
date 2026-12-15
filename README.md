# Planner

My personal planner and Notion replacement, built around the way I run a week across several companies and my personal life. It runs on my Mac and iPhone as an installable web app.

This repo is public so people can see how it's built. It's a single-user app: there's no sign-up, and the live site is locked to my account.

## The method

Every task belongs to one org (each company I work on, plus Personal) and lands in a week. Each week has:

- **Top Priorities (A):** four slots. Two must be business and two must be personal, so neither side crowds out the other. The personal slots are for the things that keep you energized for the grind year round: health, family, time for yourself.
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

## Getting started (new to coding)

You don't need to be a developer to run your own copy. Take it, change it, make it yours.

> **Important:** the real app lives on the `dev` branch. When you fork or download, make sure you get `dev`, not `production`.

### What you need

- A free [GitHub](https://github.com) account.
- [Node.js](https://nodejs.org) version 22 or newer. Use the installer on their site.
- pnpm, the package manager this project uses. After installing Node, open Terminal and run `corepack enable`.
- Optional but recommended: [Claude Code](https://claude.com/claude-code), which can do every step below for you if you just describe what you want.

### 1. Get your own copy

- **Easiest:** click **Fork** at the top of this page. On the next screen, **untick "Copy the production branch only"** so you get `dev`. You now have your own copy on GitHub.
- **Or** download it straight to your computer. In Terminal, run:

  ```sh
  git clone -b dev https://github.com/Theorem-Industrial/planner.git
  cd planner
  ```

### 2. Run it on your computer

**With Claude Code:** open the `planner` folder in Claude Code and say: *"Install this project and run it locally on the dev branch."*

**By hand:** in Terminal, inside the `planner` folder, run:

```sh
pnpm install
pnpm dev
```

Then open http://localhost:3000. Nothing else needs to be set up. Your tasks are saved to a file on your computer (`.data/planner.json`), which never gets uploaded.

### 3. Make it yours

The orgs (the companies and areas you plan across), the rules for the A/B/C slots and the scoring all live in `packages/domain/src/`. The easiest way to change them is to ask Claude Code, for example: *"Rename the orgs to Work, Side Project and Personal"* or *"Make it 3 top priorities a week instead of 4."* After any change, run `pnpm lint && pnpm typecheck && pnpm test` to check that nothing broke.

### 4. Put it online (optional)

The live version runs on [Cloudflare](https://cloudflare.com) (the free plan is enough), and only you can log in. Right now the settings point at my account, so you'll swap in your own:

1. Create a Cloudflare account, add a domain you own, and run `cd apps/web && pnpm exec wrangler login`.
2. Create your database with `pnpm exec wrangler d1 create planner` and note the `database_id` it prints.
3. In Cloudflare, go to **Zero Trust → Access → Applications** and add a self-hosted app for the address you want (for example `planner.yourdomain.com`), with a policy that allows only your email. Note the **team domain** and the **AUD tag**.
4. Open `apps/web/wrangler.jsonc` and replace my values with yours: `account_id`, the `routes` pattern, `database_id`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` and `ALLOWED_EMAIL`.
5. From the `planner` folder, run `scripts/apply-migrations.sh` to set up the database, then `scripts/deploy.sh` to publish.

Every request has to pass the Cloudflare Access check, so if a value is wrong the site shows "403" instead of opening. If you want automatic deploys when you push, also update the account id in `.github/workflows/deploy.yml` and add a `CLOUDFLARE_API_TOKEN` secret to your GitHub repo. Otherwise you can delete that file.

Claude Code can walk you through all of this too: *"Help me deploy my own copy of this to Cloudflare."*

## How it's built

- Next.js (App Router), React, TypeScript and Tailwind, running as a single Cloudflare Worker.
- Cloudflare D1 (SQLite) for data, with Cloudflare Access in front of everything.
- All planning rules are pure TypeScript functions in `packages/domain`, covered by Vitest and React Testing Library tests.
- Most of the code was written by Claude Code agents working through a task list, with each change reviewed and merged through pull requests.

Architecture notes are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and the product spec is in [`docs/DIRECTIVES.md`](docs/DIRECTIVES.md).

## Make it better

Rip it, trash it, improve it, and let me know what you changed. Open an issue or reach out on LinkedIn.

## License

MIT. Use it, change it, ship your own version. See [LICENSE](LICENSE).
