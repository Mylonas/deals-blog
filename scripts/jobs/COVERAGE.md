# Public-sector job coverage & source-discovery methodology

This is how we decide *which* Cyprus public-sector employers to monitor, so that
coverage comes from a repeatable process rather than a hand-remembered list of
websites. It exists because the Digital Security Authority (ΑΨΑ / DSA) was missed
for exactly that reason — nobody had it on the list.

## The discovery pipeline

```
central directories → enumerate organisations → find each one's vacancy source
→ add to sources.json with the right adapter → scrape daily → diff for new posts
```

Run the gap-finder to compare the official directory against what we monitor:

```bash
node scripts/jobs/discover-orgs.mjs          # human-readable gaps
node scripts/jobs/discover-orgs.mjs --json    # machine-readable
```

It reads the [gov.cy organisations directory](https://www.gov.cy/en/websites/)
through the browser adapter (the directory 403s datacenter IPs), extracts every
`.gov.cy / .org.cy / .ac.cy / .com.cy` organisation, and lists the ones whose
host no current source covers. It does **not** auto-add them — a human still
confirms each one's real vacancy page and adapter — but the gap can no longer be
overlooked.

## Central sources (checked first, before per-organisation sites)

| Source | What it covers | In the monitor? |
| --- | --- | --- |
| **Επιτροπή Δημόσιας Υπηρεσίας (ΕΔΥ / PSC)** — psc.gov.cy | All core civil-service posts (ministries, deputy ministries, departments) recruited centrally | ✅ `psc` source |
| **gov.cy organisations directory** — gov.cy/en/websites/ | Master list of ~252 ministries/departments/agencies/authorities | ✅ used by `discover-orgs.mjs` |
| **gov.cy vacancy pages** — gov.cy/…/kenes-theseis-sti-dimosia-ypiresia | Republished ΕΔΥ competitions | ⤳ duplicates `psc`; not scraped separately |
| **Public Employment Service (ΔΥΑ)** — pescps.dl.mlsi.gov.cy | Mostly private-sector labour-market vacancies | ❌ out of scope (not public-sector employment) |
| **a13.psc.gov.cy** | The *application* portal, not a listing | n/a |

## Why the directory alone is not enough

Two findings from running the gap-finder against the live directory:

1. **The directory skews to central recruiters.** Most of its ministries and
   departments do **not** publish their own vacancies — they recruit through
   ΕΔΥ, which the `psc` source already covers. Wiring each department in
   separately would be wrong (empty pages, or duplicates of ΕΔΥ).
2. **The directory is incomplete.** It returned 164 organisations (of a stated
   252) and **did not include the DSA at all**. Independent authorities under a
   Commissioner (e.g. the DSA under the Commissioner of Communications) can be
   absent. So directory-driven discovery must be paired with:
   - the ΕΔΥ feed for everything recruited centrally, and
   - targeted web search for independent authorities / public bodies that
     recruit on their own and may not appear in the directory.

The population we actually monitor individually is the **separate recruiters**:
semi-government organisations, independent authorities, universities, research
centres, district organisations and municipalities. Those are what `sources.json`
enumerates (62 sources at time of writing).

## Access & adapters

- Plain fetch first (`site` / `wp`). If a site answers **403 / 429 / Cloudflare
  challenge**, the scraper now **automatically retries through the plain headless$
  browser** (`scrape-jobs.mjs` → `isBlocked` → `browser.scrape`). A source is
  only recorded as `blocked: true` in `public-jobs.json` if the browser fallback
  *also* fails — it is never silently dropped.
- The run report lists sources `recovered via browser fallback` and, separately,
  the ones that are genuinely `inaccessible`.

## What counts as an open job (since 2026-12-11)

Active-only rule, enforced in the scraper so it survives every refresh:

- **Main list** — a job with a *confirmed* closing date that has not passed in
  Asia/Nicosia time. A printed time (14:00) is respected to the minute, both in
  the scraper (`lib/time.mjs`) and in the browser (`JobsTable.tsx`). A date with
  no time runs to the end of that day. A notice that explicitly stays open
  until filled is the only exception (`openUntilFilled`).
- **Closing date not stated** — no readable date but published in the last 30
  days: shown in a small separate section, never counted as open. Older or
  unpublished undated rows are dropped.
- **Dates are never guessed.** A date is read only beside deadline wording
  (Greek and English cues in `lib/pdf.mjs`); a date without a year is not a
  date; a bare hour with no π.μ./μ.μ. marker is not turned into a time. PDFs and
  announcement pages are read (`lib/pdf.mjs`, `lib/page.mjs`, cached).
- **Reviews** — `src/data/public-jobs-review.json` holds the verdict, deadline
  and evidence link a reviewer recorded after opening each official notice.
  `lib/review.mjs` applies it after scraping: closed / not-a-job / duplicate are
  dropped, reviewed deadlines fill in unreadable ones, and a *later* deadline
  found on the official page wins (an extension). The review also doubles as the
  test corpus for deadline extraction (`lib/deadline.test.mjs`).

## Sources added 2026-12-11

| Source | Adapter | Notes |
| --- | --- | --- |
| ΔΕΦΑ — defa.com.cy/θέσεις-εργασίας.html | `site` | Vacancy page names the post; deadline read from the page. |
| ΑΨΑ — dsa.cy/careers | `dsa` | Dated list; extension lines give the deadline; results/past exams filtered by title. |
| ΚΥΠΕ — cna.org.cy/prokhrykseis | `cna` | Tenders (Διαγωνισμός) excluded. robots.txt asks for a 60 s crawl delay: one request per run. |
| Νομική Υπηρεσία — law.gov.cy «Vacant Positions» | `site` | Page is currently empty, which is a valid answer. |
| gov.cy ministry / Police / Fire Service / National Guard announcements | `govcy` | See below. |
| ΤΕΠΑΚ | `cut` | Reads the individual posts inside each index page (not the index pages). |

### gov.cy announcements (`govcy` adapter)

Temporary / seasonal / contract posts, Police, Fire Service and National Guard
(ΣΥΟΠ, contract NCOs) are announced on their gov.cy section pages rather than
through ΕΔΥ. The adapter reads the `news/` and `mi-katigoriopoiimeno/`
listings of mod, police, mjpo, mfa, mof, moi, moh and mlsi, keeps titles that
say προκήρυξη / πρόσληψη / κενή θέση / έκτακτο προσωπικό / εργοδότηση /
ωρομίσθιο / εποχιακό / συμβασιούχοι, and drops tenders, result tables, exams
and ceremonies.

gov.cy's robots.txt only disallows `/search/`, `?s=` and wp-admin. gov.cy answers
a first JavaScript page (Azure WAF) before the content, so a browser that runs
scripts is needed. The adapter uses an **ordinary, unmodified Chromium**
(`playwright-core`): no stealth plugin, no fingerprint changes, no proxy, no
challenge solving, and it is excluded from the stealth-browser fallback. If
gov.cy ever refuses it the source is reported as failed and left alone.

The Official Gazette landing page (mof.gov.cy) times out / resets from the
laptop (checked once, 2026-12-11) and is not used.

## Organisations-checked list on the page

`build-orgs.mjs` writes `src/data/public-jobs-orgs.json` after every full run
from `sources.json` (covered directly / currently unreachable) and
`coverage.json` (covered via another body / no fixed vacancies page). The jobs
pages render it as a collapsible list in EN/EL/RU.

## Known gaps (documented, not forgotten)

See the `_missing` array in `sources.json` for the running list and the concrete
reason each is unscrapeable (JS-only pages with no links, print-only school
boards, third-party aggregators, etc.). When one of those changes, remove it
from `_missing` and add a real source.
