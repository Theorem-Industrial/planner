#!/usr/bin/env bash
# Unattended task runner for Truda.
# Works through docs/TASKS.md one task at a time on the Mac Mini:
#   branch from dev → Claude Code builds → checks → PR → merge into dev → next task.
# Nothing touches main. Nick reviews dev → main when he's back.
#
# Usage (inside tmux):
#   caffeinate -dims ./scripts/run-tasks.sh
# Options (env vars):
#   HOURS=4            stop starting new tasks after this many hours (default 8)
#   MAX_TASKS=10       stop after this many tasks (default 20)
#   MAX_FAILS=2        stop after this many failed/blocked tasks in a row (default 2)
#   NTFY_TOPIC=xyz     push notifications to the ntfy app on your phone (topic = random secret string)

set -uo pipefail
cd "$(dirname "$0")/.."
mkdir -p logs

HOURS=${HOURS:-8}
MAX_TASKS=${MAX_TASKS:-20}
MAX_FAILS=${MAX_FAILS:-2}
NTFY_TOPIC=${NTFY_TOPIC:-}
DEADLINE=$(( $(date +%s) + HOURS * 3600 ))
# No GitHub remote yet? Run fully local (nothing leaves the Mac Mini).
if git remote get-url origin >/dev/null 2>&1; then REMOTE=1; else REMOTE=0; fi
r() { [ "$REMOTE" = 1 ] && "$@"; }

notify() {
  echo "[$(date '+%H:%M')] $1"
  if [ -n "$NTFY_TOPIC" ]; then
    curl -s -H "Title: Truda build" -d "$1" "https://ntfy.sh/$NTFY_TOPIC" >/dev/null || true
  fi
}

run_checks() {
  # Re-verify independently of what Claude says it ran.
  pnpm install --frozen-lockfile >/dev/null 2>&1 || pnpm install || return 1
  pnpm lint && pnpm typecheck && pnpm test || return 1
  if [ -d supabase ] && ! git diff --quiet dev -- supabase; then
    supabase start >/dev/null 2>&1 || true
    supabase db reset && supabase test db || return 1
  fi
  return 0
}

run_claude() {
  # $1 = prompt, $2 = log file. Retries while waiting out usage limits.
  local tries=0
  while :; do
    claude -p "$1" \
      --permission-mode acceptEdits \
      --max-turns 200 \
      --output-format json > "$2" 2>&1
    local code=$?
    if [ $code -eq 0 ]; then return 0; fi
    if grep -qiE "usage limit|rate limit|limit reached|overloaded" "$2" && [ $tries -lt 8 ]; then
      tries=$((tries + 1))
      notify "Hit a usage limit; waiting 30 min (retry $tries/8)"
      sleep 1800
      continue
    fi
    return $code
  done
}

mark_task() {
  # $1 = line number, $2 = x or !
  perl -i -pe "s/^- \[ \]/- [$2]/ if \$. == $1" docs/TASKS.md
}

done_count=0
fail_streak=0
notify "Runner started. Up to $MAX_TASKS tasks / $HOURS h."

while [ $done_count -lt $MAX_TASKS ] && [ "$(date +%s)" -lt $DEADLINE ] && [ $fail_streak -lt $MAX_FAILS ]; do
  git checkout -q dev || { notify "Couldn't switch to dev, stopping."; break; }
  if [ "$REMOTE" = 1 ]; then git fetch -q origin && git pull -q --ff-only origin dev || { notify "Couldn't update dev, stopping."; break; }; fi

  line=$(grep -n -m1 '^- \[ \] ' docs/TASKS.md) || { notify "Task queue is empty. Done."; break; }
  lineno=${line%%:*}
  task=${line#*- \[ \] }
  id=$(echo "$task" | awk '{print $1}')
  branch="claude/$(echo "$id" | tr '[:upper:]' '[:lower:]')-$(date +%m%d-%H%M)"
  log="logs/$id-$(date +%m%d-%H%M).json"

  git checkout -q -b "$branch"
  notify "Starting $id"

  prompt="You are running unattended; nobody can answer questions. Follow CLAUDE.md exactly.
Your task: $task
Read docs/ARCHITECTURE.md and docs/HANDOFF.md first. Commit as you go. Before finishing, run all checks listed in CLAUDE.md and fix failures. Then overwrite docs/HANDOFF.md and commit."

  run_claude "$prompt" "$log"

  result="ok"
  if head -1 docs/HANDOFF.md | grep -q '^BLOCKED'; then
    result="blocked"
  elif ! run_checks > "$log.checks" 2>&1; then
    # One repair attempt with the failure output.
    fix_prompt="You are running unattended. The checks failed after task $id. Here is the end of the output:
$(tail -80 "$log.checks")
Fix the failures without widening scope, rerun the checks, update docs/HANDOFF.md, and commit."
    run_claude "$fix_prompt" "$log.fix"
    run_checks > "$log.checks" 2>&1 || result="failed"
  fi

  # Safety net: commit anything left uncommitted (.env files are gitignored).
  git add -A && git commit -q -m "$id: wrap-up" >/dev/null 2>&1 || true
  r git push -q -u origin "$branch"

  if [ "$result" = "ok" ]; then
    r gh pr create --base dev --head "$branch" --title "$id — $(echo "$task" | cut -c1-80)" --body-file docs/HANDOFF.md >/dev/null 2>&1 || true
    git checkout -q dev
    git merge -q --no-ff "$branch" -m "Merge $branch into dev" || { git merge --abort; notify "$id merge conflict, stopping."; break; }
    mark_task "$lineno" "x"
    git commit -q -am "Queue: $id done"
    r git push -q origin dev
    done_count=$((done_count + 1)); fail_streak=0
    notify "✅ $id merged into dev. $(sed -n '2,4p' docs/HANDOFF.md | tr '\n' ' ' | cut -c1-200)"
  else
    r gh pr create --draft --base dev --head "$branch" --title "[$result] $id" --body-file docs/HANDOFF.md >/dev/null 2>&1 || true
    git checkout -q dev
    mark_task "$lineno" "!"
    git commit -q -am "Queue: $id $result"
    r git push -q origin dev
    fail_streak=$((fail_streak + 1))
    notify "⚠️ $id $result. Draft PR open. $(head -1 "$log.checks" 2>/dev/null | cut -c1-120)"
  fi
done

notify "Runner stopped. $done_count task(s) merged into dev. Review: dev → main PR."
