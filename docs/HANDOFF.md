# Handoff — Backend change: Supabase out, Cloudflare D1 in

## Done
- Moved `supabase/` into `attic/` (git-ignored). Removes `project_id = "command-center"` and the empty migrations/tests dirs.
- `docs/ARCHITECTURE.md`: §3 database, §4 layout, env vars, §6 and the open decision now describe D1 + Cloudflare Access (no Supabase env vars, no RLS, no allowlist).
- `src/store/planner-store.ts`: comment now says d1 instead of supabase.
- lint and typecheck pass.

## Needs Nick (files I'm not allowed to edit)
- **`docs/TASKS.md`**: replace T18–T21 with P1–P4 from the decision. Suggested text:
  - P1 Hello-world deploy to Cloudflare; measure CPU/bundle vs Workers Free (10 ms CPU); fall back to static SPA + thin D1 API Worker, then Workers Paid if blocked. Record outcome. Max one session.
  - P2 D1 migration + `src/store/d1-store.ts`; existing contract suite passes unchanged.
  - P3 Cloudflare Access (Google, one email) in front of the app; check from phone. Needs Nick.
  - P4 One-off import from JSON file store; scheduled D1 → JSON backup.
- **`CLAUDE.md`**: drop the Environment and Database sections and the supabase/Docker lines in the checks rule.
- **`scripts/run-tasks.sh`**: lines ~11 and 57–59 run supabase tests if `supabase/` changed. Harmless now that the dir is gone; remove when convenient.
- **`.claude/settings.json`**: supabase permission entries are now dead.
- **`.env.example`** (couldn't read it): remove `NEXT_PUBLIC_SUPABASE_*`.
- Note: the runner would pick up T18 next if TASKS.md isn't updated.

## Decisions
- Left `docs/draft-sql/` in place as an old Postgres reference. Say if you want it moved to `attic/`.
- Did not merge anything into main; main's `20261108000000_core.sql` is untouched there (retire it later by not merging).

## Found while working
- None.
