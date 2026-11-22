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
