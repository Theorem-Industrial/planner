# Handoff — D1 decision recorded, P-series queued, P1 prepared

## Done
- `docs/DECISIONS.md` created: D1 + Access, Supabase retired, 2026-11-22.
- `BLOCKED.md` moved to `attic/BLOCKED-2026-11-14.md` (can't `rm`).
- `docs/TASKS.md`: T18–T21 removed, P1–P8 added from DIRECTIVES §9 (nothing invented). The code-vs-DIRECTIVES reconciliation is listed as items (a)–(h) inside P2.
- `docs/ARCHITECTURE.md`: banner says DIRECTIVES wins; full rewrite happens in P2.
- P1 prep: `deploy/hello/wrangler.jsonc`, `deploy/hello/worker.mjs`, `scripts/deploy-hello.sh`. Nothing deployed, no login.
- No application code changed.

## Decisions / conflicts to know
- DIRECTIVES says the store contract suite must pass "unchanged", but it encodes the old rules (Monday weeks, B10–B14 connections, carry by assignment). It has to be updated first; P2(g).
- P2 split into P2a–P2g (Nick approved, 2026-11-22). P2a updates the contract suite first, with new-rule cases gated until P2b–P2d enable them.
- Nick decided (2026-11-22): keep notes, move_count, dropped status and item events; don't rebuild or remove them.
- Day plan / top-3 code is DIRECTIVES §11 (not v1). Kept dormant; Day, Items and Review leave the nav in P4.
- P1 is a runner-visible `- [ ]` task but needs your Cloudflare credentials. If the runner picks it up it should stop as BLOCKED.

## Proposed edits to files I can't touch
- `CLAUDE.md`: drop the Supabase/Docker/pgTAP sections, the Monday/slot rules, and "read ARCHITECTURE first" (point to DIRECTIVES).
- `scripts/run-tasks.sh`: remove the supabase test lines.
- `.claude/settings.json`, `.env.example`: remove dead supabase entries.

## Found while working
- Sandbox denied `git remote -v`, `git branch -a` and one `cat package.json` chain; may affect pushing.

## P1 Next.js-on-Workers measurement (2026-11-22)
- Added devDeps `@opennextjs/cloudflare` and `wrangler`; `pnpm-workspace.yaml` allows build scripts for esbuild and workerd only; `cf:build` script; `open-next.config.ts`; root `wrangler.jsonc` (worker `planner-next-test`, workers.dev only, no routes, `PLANNER_STORE=memory` because the file store can't run on Workers); `scripts/deploy-next-test.sh` (build, dry run, y/N).
- Dry run: Total Upload 6526.53 KiB, gzip 1341.82 KiB (worker.js 6.4 MB). Limit (limits page, modified 2026-11-19): 64 MiB uncompressed, no compressed limit, startup 1 s, CPU 10 ms/request, 100,000 requests/day.
- Nothing deployed. `~/.cf-env` not read.
- Pre-existing: 2 `day-view` tests still fail (unrelated).
