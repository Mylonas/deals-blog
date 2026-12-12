// Runs every configured source, merges the results into one dataset and
// reports what is new since the last run.
//
//   npm run jobs                # all sources, human-readable report
//   npm run jobs -- --json    # same run, JSON diff on stdout
//   npm run jobs -- --only psc,dimos-lemesou

import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { matches, fold, DOCUMENT_RE, NOT_A_JOB_RE } from './lib/util.mjs';
import { resolveLocations } from './lib/location.mjs';
import { deadlineFromPdf, saveCache } from './lib/pdf.mjs';
import { deadlineFromPage } from './lib/page.mjs';
import { isPastDeadline, nicosiaNow } from './lib/time.mjs';
import { applyReviews } from './lib/review.mjs';
import { pickCarried } from './lib/carry.mjs';
import { buildOrgs } from './build-orgs.mjs';
import { addScaleData } from './lib/scale.mjs';
import * as psc from './adapters/psc.mjs';
import * as wp from './adapters/wp.mjs';
import * as site from './adapters/site.mjs';
import * as browser from './adapters/browser.mjs';
import * as exelsys from './adapters/exelsys.mjs';
import * as cut from './adapters/cut.mjs';
import * as cna from './adapters/cna.mjs';
import * as dsa from './adapters/dsa.mjs';
import * as govcy from './adapters/govcy.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA_DIR = join(ROOT, 'src', 'data');
const JOBS_FILE = join(DATA_DIR, 'public-jobs.json');
const SEEN_FILE = join(DATA_DIR, 'public-jobs-seen.json');
const REVIEW_FILE = join(DATA_DIR, 'public-jobs-review.json');

const ADAPTERS = { psc: psc.scrape, wp: wp.scrape, site: site.scrape, browser: browser.scrape, exelsys: exelsys.scrape,
  cut: cut.scrape, cna: cna.scrape, dsa: dsa.scrape, govcy: govcy.scrape };
const CONCURRENCY = 6;

// A plain-fetch adapter can be turned away two ways from a datacenter IP:
//  - anti-bot protection — a 403/401, a 429, or a Cloudflare interstitial;
//  - a network-layer refusal — the connection reset / DNS / TLS drop that
//    `fetch` surfaces as the opaque "fetch failed".
// In both cases a real (stealth) browser with a genuine fingerprint is often
// let straight through, so both are worth a browser retry rather than dropping
// the employer as if it had no vacancies.
const BLOCKED_RE = /HTTP\s*(401|403|429)\b|forbidden|just a moment|attention required|checking your browser|cloudflare/i;
const NETWORK_RE = /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket|terminated|network|UND_ERR|and_err/i;
const shouldBrowserRetry = (err) => {
  const m = err?.message ?? '';
  return BLOCKED_RE.test(m) || NETWORK_RE.test(m);
};

// A job with no readable closing date is shown, in a separate section, only
// while it is this fresh. Anything older that states no deadline is dropped.
const NOT_STATED_MAX_AGE_DAYS = 30;

// Posts on a few sites carry their posting date in the title: «… Αναρτήθηκε 11/12/26 …».
// The site's own metadata for the same post can be years off (ΟΚΥπΥ: 2020-10-24).
function fixPublished(job) {
  const m = /Αναρτ[ηή]θηκε\s+(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})/i.exec(job.title);
  if (!m) return job;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return { ...job, published: `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` };
}

/**
 * One posting often surfaces twice for the same employer — once as a WordPress
 * post and again as the PDF attached to it, or re-published under a new
 * permalink. Keep the best-dated copy of each title per employer.
 */
function dedupe(jobs) {
  const best = new Map();
  for (const job of jobs) {
    const key = `${job.sourceId}|${fold(job.title)}`;
    const rival = best.get(key);
    if (!rival || (job.deadline ?? job.published ?? '') > (rival.deadline ?? rival.published ?? '')) {
      best.set(key, job);
    }
  }
  return [...best.values()];
}

/**
 * Fills in closing dates the listing did not state, from the notice itself:
 * the PDF or Word file when the link is one, otherwise the announcement page.
 * Both are cached, so each notice is read once. Dates are only ever taken from
 * deadline wording on the notice — never guessed.
 */
async function addNoticeDeadlines(jobs, { skip }) {
  const pending = jobs.filter((job) => !job.deadline && !matches(NOT_A_JOB_RE, job.title));
  if (skip || pending.length === 0) return { checked: 0, found: 0 };

  let found = 0;
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, pending.length) }, async () => {
      while (next < pending.length) {
        const job = pending[next++];
        for (const url of [job.url, ...(job.altUrls ?? [])]) {
          const isDoc = /\.pdf(\?|$)/i.test(url);
          // Old, undated posts from busy news feeds are not worth a request each.
          if (!isDoc && job.published && Date.now() - Date.parse(job.published) > 120 * 86400000) continue;
          if (/\.(docx?|xlsx?)(\?|$)/i.test(url)) continue;
          const got = isDoc ? await deadlineFromPdf(url) : await deadlineFromPage(url, { published: job.published });
          if (got.deadline) {
            job.deadline = got.deadline;
            if (got.deadlineTime) job.deadlineTime = got.deadlineTime;
            job.deadlineFrom = isDoc ? 'pdf' : 'page';
            found++;
            break;
          }
        }
      }
    }),
  );
  await saveCache();
  return { checked: pending.length, found };
}

/**
 * main      — a confirmed closing date that has not passed (Cyprus time), or a
 *             notice that explicitly stays open until filled;
 * notStated — no readable closing date, but published recently enough that it
 *             is probably still current: shown apart, never counted as active;
 * drop      — everything else.
 */
function classify(job, now = new Date()) {
  if (matches(NOT_A_JOB_RE, job.title)) return 'drop';
  if (job.deadline) return isPastDeadline(job, now) ? 'drop' : 'main';
  if (job.openUntilFilled) return 'main';
  if (!job.published) return 'drop';
  const age = (now - Date.parse(job.published)) / 86400000;
  return age >= 0 && age <= NOT_STATED_MAX_AGE_DAYS + 1 ? 'notStated' : 'drop';
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : process.argv[i + 1];
}

const jobId = (sourceId, url) => createHash('sha1').update(`${sourceId}|${url}`).digest('hex').slice(0, 12);

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

async function runPool(items, worker) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) results.push(await worker(items[next++]));
    }),
  );
  return results;
}

async function scrapeSource(source) {
  const scrape = ADAPTERS[source.adapter];
  if (!scrape) return { source, error: `unknown adapter "${source.adapter}"`, jobs: [], via: source.adapter };

  let raw;
  let via = source.adapter;
  try {
    raw = await scrape(source);
  } catch (err) {
    // Blocked plain-fetch source: retry once through the browser adapter. Only
    // if that ALSO fails do we record it as genuinely inaccessible (blocked:
    // true), rather than silently excluding it.
    // gov.cy is read with an ordinary browser only: a refusal is reported, not worked around.
    if (source.adapter !== 'browser' && source.adapter !== 'govcy' && shouldBrowserRetry(err)) {
      try {
        raw = await browser.scrape(source);
        via = `${source.adapter}→browser`;
      } catch (err2) {
        return { source, error: `${err.message}; browser fallback: ${err2.message}`, jobs: [], via, blocked: true };
      }
    } else {
      return { source, error: err.message, jobs: [], via };
    }
  }

  // Locations are resolved here, where `source` is still in scope: the fallback
  // pin is its district seat, and only sources.json knows that. Resolution reads
  // the title and employer, so it has to run on the merged row.
  const jobs = raw.map((job) => {
    const row = {
      id: jobId(source.id, job.url),
      sourceId: source.id,
      employer: source.name,
      sector: source.sector,
      district: source.district,
      ...job,
    };
    return { ...row, ...resolveLocations(row, source) };
  });
  return { source, error: null, jobs, via };
}

async function main() {
  const asJson = process.argv.includes('--json');
  const only = arg('only')?.split(',').map((s) => s.trim());

  const config = JSON.parse(await readFile(join(ROOT, 'scripts', 'jobs', 'sources.json'), 'utf8'));
  const sources = config.sources.filter((s) => !only || only.includes(s.id));
  const reviews = await readJson(REVIEW_FILE, []);

  // A failed browser launch must not reject here — that would abort the whole
  // run before it writes, dropping every plain-fetch source too. Swallow it; the
  // browser sources already recorded their own errors.
  const results = await runPool(sources, scrapeSource).finally(() => browser.close().catch(() => {}));
  const merged = dedupe(results.flatMap((r) => r.jobs)).map(fixPublished);
  const noticeStats = await addNoticeDeadlines(merged, { skip: process.argv.includes('--no-pdf') });
  const scaleStats = await addScaleData(merged);

  const failures = results.filter((r) => r.error);

  // Reviewed verdicts (closed / not a job / duplicate drop a row, reviewed
  // deadlines fill in unreadable ones) apply after scraping; a later deadline
  // found on the official page still wins over the reviewed one.
  const { jobs: reviewed, stats: reviewStats } = applyReviews(merged, reviews);
  const now = new Date();
  const fresh = reviewed.filter((job) => classify(job, now) !== 'drop');

  // Carry forward the last-known-good openings of any source that failed this
  // run (after the browser fallback) — a temporary block or a hard IP ban (ΑΗΚ
  // firewalls the runner ranges at the TCP level, so nothing renders) must not
  // make an employer's vacancies vanish. Bounded by the same rules, so a post
  // that has genuinely closed still ages out; the entries refresh the next time
  // that source is reachable — e.g. the local daily run, which scrapes from a
  // residential IP the government firewalls do not block.
  const freshIds = new Set(fresh.map((job) => job.id));
  const previous = await readJson(JOBS_FILE, { jobs: [] });
  const carried = pickCarried({ previous, results, freshIds, isLive: (job) => classify(job, now) !== 'drop' });

  const sorter = (a, b) => a.employer.localeCompare(b.employer, 'el') || a.title.localeCompare(b.title, 'el');
  const everything = [...fresh, ...carried];
  let jobs = everything.filter((job) => classify(job, now) === 'main').sort(sorter);
  let notStated = everything.filter((job) => classify(job, now) === 'notStated').sort(sorter);
  const kept = new Map(results.map((r) => [r.source.id, jobs.filter((job) => job.sourceId === r.source.id).length]));
  const keptNotStated = new Map(
    results.map((r) => [r.source.id, notStated.filter((job) => job.sourceId === r.source.id).length]),
  );

  const seen = await readJson(SEEN_FILE, {});
  const fetchedAt = new Date().toISOString();
  const added = [...jobs, ...notStated].filter((job) => !seen[job.id]);

  for (const job of added) {
    seen[job.id] = { firstSeen: fetchedAt, sourceId: job.sourceId, employer: job.employer, title: job.title, url: job.url };
  }
  // Only expire entries whose source answered this run — a site that was down
  // must not look like it closed all of its vacancies.
  const liveSources = new Set(results.filter((r) => !r.error).map((r) => r.source.id));
  const live = new Set([...jobs, ...notStated].map((job) => job.id));
  const closed = Object.entries(seen).filter(
    ([id, entry]) => !entry.closed && !live.has(id) && liveSources.has(entry.sourceId),
  );
  for (const [id] of closed) seen[id].closed = fetchedAt;

  // --only run: keep every other source's rows from the previous file instead of dropping them.
  const prevSources = only ? (previous.sources ?? []).filter((s) => !only.includes(s.id)) : [];
  if (only) {
    const others = (list) => (list ?? []).filter((job) => !only.includes(job.sourceId));
    jobs = [...others(previous.jobs), ...jobs].sort(sorter);
    notStated = [...others(previous.notStated), ...notStated].sort(sorter);
  }
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(
    JOBS_FILE,
    JSON.stringify(
      {
        fetchedAt,
        count: jobs.length,
        notStatedCount: notStated.length,
        sources: [...prevSources, ...results.map((r) => ({
          id: r.source.id,
          name: r.source.name,
          // Rows the source itself returned this run, before the open/closed filters.
          found: r.jobs.length,
          count: kept.get(r.source.id) ?? 0,
          ...(keptNotStated.get(r.source.id) ? { notStated: keptNotStated.get(r.source.id) } : {}),
          error: r.error,
          // Recorded so the coverage report can show which employers needed a
          // browser to get in, and which are genuinely inaccessible.
          ...(r.via && r.via !== r.source.adapter ? { via: r.via } : {}),
          ...(r.blocked ? { blocked: true } : {}),
          // Errored this run, but its prior openings were kept rather than dropped.
          ...((r.error || r.jobs.length === 0) && (kept.get(r.source.id) ?? 0) + (keptNotStated.get(r.source.id) ?? 0) > 0 ? { carriedForward: true } : {}),
        }))],
        jobs,
        notStated,
      },
      null,
      2,
    ) + '\n',
  );
  await writeFile(SEEN_FILE, JSON.stringify(seen, null, 2) + '\n');
  if (!only) await buildOrgs(sources, results);

  if (asJson) {
    console.log(JSON.stringify({ fetchedAt, count: jobs.length, notStated: notStated.length, added, failures: failures.map((f) => ({ id: f.source.id, error: f.error })) }, null, 2));
    return;
  }

  console.log(`Cyprus public-sector openings: ${jobs.length} active + ${notStated.length} with no stated closing date, across ${sources.length - failures.length}/${sources.length} sources`);
  console.log(`(reviews: ${reviewStats.excluded} excluded, ${reviewStats.filled} deadlines filled, ${reviewStats.extended} extended on the official page)`);
  if (noticeStats.checked > 0) {
    console.log(`(read ${noticeStats.found} closing dates out of ${noticeStats.checked} undated notices)`);
  }
  if (scaleStats.found > 0) {
    console.log(`(extracted ${scaleStats.found} salary scales from ${scaleStats.checked} job pages)`);
  }
  for (const { source } of results
    .filter((r) => kept.get(r.source.id) > 0)
    .sort((a, b) => kept.get(b.source.id) - kept.get(a.source.id))) {
    console.log(`  ${String(kept.get(source.id)).padStart(3)}  ${source.name}`);
  }
  for (const { source } of results.filter((r) => keptNotStated.get(r.source.id) > 0)) {
    console.log(`  (+${keptNotStated.get(source.id)} not stated)  ${source.name}`);
  }
  if (added.length > 0) {
    console.log(`\n${added.length} new since last run:`);
    for (const job of added) console.log(`  • [${job.employer}] ${job.title}${job.deadline ? ` — έως ${job.deadline}` : ''}\n    ${job.url}`);
  } else {
    console.log('\nNothing new since the last run.');
  }
  const recovered = results.filter((r) => !r.error && r.via && r.via !== r.source.adapter);
  if (recovered.length > 0) {
    console.log(`\n${recovered.length} source(s) recovered via browser fallback:`);
    for (const r of recovered) console.log(`  ↻ ${r.source.name} (${r.via})`);
  }
  if (failures.length > 0) {
    console.log(`\n${failures.length} source(s) failed:`);
    for (const f of failures) {
      const n = (kept.get(f.source.id) ?? 0) + (keptNotStated.get(f.source.id) ?? 0);
      const tag = n > 0 ? `carried ${n} prior` : f.blocked ? 'inaccessible' : 'no prior data';
      console.log(`  ${f.blocked ? '⛔' : '✗'} ${f.source.name} [${tag}]: ${f.error.split('\n')[0]}`);
    }
  }
}

main().catch((err) => {
  console.error(`scrape-all failed: ${err.message}`);
  process.exitCode = 1;
});
