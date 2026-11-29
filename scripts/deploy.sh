#!/usr/bin/env bash
# Build the planner with OpenNext, show the bundle size from a dry run, ask y/N, then deploy.
# NICK RUNS THIS, never the unattended runner. Requires `pnpm exec wrangler login` once
# (or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID in the shell).
#
# Refuses to run unless apps/web/wrangler.jsonc has the Worker name "planner" and workers_dev false.
set -euo pipefail
cd "$(dirname "$0")/../apps/web"

config=$(sed 's#^[[:space:]]*//.*$##' wrangler.jsonc)   # JSONC without full-line comments
name=$(printf '%s' "$config" | grep -o '"name": *"[^"]*"' | head -1 | sed 's/.*: *"//;s/"//')
workers_dev=$(printf '%s' "$config" | grep -o '"workers_dev": *[a-z]*' | head -1 | sed 's/.*: *//')
[ "$name" = "planner" ] || { echo "Refusing: Worker name is '$name', expected 'planner'."; exit 1; }
[ "$workers_dev" = "false" ] || { echo "Refusing: workers_dev is '${workers_dev:-unset}', expected false."; exit 1; }
if printf '%s' "$config" | grep -q "ACCESS_DEV_BYPASS"; then
  echo "Refusing: ACCESS_DEV_BYPASS must never appear in wrangler.jsonc."; exit 1
fi

pnpm cf:build
pnpm exec wrangler deploy --dry-run --outdir .open-next/dry   # prints Total Upload / gzip size, deploys nothing
du -sh .open-next/dry/*.js 2>/dev/null || true
if [ "${PLANNER_ASSUME_YES:-}" = "1" ]; then
  yn=y   # GitHub Actions deploy (.github/workflows/deploy.yml) answers for Nick
else
  read -r -p "Deploy Worker 'planner' to planner.theoremindustrial.com now? [y/N] " yn
fi
[ "$yn" = "y" ] || { echo "Not deployed."; exit 0; }
pnpm exec wrangler deploy
