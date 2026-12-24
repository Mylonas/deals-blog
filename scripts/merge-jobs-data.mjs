// Used by scripts/ci/local-daily.sh after a rebase: CI and the Mac both rewrite the
// public-jobs files daily, and a line-level merge of them would mix two scans.
// Usage: node scripts/merge-jobs-data.mjs <local-ref> <remote-ref>
// The scan with the newer fetchedAt is taken whole; the seen list and the PDF cache
// are unions, and a job keeps its earliest firstSeen.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [local, remote] = process.argv.slice(2);
const path = (name) => `src/data/public-jobs${name}.json`;
const raw = (ref, name) =>
  execFileSync('git', ['show', `${ref}:${path(name)}`], { encoding: 'utf8', maxBuffer: 1e8 });
const json = (ref, name) => JSON.parse(raw(ref, name));

const [newer, older] =
  json(local, '').fetchedAt >= json(remote, '').fetchedAt ? [local, remote] : [remote, local];

for (const name of ['', '-orgs']) writeFileSync(path(name), raw(newer, name));

const seen = json(older, '-seen');
for (const [id, entry] of Object.entries(json(newer, '-seen'))) {
  const firstSeen = [seen[id]?.firstSeen, entry.firstSeen].filter(Boolean).sort()[0];
  seen[id] = { ...entry, firstSeen };
}
writeFileSync(path('-seen'), JSON.stringify(seen, null, 2) + '\n');

const cache = { ...json(older, '-pdf-cache'), ...json(newer, '-pdf-cache') };
writeFileSync(path('-pdf-cache'), JSON.stringify(cache, null, 2) + '\n');
