// ΑΨΑ (Digital Security Authority): dsa.cy/careers is a dated news-style list,
// newest first. Each entry has the posting date, a title linking its own page,
// an optional «ΠΑΡΑΤΑΣΗ … ΕΩΣ ΤΙΣ 14 ΣΕΠΤΕΜΒΡΙΟΥ 2026 3:00μ.μ.» line, and the
// προκήρυξη PDF. Results of past exams and concluded competitions share the
// list; those are filtered by title (αποτελέσματα) like everywhere else.

import { get, text, decode, findDate } from '../lib/util.mjs';
import { deadlineFromText } from '../lib/pdf.mjs';

export function parse(html, pageUrl) {
  const jobs = [];
  for (const raw of html.split(/<div class="blog-row-articles">/).slice(1)) {
    // The last entry runs on into the pager and footer, which carry their own dates.
    const block = raw.split(/<!-- end span|Σελίδα\s+\d+\s+από|class="pagination/)[0];
    const date = /<h6 class="date">([\s\S]*?)<\/h6>/.exec(block);
    const head = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(block);
    if (!head) continue;
    const link = /<a[^>]+href="([^"]+)"/.exec(head[1]);
    const title = text(head[1]);
    const pdf = /href="([^"]+\.pdf)"/i.exec(block);
    if (!title) continue;
    const url = link ? new URL(decode(link[1]), pageUrl).href : pdf ? new URL(decode(pdf[1]), pageUrl).href : null;
    if (!url) continue;
    // The extension line is the only place a date can appear in the list entry.
    const stated = deadlineFromText(text(block.replace(/<h6[\s\S]*?<\/h6>/, '').replace(/<h3[\s\S]*?<\/h3>/, '')));
    jobs.push({
      title,
      url,
      altUrls: pdf ? [new URL(decode(pdf[1]), pageUrl).href] : [],
      published: date ? findDate(text(date[1])) : null,
      deadline: stated.deadline ?? null,
      ...(stated.deadlineTime ? { deadlineTime: stated.deadlineTime } : {}),
      reference: null,
    });
  }
  return jobs;
}

export async function scrape(source) {
  return parse(await get(source.vacanciesUrl, { timeout: source.timeout }), source.vacanciesUrl);
}
