#!/usr/bin/env bash
# P1: deploy the hello-world Worker to Workers Free. NICK RUNS THIS, never the unattended runner.
# Requires: `pnpm dlx wrangler login` done once (or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID set).
set -euo pipefail
cd "$(dirname "$0")/../deploy/hello"
pnpm dlx wrangler deploy --dry-run --outdir dist   # prints bundle size, deploys nothing
read -r -p "Deploy to Cloudflare Workers Free now? [y/N] " yn
[ "$yn" = "y" ] || { echo "Not deployed."; exit 0; }
pnpm dlx wrangler deploy
