#!/usr/bin/env bash
# Unattended task runner.
# Works through docs/TASKS.md one task at a time on the Mac Mini:
#   branch from dev → Claude Code builds → verify → PR → merge into dev → next task.
# Nothing touches production. Nick reviews dev → production when he's back; merging it deploys.
#
# A task only counts as done when ALL of these hold:
#   1. claude exited 0 and its JSON result has no is_error;
#   2. Claude made at least one new commit that changes files outside docs/ and logs/;
#   3. docs/HANDOFF.md was rewritten (it is reset to a template at the start of each task);
#   4. the checks pass (pnpm lint/typecheck/test, plus supabase tests if supabase/ changed).
# If an attempt fails and claude's output mentions usage/limit wording, the runner waits
# and retries the same task instead of failing it. If the limit is still there after
# MAX_WAITS waits, the runner stops and leaves the task unchecked.
#
# Usage (inside tmux):
#   caffeinate -dims ./scripts/run-tasks.sh
# Options (env vars):
#   HOURS=4            stop starting new tasks after this many hours (default 8)
#   MAX_TASKS=10       stop after this many tasks (default 20)
#   MAX_FAILS=2        stop after this many failed/blocked tasks in a row (default 2)
#   MAX_WAITS=8        usage-limit waits per task before giving up (default 8)
#   LIMIT_WAIT_SECS=1800  how long each usage-limit wait lasts (default 1800 = 30 min)
#   NTFY_TOPIC=xyz     push notifications to the ntfy app on your phone (topic = random secret string)

set -uo pipefail
cd "$(dirname "$0")/.."
mkdir -p logs

HOURS=${HOURS:-8}
MAX_TASKS=${MAX_TASKS:-20}
MAX_FAILS=${MAX_FAILS:-2}
MAX_WAITS=${MAX_WAITS:-8}
LIMIT_WAIT_SECS=${LIMIT_WAIT_SECS:-1800}
NTFY_TOPIC=${NTFY_TOPIC:-}
DEADLINE=$(( $(date +%s) + HOURS * 3600 ))
LIMIT_RE='usage limit|rate limit|limit reached|hit your limit|limit will reset|weekly limit|session limit|overloaded'
RESUME_NOTE="

NOTE: an earlier attempt at this task was interrupted (usage limit). Run 'git log' and 'git status' to see any partial work, and continue from there instead of starting over."

# No GitHub remote yet? Run fully local (nothing leaves the Mac Mini).
if git remote get-url origin >/dev/null 2>&1; then REMOTE=1; else REMOTE=0; fi
r() { [ "$REMOTE" = 1 ] && "$@"; }

notify() {
  echo "[$(date '+%H:%M')] $1"
  if [ -n "$NTFY_TOPIC" ]; then
    curl -s -H "Title: Task runner" -d "$1" "https://ntfy.sh/$NTFY_TOPIC" >/dev/null || true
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

# ── HANDOFF.md template: reset at the start of each task, so "was it rewritten?" is checkable ──
handoff_template() { printf '# Handoff\n\n(Overwritten by Claude Code at the end of each task.)\n'; }

handoff_rewritten() {
  [ -s docs/HANDOFF.md ] || return 1
  ! handoff_template | cmp -s - docs/HANDOFF.md
}

# True (exit 0) if claude's JSON result says is_error, or the output isn't a valid result at all.
result_is_error() {
  if command -v python3 >/dev/null 2>&1; then
    python3 -I - "$1" <<'PY'
import json, sys
try:
    with open(sys.argv[1]) as f:
        data = json.load(f)
except Exception:
    sys.exit(0)  # not valid JSON (e.g. killed mid-run) → treat as an error
items = data if isinstance(data, list) else [data]
results = [x for x in items if isinstance(x, dict) and x.get("type") == "result"]
sys.exit(0 if (not results or results[-1].get("is_error")) else 1)
PY
  else
    grep -qE '"is_error"[[:space:]]*:[[:space:]]*true' "$1" 2>/dev/null \
      || ! grep -qE '"type"[[:space:]]*:[[:space:]]*"result"' "$1" 2>/dev/null
  fi
}

limit_hit() { grep -qiE "$LIMIT_RE" "$1" "$1.err" 2>/dev/null; }

run_claude() {
  # $1 = prompt, $2 = file for the JSON result (stderr goes to "$2.err"). Returns claude's exit code.
  claude -p "$1" \
    --permission-mode acceptEdits \
    --max-turns 200 \
    --output-format json > "$2" 2> "$2.err"
}

# Did this attempt really do the task? Needs $base (the commit the branch started from).
# $1 = claude's JSON output file, $2 = claude's exit code. Sets $reason when it returns 1.
verify_claude() {
  if [ "$2" -ne 0 ]; then reason="claude exited with code $2"; return 1; fi
  if result_is_error "$1"; then reason="claude's result had is_error (or wasn't a valid result)"; return 1; fi
  local changed
  changed=$(git diff --name-only "$base" HEAD | grep -vE '^(docs|logs)/' || true)
  if [ -z "$changed" ]; then reason="no new commit changed files outside docs/ and logs/"; return 1; fi
  if ! handoff_rewritten; then reason="docs/HANDOFF.md was not rewritten"; return 1; fi
  return 0
}

# Run claude and verify it. If verification fails and the output mentions usage/limit wording,
# wait and retry the same prompt. Sets: attempt_status = ok | blocked | failed | limit, and $reason.
attempt() {
  local prompt="$1" out="$2" waits=0 extra="" code
  while :; do
    run_claude "$prompt$extra" "$out"; code=$?
    if [[ "$(head -n 1 docs/HANDOFF.md 2>/dev/null)" == BLOCKED* ]]; then
      attempt_status="blocked"; reason="$(head -n 1 docs/HANDOFF.md)"; return
    fi
    if verify_claude "$out" "$code"; then attempt_status="ok"; return; fi
    if limit_hit "$out"; then
      if [ "$waits" -ge "$MAX_WAITS" ]; then attempt_status="limit"; return; fi
      waits=$((waits + 1))
      notify "Hit a usage limit on $id ($reason); waiting $((LIMIT_WAIT_SECS / 60)) min, then retrying (retry $waits/$MAX_WAITS)"
      sleep "$LIMIT_WAIT_SECS"
      extra="$RESUME_NOTE"
      continue
    fi
    attempt_status="failed"; return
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

  # Reset HANDOFF.md to the template (keeping the previous notes in logs/, which is git-ignored),
  # so a rewritten file proves this task wrote it. $base = where this task's own commits start.
  cp docs/HANDOFF.md logs/prev-handoff.md 2>/dev/null || true
  handoff_template > docs/HANDOFF.md
  git add docs/HANDOFF.md && git commit -q -m "$id: reset handoff" >/dev/null 2>&1 || true
  base=$(git rev-parse HEAD)

  prompt="You are running unattended; nobody can answer questions. Follow CLAUDE.md exactly.
Your task: $task
Read docs/ARCHITECTURE.md first. The previous task's handoff notes are in logs/prev-handoff.md (context only). docs/HANDOFF.md has been reset to an empty template: you MUST overwrite it with this task's handoff before you finish.
Commit as you go. The task only counts as done if you commit changes to code or tests (not only docs). Before finishing, run all checks listed in CLAUDE.md and fix failures. Then overwrite docs/HANDOFF.md and commit."

  reason=""
  attempt "$prompt" "$log"
  result="$attempt_status"

  if [ "$result" = "ok" ] && ! run_checks > "$log.checks" 2>&1; then
    # One repair attempt with the failure output.
    fix_prompt="You are running unattended. The checks failed after task $id. Here is the end of the output:
$(tail -80 "$log.checks")
Fix the failures without widening scope, rerun the checks, update docs/HANDOFF.md, and commit."
    attempt "$fix_prompt" "$log.fix"
    result="$attempt_status"
    if [ "$result" = "ok" ]; then
      run_checks > "$log.checks" 2>&1 || { result="failed"; reason="checks still failing after the repair attempt"; }
    fi
  fi
  [ "$result" = "failed" ] && [ -z "$reason" ] && reason="$(head -n 1 "$log.checks" 2>/dev/null | cut -c1-120)"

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
  elif [ "$result" = "limit" ]; then
    # Not the task's fault: leave it unchecked (the partial work stays on $branch) and stop.
    git checkout -q dev
    notify "⏸ $id: still at the usage limit after $MAX_WAITS waits. Left unchecked (partial work on $branch). Stopping."
    break
  else
    r gh pr create --draft --base dev --head "$branch" --title "[$result] $id" --body-file docs/HANDOFF.md >/dev/null 2>&1 || true
    git checkout -q dev
    mark_task "$lineno" "!"
    git commit -q -am "Queue: $id $result"
    r git push -q origin dev
    fail_streak=$((fail_streak + 1))
    notify "⚠️ $id $result: $reason. Draft PR open."
  fi
done

notify "Runner stopped. $done_count task(s) merged into dev. Review: dev → production PR (merging deploys)."
