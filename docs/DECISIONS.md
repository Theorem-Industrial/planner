# Decisions

Newest last. `docs/DIRECTIVES.md` is the source of truth; this file records decisions made on top of it.

## 2026-11-22 — Backend is Cloudflare D1 + Cloudflare Access; Supabase is retired

- **Backend:** Cloudflare D1 (SQLite), one database named `planner`, behind one Cloudflare Worker.
- **Login:** Cloudflare Access (Google, one allowed email). No in-app auth, no user tables.
- **Supabase retired for good.** Nick's earlier "keeping Supabase" message is void. No Supabase, Docker or pgTAP.
- **Why:** $0/month target, web app on laptop and iPhone, single user.
- **Kept:** commits `d55b3cb` (supabase/ moved to attic, ARCHITECTURE for D1) and `0f5ffa8` (DIRECTIVES.md added, draft-sql retired).
- **Superseded:** old T18–T21 (Supabase plan), removed from `docs/TASKS.md` and replaced by P1–P8.
- **Conflict rule:** where `docs/DIRECTIVES.md` and existing code or `docs/ARCHITECTURE.md` disagree, DIRECTIVES wins. The reconciliation list is in the P-series tasks in `docs/TASKS.md`.

## 2026-11-22 — Hosting: keep Next.js on Workers Free (PROVISIONAL)

- **Measured (P1):** `planner-next-test` (OpenNext on Workers Free) deployed fine. Gzip bundle 1341.81 KiB (limit: 64 MiB uncompressed, no compressed limit). Startup 29 ms (limit 1 s). `/`, `/week`, `/items` and `/day/2026-11-22` loaded several times with no Error 1102.
- **Not measured:** CPU ms per request. No numbers were captured, and the app ran on the in-memory store, not D1.
- **Decision rule (DIRECTIVES §1):** if it passes, keep Next. If not, static SPA plus a thin API Worker (Hono or similar). If still blocked, Workers Paid ($5/month) is acceptable.
- **Decision:** keep Next.js, provisionally.
- **Revisit:** re-measure CPU per request against D1 at the end of P2g. If it exceeds the 10 ms Free limit, revisit this decision using the rule above.

## 2026-11-25 — Repo layout: one Worker, pnpm workspace (P2f)

- **Layout:** `packages/domain` (pure TypeScript, no I/O: types, dates, slot rules, carry-over, signal, quick-add, the `PlannerStore` interface, the memory store and the contract suite), `apps/web` (the Next.js app plus the file store and `getStore`, which need Node), `apps/api` (API handler code, placeholder until P6), `migrations/` (D1, from P2g).
- **Why one Worker:** Next.js stays (P1 provisional decision) and OpenNext already produces one Worker that serves pages, static assets and route handlers, so the JSON API is mounted from a Next route handler in `apps/web` and `apps/api` is a code folder, not a second deployable. A separate API Worker would add a second deploy, a second Access policy and a service binding for no gain on the Free plan, and it can still be split out later because the API code is already isolated. The domain package ships TypeScript source (`exports` point at `src/*.ts`) and Next compiles it through `transpilePackages`, so there is no build step to keep in sync. The memory store and contract suite live in the domain package so the future `d1-store.ts` is tested against the same suite; the file store stays in the web app because it uses Node `fs`.
- **Check:** the OpenNext dry run after the move is 6522 KiB uncompressed / 1341.83 KiB gzip, unchanged from the P1 measurement (Workers Free limit: 64 MiB uncompressed).

## 2026-11-25 — Day plans and board check are out of v1; landing page (P2g)

- **Day plans:** dropped from the `PlannerStore` interface, the contract suite, the stores and the D1 schema (out of v1, with the board-check answer). `dayTop3Share` and the rest of `day.ts` stay as legacy domain code until P4 deletes them. The Day and Review screens were removed now (moved to `attic/removed-v1/`) because they cannot run without day plans; the app's tab bar is Week and Items until P4 builds the new navigation, and `/` redirects to `/week`.
- **Board check:** the weekly board check is a static reminder line; `board_check` is gone from the `Week` type, the store and the schema.
- **Landing page:** the app opens on Weekly Focus. Summary is first in tab order but is not the landing page.

## 2026-11-25 — D1 schema notes (P2g)

- **Tables** (`migrations/0001_core.sql`): `weeks`, `items`, `objectives`, `key_results`, `week_snapshots`, `settings` per DIRECTIVES §5, plus `item_events` (item events are kept). No `board_check`, no day plans, no user tables. Every table has a text id (UUIDs from `crypto.randomUUID()`) and `updated_at`.
- **Deviations from the §5 column lists:** `weeks.focus_areas` (JSON) holds the per-week focus-area names that carry over to the next week (§5 only lists names under `settings`); `items.status` (open/done/dropped), `notes`, `move_count`, `code`, `carried_weeks` and `sub` are kept as decided earlier. `weeks.status/closed_at` exist but stay `open`/NULL until P6 writes snapshots. `week_snapshots` and `settings` have no store methods yet (P6 and later).
- **Store:** `d1-store.ts` runs the same domain functions as the memory store and writes each change in one D1 `batch` (a transaction). `getStore()` uses D1 when the Worker has the `PLANNER_DB` binding, or when `PLANNER_STORE=d1`.
- **Tests:** the full contract suite runs against a local, in-memory D1 (wrangler `getPlatformProxy`, Miniflare under the hood, `persist: false`, no remote bindings, no `.env` files).
- **Still open (P1):** CPU per request against D1 has not been measured; that needs the migrations applied and a deploy, which Nick runs.

## 2026-11-25 — Cloudflare Access setup (P3)

- **Access app** (configured in the dashboard by Nick): `planner.theoremindustrial.com`, one-time PIN, policy allows only `nick@theoremindustrial.com`. Team domain `wild-queen-2809.cloudflareaccess.com`; AUD tag `4671b4e9…12ad3` (full value in `apps/web/wrangler.jsonc`). These are public identifiers, so they are plain `vars`, not secrets.
- **Worker:** final name `planner`; `workers_dev` and `preview_urls` are false, so the only way in is the custom domain behind Access. `routes` is the custom domain `planner.theoremindustrial.com`. The D1 binding is unchanged.
- **Defense in depth:** `apps/web/worker.ts` wraps the OpenNext Worker. Every request, static files and API routes included (`assets.run_worker_first`), must carry a valid `Cf-Access-Jwt-Assertion` header or gets a bare 403. `src/access/verify-access.ts` uses `jose` with a cached remote JWKS (10 minute cache) from `https://wild-queen-2809.cloudflareaccess.com/cdn-cgi/access/certs` and checks: RS256 only, issuer `https://wild-queen-2809.cloudflareaccess.com`, audience contains the AUD tag, `exp` and `nbf`, and the `email` claim equals `ALLOWED_EMAIL`. It fails closed: a missing or malformed var, a missing token, a failed key fetch, anything else wrong, all return 403.
- **Local development:** `ACCESS_DEV_BYPASS=1` skips the check, only for requests to localhost, 127.0.0.1 or [::1]. It is read from the environment only (`.dev.vars` or the shell) and a test and `scripts/deploy.sh` both fail if it appears in wrangler config. `next dev` has no Worker, so it never checks.
- **Manifest:** served by a route (`app/manifest.webmanifest/route.ts`) and linked once from the root layout with `crossorigin="use-credentials"`, so the browser sends the Access cookie when it fetches it. (Next's `manifest.ts` file convention adds a bare link instead, so it was dropped.)
- **Not covered yet:** an Access service token (for the nightly backup and `/api/v1`, P6/P7) has no `email` claim, so this strict check would reject it. When P6/P7 need it, allow it for `/api/v1/*` only, by `common_name`, as a recorded change.

## 2026-11-25 — Navigation and Weekly Focus behaviour (P4)

- **Tabs, in order:** Summary | Calendar | Weekly Focus | All Tasks (`/summary`, `/calendar`, `/week`, `/items`). The app opens on Weekly Focus (`/` redirects to `/week`, which redirects to this week). Summary and Calendar are placeholder pages until P5 and P9.
- **Which weeks open:** any week that exists, this week, and next week (pre-planning). Anything further ahead redirects to next week. A past week that was never started is not created: it redirects to this week. Opening this week or next week starts it (idempotent), and starting a week carries over.
- **Read only:** a week whose Saturday has passed opens read only (checkboxes, slots, add form and edit are off). "Edit this week" unlocks it in the page; every server action then sends `unlocked: true`, and without it the actions refuse changes to an ended week. The unlock is a guard against accidents, not security (one user).
- **Known gap, P6:** "Edit this week" is meant to recalculate the week's snapshot and record `corrected_at`. Snapshots are not stored yet, so for now the week's signal is always computed live from its rows. P6 writes snapshots and the correction.
- **Known wrinkle, carry-over timing:** carry-over copies the open slotted items when a week is created. If next week is opened early for pre-planning, items finished later in the current week stay open in next week's copy; clear or complete them there. A "carry again when the week starts" sync is a possible later task.
- **All Tasks:** every open item across all weeks, backlog items (no week) included, one row per task: old rows that a newer carried row replaced are hidden (`currentRows`). Filter by category via the chips; mark done, drop and edit as before.
- **Header cards:** weekly signal from the week's rows (`weeklySignal`), shown as a number, a bar and a text note ("Off focus: under 50%…"). The quarter OKR card shows an empty state until objectives exist (P5).
- **Removed:** the legacy top-3 code (`day.ts`, `DayPlan` types) is deleted (`attic/removed-v1/`).
