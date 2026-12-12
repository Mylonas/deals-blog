#!/usr/bin/env bash
# Local scrape of the jobs-dev page sources that GitHub runners cannot read (bash port of
# jobs-dev-local.ps1): eoa-lefkosias, dimos-agias-napas, hio.
# Works ONLY in the separate clone ~/deals-blog-jobs-dev on branch jobs-dev (JOBS_DEV_CLONE
# overrides); never touches the main deals-blog repo. Always exits 0.

export PATH=/opt/homebrew/bin:$PATH
set -u
clone="${JOBS_DEV_CLONE:-$HOME/deals-blog-jobs-dev}"
ids='eoa-lefkosias,dimos-agias-napas,hio'
log="$HOME/deals-blog-jobs-dev-local.log"
Log() { printf '%s  %s\n' "$(date +%Y-%m-%dT%H:%M:%S%z)" "$1" >> "$log"; echo "$1"; }
Run() { "$@" 2>&1 | while IFS= read -r l; do Log "  $l"; done; return "${PIPESTATUS[0]}"; }

Log '=== jobs-dev local step start ==='
if [ ! -d "$clone/.git" ]; then
  Run git clone --branch jobs-dev https://github.com/Mylonas/deals-blog.git "$clone" || { Log "SKIPPED: clone failed"; exit 0; }
  (cd "$clone" && Run npm ci --no-audit --no-fund)
fi
cd "$clone" || exit 0
branch=$(git rev-parse --abbrev-ref HEAD 2>&1)
[ "$branch" = jobs-dev ] || { Log "SKIPPED: clone is on '$branch', not jobs-dev"; exit 0; }
[ -z "$(git status --porcelain)" ] || { Log 'SKIPPED: clone has uncommitted changes'; exit 0; }
Run git pull --rebase origin jobs-dev || { git rebase --abort >/dev/null 2>&1; Log 'SKIPPED: pull --rebase failed'; exit 0; }

files=(src/data/public-jobs.json src/data/public-jobs-seen.json src/data/public-jobs-pdf-cache.json)
Log "Scraping only: $ids"
Run node scripts/jobs/scrape-jobs.mjs --only "$ids"
if [ $? -ne 0 ]; then
  Log 'ERROR: scrape failed - not pushing'
  git checkout -- "${files[@]}" >/dev/null 2>&1
  exit 0
fi
git add -- "${files[@]}"
if git diff --cached --quiet; then Log 'No change; nothing to push.'; exit 0; fi
Run git commit -m "chore(jobs-dev): local refresh of eoa-lefkosias, dimos-agias-napas, hio $(date +%Y-%m-%d)"
pushed=0
for i in 1 2 3; do
  if Run git push origin jobs-dev; then pushed=1; break; fi
  Run git pull --rebase origin jobs-dev || { git rebase --abort >/dev/null 2>&1; break; }
done
[ "$pushed" = 1 ] || { Log 'ERROR: push failed; commit stays local'; exit 0; }
Run gh workflow run update-jobs-dev.yml --ref master
Log 'Pushed and triggered update-jobs-dev.yml'
exit 0
