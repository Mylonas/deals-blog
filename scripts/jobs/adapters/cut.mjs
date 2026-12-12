// ΤΕΠΑΚ publishes every post inside a few index pages (administrative staff,
// department academic posts, Eut+, special scientists per semester). The post
// rows carry title, publication stamp and «Υποβολή αιτήσεων μέχρι: 18-12-2026 13:00»,
// and each links its own article page. We scrape those rows, not the index pages.

import { get, links, text, decode, findDeadline } from '../lib/util.mjs';

const INDEXES = [
  'job-vacancies-administrative-staff/',
  'job-vacancies-departments/',
  'vacancies_eut/',
];

const MONTHS = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

/** «Fri Nov 27 11:25:00 EET 2026» -> 2026-11-27 */
function stampDate(raw) {
  const m = /([A-Z][a-z]{2})\s+(\d{1,2})\s+[\d:]+\s+\w+\s+(\d{4})/.exec(raw);
  return m && MONTHS[m[1]] ? `${m[3]}-${MONTHS[m[1]]}-${m[2].padStart(2, '0')}` : null;
}

export function parse(html, pageUrl) {
  const jobs = [];
  const rows = html.split(/<p class="post-content">/).slice(1);
  for (const row of rows) {
    const title = text(row.split('</p>')[0]);
    const meta = /<p class="post-date">([\s\S]*?)<\/p>/.exec(row);
    if (!title || !meta) continue;
    const metaText = text(meta[1]);
    const until = /μέχρι:?\s*([\s\S]*)$/i.exec(metaText);
    const stated = until ? findDeadline(until[1]) : null;
    const article = /href="([^"]*article\?contentId=\d+)"/.exec(row);
    const pdf = /href="([^"]+\.pdf)"/i.exec(row);
    const url = article ? new URL(decode(article[1]), pageUrl).href : pdf ? new URL(decode(pdf[1]), pageUrl).href : null;
    if (!url) continue;
    jobs.push({
      title,
      url,
      published: stampDate(metaText),
      deadline: stated?.date ?? null,
      ...(stated?.time ? { deadlineTime: stated.time } : {}),
      reference: null,
    });
  }
  return jobs;
}

export async function scrape(source) {
  const base = source.vacanciesUrl;
  const timeout = source.timeout;
  const pages = INDEXES.map((p) => new URL(p, base).href);

  // Special-scientist posts live one level down, per semester. Only the
  // semesters that have not already ended are worth a request.
  const year = new Date().getFullYear();
  try {
    const special = new URL('job-vacancies-special_scientists/', base).href;
    for (const { href, label } of links(await get(special, { timeout }), special)) {
      const m = /εξαμηνο\s+(\d{4})\/(\d{4})/i.exec(label.normalize('NFD').replace(/[̀-ͯ]/g, ''));
      if (m && Number(m[2]) >= year) pages.push(href);
    }
  } catch {
    // The parent index being unreachable must not lose the other pages.
  }

  const found = new Map();
  for (const page of [...new Set(pages)]) {
    try {
      for (const job of parse(await get(page, { timeout }), page)) found.set(job.url, job);
    } catch (err) {
      if (page === pages[0]) throw err;
    }
  }
  return [...found.values()];
}
