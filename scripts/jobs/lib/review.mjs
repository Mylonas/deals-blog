// Applies the reviewed verdicts in src/data/public-jobs-review.json.
//
// A reviewer opened the official notice of each job and recorded what it says.
// The scraper cannot always read that itself (a deadline printed inside an
// image, a page that bot-blocks), so the verdicts are applied after scraping:
//
//   closed | not-a-job | duplicate  -> the row is dropped
//   open                            -> the reviewed deadline fills the row in
//   open-until-filled               -> kept with no deadline, flagged
//   unknown                         -> no effect
//
// A deadline read from the official page that is LATER than the reviewed one
// wins: that is an extension, and the review is the older evidence. Likewise a
// "closed" row survives if the page now shows a later deadline.

import { fold } from './util.mjs';

const keyOf = (sourceId, title) => `${sourceId}|${fold(title).replace(/\s+/g, ' ').trim()}`;

export function applyReviews(jobs, reviews) {
  const byId = new Map(reviews.map((r) => [r.id, r]));
  const byTitle = new Map(reviews.filter((r) => r.sourceId && r.title).map((r) => [keyOf(r.sourceId, r.title), r]));
  const stats = { excluded: 0, filled: 0, extended: 0 };
  const out = [];

  for (const job of jobs) {
    const review = byId.get(job.id) ?? byTitle.get(keyOf(job.sourceId, job.title));
    if (!review || review.verdict === 'unknown') {
      out.push(job);
      continue;
    }

    const scrapedLater = job.deadline && review.deadline && job.deadline > review.deadline;

    if (['closed', 'not-a-job', 'duplicate'].includes(review.verdict)) {
      if (review.verdict === 'closed' && scrapedLater) {
        stats.extended++;
        out.push({ ...job, reviewed: 'extended' });
      } else {
        stats.excluded++;
      }
      continue;
    }

    if (review.verdict === 'open-until-filled') {
      out.push({ ...job, openUntilFilled: true, reviewed: review.verdict, evidenceUrl: review.evidenceUrl });
      continue;
    }

    // open
    if (scrapedLater) {
      stats.extended++;
      out.push({ ...job, reviewed: 'extended' });
      continue;
    }
    const keepScraped = job.deadline && job.deadline === review.deadline && job.deadlineTime;
    if (!job.deadline || job.deadline !== review.deadline || !keepScraped) stats.filled++;
    out.push({
      ...job,
      deadline: review.deadline ?? job.deadline,
      ...(keepScraped ? {} : review.deadlineTime ? { deadlineTime: review.deadlineTime } : { deadlineTime: undefined }),
      deadlineFrom: job.deadline === review.deadline ? (job.deadlineFrom ?? 'listing') : 'review',
      reviewed: 'open',
      evidenceUrl: review.evidenceUrl,
    });
  }
  return { jobs: out, stats };
}
