#!/usr/bin/env bash
# Daily local scrape for the sources GitHub Actions cannot reach (macOS/bash port of
# local-daily.ps1). See that file for the full background: Bazaraki cars, EAC jobs and the
# Foody souvlaki/coffee scans only work from a residential IP.
#
# Every step is independent: a failure in one is logged and the others still run.
# A scrape that exits non-zero is NEVER committed.
#
# Run from launchd (minimal PATH, hence the export below). Takes roughly 60-75 minutes.

export PATH=/opt/homebrew/bin:$PATH
set -u

# DEALS_BLOG_REPO lets a test run use another checkout; the scheduled job never sets it.
repo="${DEALS_BLOG_REPO:-$HOME/repos/deals-blog}"
cd "$repo" || exit 1

log="$repo/scripts/ci/local-daily.log"
Log() { printf '%s  %s\n' "$(date +%Y-%m-%dT%H:%M:%S%z)" "$1" >> "$log"; }

changed=0
failures=()

# Run a command, logging each output line with a prefix; returns the command's exit code.
logrun() {
  local prefix=$1; shift
  "$@" 2>&1 | while IFS= read -r l; do Log "${prefix}${l}"; done
  return "${PIPESTATUS[0]}"
}

# Run `npm run <script>`; true only when it exited 0.
Scrape() {
  local label=$1 script=$2 rc
  Log "Scraping $label"
  logrun "  " npm run "$script"; rc=$?
  if [ "$rc" -ne 0 ]; then
    Log "ERROR: '$label' scrape exited $rc - leaving its data untouched"
    failures+=("$label")
    return 1
  fi
  return 0
}

ScrapeNode() {
  local label=$1 scriptPath=$2 rc
  Log "Scraping $label"
  logrun "  " node "$scriptPath"; rc=$?
  if [ "$rc" -ne 0 ]; then
    Log "ERROR: '$label' scrape exited $rc - not committing (it may only be a carried-over scan)"
    failures+=("$label")
    return 1
  fi
  return 0
}

# undo a failed/partial scrape so the next step's commit does not pick it up. New files
# (e.g. today's history snapshot) must go too: left untracked they block the next pull.
Restore() { git checkout -- "$@" >/dev/null 2>&1; git clean -fdq -- "$@" >/dev/null 2>&1; }

# Rebase local commits onto origin/master. CI rewrites the same generated files all day, so
# conflicting hunks take this machine's copy, then the merged price files are rebuilt from
# GitHub's latest Wolt/Bolt scans plus the local Foody one.
SyncMaster() {
  local kind f merged before base
  logrun "  git fetch: " git fetch origin master || return 1
  before=$(git rev-parse HEAD)
  base=$(git merge-base "$before" origin/master) || return 1
  if ! logrun "  git rebase: " git rebase --autostash -X theirs origin/master; then
    logrun "  git rebase --abort: " git rebase --abort
    return 1
  fi
  for kind in souvlaki coffee; do
    git diff --quiet origin/master HEAD -- "src/data/$kind-prices-foody.json" && continue
    merged="src/data/$kind-prices.json"
    git checkout origin/master -- "$merged"
    if ! logrun "  re-merge: " node "scripts/merge-$kind-sources.mjs"; then
      git checkout HEAD -- "$merged"
      return 1
    fi
    git add -- "$merged" "src/data/history/$kind"
    git diff --cached --quiet || logrun "  git: " git commit -m "chore: re-merge $kind prices $(date +%Y-%m-%d)" || return 1
  done
  # public-jobs files are one scan's snapshot: never keep a line-level mix of two
  if ! git diff --quiet "$base" "$before" -- 'src/data/public-jobs*.json'; then
    logrun "  re-merge jobs: " node scripts/merge-jobs-data.mjs "$before" origin/master || return 1
    git add -- 'src/data/public-jobs*.json'
    git diff --cached --quiet || logrun "  git: " git commit -m "chore: re-merge public-sector jobs $(date +%Y-%m-%d)" || return 1
  fi
  # a line-level resolution must never publish broken JSON
  for f in $(git diff --name-only --diff-filter=AM origin/master HEAD -- '*.json'); do
    node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8").replace(/^\uFEFF/,""))' "$f" 2>/dev/null ||
      { Log "ERROR: $f is not valid JSON after rebase"; return 1; }
  done
}

# CommitIf "message" path...
CommitIf() {
  local message=$1; shift
  git add -- "$@"
  if ! git diff --cached --quiet; then
    if git commit -m "$message" >/dev/null 2>&1; then
      changed=1
      Log "Committed: $message"
    else
      Log "ERROR: commit failed: $message"
      failures+=("commit: $message")
    fi
  else
    Log "No change: $message"
  fi
}

# Run one step function; whatever happens inside, the next step still runs.
Step() {
  local name=$1 fn=$2
  if ! "$fn"; then
    Log "ERROR: step '$name' failed"
    failures+=("$name")
  fi
}

today=$(date +%Y-%m-%d)
Log "=== local daily start ==="

# jobs-dev page: runs first, in its own clone, regardless of anything below.
jd="$repo/scripts/ci/jobs-dev-local.sh"
if [ -f "$jd" ]; then
  logrun "  jobs-dev: " bash "$jd" || Log "ERROR: jobs-dev step exited non-zero"
fi
cd "$repo" || exit 1

# The job commits to master. Refuse to run on a feature branch.
branch=$(git rev-parse --abbrev-ref HEAD 2>&1)
if [ "$branch" != "master" ]; then
  Log "SKIPPED: the repo is on branch '$branch', not master. Check out master (or finish the work) and the next run will go ahead."
  exit 2
fi

step_pull() {
  Log 'Pulling latest master'
  # A run that died mid-rebase would block every later run: clear it first.
  if [ -e .git/rebase-merge ] || [ -e .git/rebase-apply ]; then
    Log '  a rebase from an earlier run was left open; aborting it'
    logrun "  git: " git rebase --abort
  fi
  if ! SyncMaster; then
    Log '  could not sync with origin/master (unpushed work kept, fix by hand)'
    return 1
  fi
  return 0
}
Step 'pull' step_pull

step_jobs() {
  # Full public-sector jobs scrape from a residential IP: gets the EAC and any other blocked source.
  local files=(src/data/public-jobs.json src/data/public-jobs-seen.json src/data/public-jobs-pdf-cache.json src/data/public-jobs-orgs.json)
  if Scrape 'public-sector jobs (full)' jobs; then
    CommitIf "chore: local jobs refresh (incl. EAC) $today" "${files[@]}"
  else Restore "${files[@]}"; fi
  return 0
}
Step 'jobs' step_jobs

step_cars() {
  # Bazaraki cars - Cloudflare blocks CI, so this is the only path that works.
  local files=(src/data/bazaraki-cars.json)
  if Scrape 'Bazaraki cars' cars:local; then
    CommitIf "chore: update bazaraki cars $today" "${files[@]}"
  else Restore "${files[@]}"; fi
  return 0
}
Step 'cars' step_cars

# The Foody scans drive headless Chromium; check the Playwright browser first and install if missing.
EnsurePlaywright() {
  logrun "  pw: " node scripts/ci/check-playwright.mjs && return 0
  Log 'Playwright browser missing or unusable - installing chromium (node node_modules/playwright/cli.js install chromium)'
  logrun "  pw-install: " node node_modules/playwright/cli.js install chromium
  if logrun "  pw: " node scripts/ci/check-playwright.mjs; then
    Log 'Playwright browser installed and verified'
    return 0
  fi
  Log 'ERROR: Playwright browser still unusable after install'
  failures+=('playwright browser')
  return 1
}
pwOk=""

step_foody_souvlaki() {
  if [ -z "$pwOk" ]; then
    if EnsurePlaywright; then pwOk=1; else pwOk=0; fi
  fi
  if [ "$pwOk" != 1 ]; then Log 'Playwright browser unavailable - skipping the Foody scans'; return 1; fi
  # Foody blocks GitHub's runners; nothing is committed when discovery is blocked (non-zero exit).
  local files=(src/data/souvlaki-prices-foody.json src/data/souvlaki-prices.json src/data/history/souvlaki)
  if ScrapeNode 'Foody souvlaki' scripts/update-souvlaki-prices-foody.mjs; then
    CommitIf "chore: update souvlaki prices from Foody (local) $today" "${files[@]}"
  else Restore "${files[@]}"; fi
  return 0
}
Step 'foody-souvlaki' step_foody_souvlaki

step_foody_coffee() {
  if [ "$pwOk" != 1 ]; then Log 'Playwright browser unavailable - skipping the Foody scans'; return 1; fi
  local files=(src/data/coffee-prices-foody.json src/data/coffee-prices.json src/data/history/coffee)
  if ScrapeNode 'Foody coffee' scripts/update-coffee-prices-foody.mjs; then
    CommitIf "chore: update coffee prices from Foody (local) $today" "${files[@]}"
  else Restore "${files[@]}"; fi
  return 0
}
Step 'foody-coffee' step_foody_coffee

step_push() {
  if [ "$changed" -ne 1 ]; then
    Log 'Nothing changed; no push.'
    return 0
  fi
  # origin usually moves on during the run: rebase onto it and retry, with growing waits.
  Log 'Pushing (rebase-on-reject, up to 5 tries)'
  local pushed=0 i w
  local waits=(0 15 45 90 180)
  for i in 1 2 3 4 5; do
    w=${waits[$((i - 1))]}
    if [ "$w" -gt 0 ]; then Log "  waiting ${w}s before attempt $i"; sleep "$w"; fi
    if logrun "  git push: " git push origin master; then pushed=1; break; fi
    Log "Push rejected (attempt $i); rebasing on origin/master"
    SyncMaster || break
  done
  if [ "$pushed" -eq 1 ]; then
    gh workflow run deploy.yml --ref master
    Log 'Pushed and triggered redeploy.'
  else
    Log 'ERROR: push failed - commits are local only.'
    failures+=('push')
  fi
  return 0
}
Step 'push' step_push

mins=$(awk -v s="$SECONDS" 'BEGIN{printf "%.1f", s/60}')
if [ "${#failures[@]}" -gt 0 ]; then
  summary=$(printf '%s; ' "${failures[@]}"); summary=${summary%; }
  Log "Done with failures after $mins min: $summary"
  exit 1
fi
Log "Done in $mins min."
exit 0
