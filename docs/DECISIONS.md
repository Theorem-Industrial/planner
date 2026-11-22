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

## Pending

- **Hosting (P1):** whether Next.js on Workers Free fits the 10 ms CPU limit. Outcome to be recorded here after the P1 measurement.
