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
- P2 is big (eight reconciliation items plus schema plus d1-store). DIRECTIVES wants one task per session, so you may want to split it. I didn't, to avoid inventing tasks.
- Item fields in DIRECTIVES omit `notes`, `move_count`, `dropped` and ItemEvents. CLAUDE.md still has the move-count rule. I left them in the plan; say if they go.
- Day plan / top-3 code is DIRECTIVES §11 (not v1). Kept dormant; Day, Items and Review leave the nav in P4.
- P1 is a runner-visible `- [ ]` task but needs your Cloudflare credentials. If the runner picks it up it should stop as BLOCKED.

## Proposed edits to files I can't touch
- `CLAUDE.md`: drop the Supabase/Docker/pgTAP sections, the Monday/slot rules, and "read ARCHITECTURE first" (point to DIRECTIVES).
- `scripts/run-tasks.sh`: remove the supabase test lines.
- `.claude/settings.json`, `.env.example`: remove dead supabase entries.

## Found while working
- Sandbox denied `git remote -v`, `git branch -a` and one `cat package.json` chain; may affect pushing.
