# Local scrape of the jobs-dev page sources that GitHub runners cannot read:
#   eoa-lefkosias, dimos-agias-napas (0 rows on CI) and hio (gesy vacancies, times out on CI).
# Works ONLY in the separate clone C:\Users\mikmy\deals-blog-jobs-dev on branch jobs-dev; never
# touches the main deals-blog repo. Called by local-daily.ps1 first, independent of its other steps.
# Safe to run alone:  powershell -NoProfile -ExecutionPolicy Bypass -File jobs-dev-local.ps1
# Skips the push if the scrape fails. ASCII-only on purpose (Windows PowerShell 5.1).

$ErrorActionPreference = 'Continue'
$clone = 'C:\Users\mikmy\deals-blog-jobs-dev'
$ids = 'eoa-lefkosias,dimos-agias-napas,hio'
$log = 'C:\Users\mikmy\deals-blog-jobs-dev-local.log'
function Log($m) { Add-Content -Path $log -Value "$(Get-Date -Format o)  $m" -Encoding UTF8; Write-Host $m }

try {
  Log '=== jobs-dev local step start ==='
  if (-not (Test-Path (Join-Path $clone '.git'))) { Log "SKIPPED: $clone is not a git clone"; exit 0 }
  Set-Location $clone

  $branch = (git rev-parse --abbrev-ref HEAD 2>&1 | Out-String).Trim()
  if ($branch -ne 'jobs-dev') { Log "SKIPPED: clone is on '$branch', not jobs-dev"; exit 0 }
  $dirty = (git status --porcelain 2>&1 | Out-String).Trim()
  if ($dirty) { Log "SKIPPED: clone has uncommitted changes: $dirty"; exit 0 }

  git pull --rebase origin jobs-dev 2>&1 | ForEach-Object { Log "  git: $_" }
  if ($LASTEXITCODE -ne 0) { git rebase --abort 2>&1 | Out-Null; Log 'SKIPPED: pull --rebase failed'; exit 0 }

  $files = @('src/data/public-jobs.json', 'src/data/public-jobs-seen.json', 'src/data/public-jobs-pdf-cache.json')
  Log "Scraping only: $ids"
  $out = & node scripts/jobs/scrape-jobs.mjs --only $ids 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE
  $out | ForEach-Object { Log "  $_" }
  if ($code -ne 0) {
    Log "ERROR: scrape exited $code - not pushing"
    git checkout -- $files 2>&1 | Out-Null
    exit 0
  }

  $json = Get-Content (Join-Path $clone 'src/data/public-jobs.json') -Raw | ConvertFrom-Json
  foreach ($s in $json.sources) { if (($ids -split ',') -contains $s.id) { Log "  source $($s.id): found=$($s.found) kept=$($s.count) error=$($s.error)" } }

  git add $files 2>&1 | Out-Null
  git diff --cached --quiet
  if ($LASTEXITCODE -eq 0) { Log 'No change; nothing to push.'; exit 0 }
  git commit -m "chore(jobs-dev): local refresh of eoa-lefkosias, dimos-agias-napas, hio $(Get-Date -Format 'yyyy-MM-dd')" 2>&1 | ForEach-Object { Log "  git: $_" }

  $pushed = $false
  foreach ($i in 1..3) {
    git push origin jobs-dev 2>&1 | ForEach-Object { Log "  git push: $_" }
    if ($LASTEXITCODE -eq 0) { $pushed = $true; break }
    git pull --rebase origin jobs-dev 2>&1 | ForEach-Object { Log "  git: $_" }
    if ($LASTEXITCODE -ne 0) { git rebase --abort 2>&1 | Out-Null; break }
  }
  if (-not $pushed) { Log 'ERROR: push failed; commit stays local'; exit 0 }

  gh workflow run update-jobs-dev.yml --ref master 2>&1 | ForEach-Object { Log "  gh: $_" }
  Log 'Pushed and triggered update-jobs-dev.yml'
} catch {
  Log "ERROR: $($_.Exception.Message)"
}
exit 0