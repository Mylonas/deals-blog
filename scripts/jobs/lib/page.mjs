// Closing date for a notice that is an ordinary web page: the listing gave only
// a title, and the date is printed on the page itself. Reads the main content
// of the page (not menus, sidebars or footers, which carry unrelated dates) and
// accepts only a date written next to deadline wording. Never guesses.
//
// Cached in the same file as the PDF results: a published notice does not
// change, and an unreadable one is retried only occasionally.

import { get, decode } from './util.mjs';
import { deadlineFromText, loadCache } from './pdf.mjs';
import { sectionFor } from './section.mjs';

const PAGE_VERSION = 3;
const RETRY_AFTER_DAYS = 3;

function mainText(html) {
  let h = html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ');
  const main = /<(main|article)\b[\s\S]*?<\/\1>/i.exec(h);
  if (main) h = main[0];
  else h = h.replace(/<(nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, ' ');
  return decode(h.replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]*>/g, ' ')).replace(/[ \t]+/g, ' ');
}

/** { deadline, deadlineTime } from the page at `url`, or nulls. */
export async function deadlineFromPage(url, { published = null, timeout = 30000 } = {}) {
  const store = await loadCache();
  const key = `page|${url}`;
  // A #fragment names a position on the page, not a notice: never trust a cached read.
  const hit = url.includes('#') ? null : store[key];
  if (hit?.version === PAGE_VERSION) {
    if (hit.deadline) return { deadline: hit.deadline, deadlineTime: hit.deadlineTime ?? null };
    const age = (Date.now() - Date.parse(hit.checkedAt ?? 0)) / 86400000;
    if (age < RETRY_AFTER_DAYS) return { deadline: null, deadlineTime: null };
  }

  const entry = { version: PAGE_VERSION, checkedAt: new Date().toISOString().slice(0, 10) };
  try {
    const html = await get(url, { timeout, attempts: 2 });
    const found = deadlineFromText(mainText(sectionFor(html, url)));
    // A closing date earlier than the posting date is a different date (an old
    // notice quoted, a start date), not this post's deadline.
    if (found.deadline && !(published && found.deadline < published)) {
      entry.deadline = found.deadline;
      if (found.deadlineTime) entry.deadlineTime = found.deadlineTime;
    } else if (found.reason) entry.reason = found.reason;
  } catch (err) {
    entry.error = err.message;
  }
  store[key] = entry;
  return { deadline: entry.deadline ?? null, deadlineTime: entry.deadlineTime ?? null };
}
