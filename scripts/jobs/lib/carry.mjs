// Picks the previous run's openings to keep when a source could not be read
// properly this run. A source counts as unreadable when it errored OR when it
// answered with zero rows although it had open postings last run (CI runners
// are sometimes served an empty/blocked page with no error). Entries keep the
// deadline they already had (never invented) and still age out via classify().
export function pickCarried({ previous, results, freshIds, isLive }) {
  const unreadable = new Set(
    results
      .filter((r) => r.error || r.jobs.length === 0)
      .map((r) => r.source.id),
  );
  return [...(previous.jobs ?? []), ...(previous.notStated ?? [])]
    .filter((job) => unreadable.has(job.sourceId) && !freshIds.has(job.id) && isLive(job))
    .map((job) => ({ ...job, carriedForward: true }));
}
