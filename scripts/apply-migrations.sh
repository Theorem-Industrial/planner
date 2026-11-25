#!/usr/bin/env bash
# Apply the D1 migrations in /migrations to the REMOTE `planner` database. NICK RUNS THIS,
# never the unattended runner. It asks y/N first; nothing is applied on `n`.
# Requires: `pnpm exec wrangler login` done once, or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID in the shell.
#
# To try the migrations on a throwaway LOCAL database instead (no account needed):
#   cd apps/web && pnpm exec wrangler d1 migrations apply planner --local
set -euo pipefail
cd "$(dirname "$0")/../apps/web"

echo "Pending migrations on the remote 'planner' database:"
pnpm exec wrangler d1 migrations list planner --remote
read -r -p "Apply them to the REMOTE planner database now? [y/N] " yn
[ "$yn" = "y" ] || { echo "Not applied."; exit 0; }
pnpm exec wrangler d1 migrations apply planner --remote
