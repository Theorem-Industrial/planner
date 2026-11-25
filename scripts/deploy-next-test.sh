#!/usr/bin/env bash
# P1: build the Next.js app for Workers (OpenNext) and deploy it as "planner-next-test".
# NICK RUNS THIS, never the unattended runner. Never deploys as "planner" or "landingpage".
# Requires a prior `wrangler login` or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID in the shell.
set -euo pipefail
cd "$(dirname "$0")/../apps/web"
name=$(grep -o '"name": *"[^"]*"' wrangler.jsonc | head -1 | sed 's/.*: *"//;s/"//')
[ "$name" = "planner-next-test" ] || { echo "Refusing: worker name is '$name'"; exit 1; }
pnpm cf:build
pnpm exec wrangler deploy --dry-run --outdir .open-next/dry   # prints Total Upload / gzip size, deploys nothing
du -sh .open-next/dry/*.js 2>/dev/null || true
read -r -p "Deploy planner-next-test to Cloudflare Workers Free now? [y/N] " yn
[ "$yn" = "y" ] || { echo "Not deployed."; exit 0; }
pnpm exec wrangler deploy
