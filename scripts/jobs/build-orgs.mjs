// Builds src/data/public-jobs-orgs.json: the «Organisations checked» list shown
// on the jobs page. Directly watched organisations and unreachable ones come
// from this run's sources; everything else comes from coverage.json (the
// reviewed list of Cyprus public bodies and how each is covered).

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'src', 'data', 'public-jobs-orgs.json');

export async function buildOrgs(sources, results) {
  const coverage = JSON.parse(await readFile(join(ROOT, 'scripts', 'jobs', 'coverage.json'), 'utf8'));
  const failed = new Map(results.filter((r) => r.error).map((r) => [r.source.id, r]));
  const nameOf = new Map(sources.map((s) => [s.id, s.name]));
  const urlOf = (s) => s.vacanciesUrl ?? s.homepage ?? s.url;

  const direct = sources.filter((s) => !failed.has(s.id)).map((s) => ({ name: s.name, url: urlOf(s) }));
  const unreachable = sources.filter((s) => failed.has(s.id)).map((s) => ({ name: s.name, url: urlOf(s) }));

  const via = coverage
    .filter((c) => c.status === 'covered-by-parent')
    .map((c) => ({ org: c.org, orgEn: c.orgEn, via: nameOf.get(c.via) ?? c.via }));
  const noPage = coverage
    .filter((c) => c.status === 'no-vacancies-page')
    .map((c) => ({ org: c.org, orgEn: c.orgEn, ...(c.url ? { url: c.url } : {}) }));

  const byName = (a, b) => (a.name ?? a.org).localeCompare(b.name ?? b.org, 'el');
  const out = { direct: direct.sort(byName), via: via.sort(byName), noPage: noPage.sort(byName), unreachable: unreachable.sort(byName) };
  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n');
  return out;
}

// Run on its own to rebuild from the last scrape's source statuses.
if (process.argv[1] && process.argv[1].endsWith('build-orgs.mjs')) {
  const config = JSON.parse(await readFile(join(ROOT, 'scripts', 'jobs', 'sources.json'), 'utf8'));
  const last = JSON.parse(await readFile(join(ROOT, 'src', 'data', 'public-jobs.json'), 'utf8'));
  const results = last.sources.filter((s) => s.error).map((s) => ({ source: { id: s.id }, error: s.error }));
  const o = await buildOrgs(config.sources, results);
  console.log(`orgs: ${o.direct.length} direct, ${o.via.length} via, ${o.noPage.length} no page, ${o.unreachable.length} unreachable`);
}
