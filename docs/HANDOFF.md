# Handoff — P4c, P5, P6, P8, P9 built (branch feat/finish-planner, not deployed)

Built from Claude chat on 2026-11-28. Everything is on branch `feat/finish-planner` with a PR into `dev`. Nothing deployed, no remote migration run. `pnpm lint && pnpm typecheck && pnpm test` pass (all suites, including the D1 contract suite on local Miniflare); OpenNext dry run is 1428 KiB gzip.

## What's new
- **Weekly Focus:** a status board (To do | Scheduled | Delegated | In Progress | Done) is the default view; the A/B/C board is still there as "Priority plan". Scheduled asks for a date, Delegated asks for a name. A/B/C filter chips. Drag within a column to reprioritize.
- **Summary:** year and quarter signal with bars, objectives and key results you can add, edit and update by hand. Link an item to a key result from its detail panel (KR tag).
- **Calendar:** Month / Week / Day. Tap a chip to edit or reschedule. Drag within a day (week/day view) to reorder.
- **API:** `/api/v1/signal`, `/okrs`, `/weeks`, `/weeks/:id`, `/export`.
- **Icons:** new app icon. Delete and re-add the home screen icon on the iPhone to see it.

## Run it (Nick, on the Mini)
1. `cd ~/Projects/command-center && git fetch origin && git checkout dev && git pull` (after merging the PR), then `pnpm install`.
2. **Check the remote schema first.** `cd apps/web && pnpm exec wrangler d1 execute planner --remote --command "SELECT name FROM pragma_table_info('items')"`. You should see `lane`, `rank`, `category` (0002). If they're missing, 0002 never reached the remote and the live board is broken until it does.
3. `scripts/apply-migrations.sh` → should list `0003_status_columns.sql` (and 0002 if step 2 showed it missing). Answer y.
4. `scripts/deploy.sh`.
5. Phone: open the site, check the Status board, Summary and Calendar. Re-add to Home Screen for the new icon (P8 sign-off is yours: record it here).

## Decisions (details in DECISIONS.md, 2026-11-28)
- P4c uses a separate `stage` field instead of new status values, so signal, carry-over and the P7 importer are untouched.
- Service token for `/api/v1` is accepted only when `ACCESS_SERVICE_CLIENT_ID` is set (P10 needs it). Not set today.

## Still open
- P10 nightly backup Action (needs your private repo, service token and secret).
- P7 Notion import: waiting on the CSV export.
- Not verified on a real iPhone from here: long-press drag on the status board and calendar.

## Found while working
- 0002's remote state is unclear: the Nov 25 remote check said "No migrations to apply" before 0002 was finalized. Step 2 above settles it.
- `main` is still the old Supabase-era snapshot (stale CLAUDE.md). Merge dev → main once you're happy with this build.
