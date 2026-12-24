// ΚΥΠΕ (Cyprus News Agency): «Ανακοινώσεις / Προκηρύξεις» is one page of dated
// entries, «12/06/2026 - Προκήρυξη δύο (2) θέσεων …», each with a short
// description that states the closing date and a «Προκήρυξη» PDF. Tenders
// («Διαγωνισμός …») share the page and are excluded.
//
// robots.txt asks for a 60 second crawl delay; this adapter makes exactly one
// request per run.

import { get, decode, findDate } from '../lib/util.mjs';
import { deadlineFromText } from '../lib/pdf.mjs';

const ENTRY_RE = /(\d{2}\/\d{2}\/\d{4})\s*-\s*/;

export function parse(html, pageUrl) {
  const marked = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '')
    .replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => `⟦${href}|${label.replace(/<[^>]*>/g, '')}⟧`)
    .replace(/<\/(p|li|div|h\d|tr)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  const text = decode(marked).replace(/[ \t\u00a0]+/g, ' ');

  const parts = text.split(new RegExp(`\\n\\s*(?=${ENTRY_RE.source})`));
  const jobs = [];
  for (const part of parts) {
    const head = ENTRY_RE.exec(part.trimStart());
    if (!head || part.trimStart().indexOf(head[0]) !== 0) continue;
    const lines = part.trim().split('\n').map((l) => l.trim()).filter(Boolean);
    const title = lines[0].replace(ENTRY_RE, '').replace(/⟦[^⟧]*⟧/g, '').trim();
    if (!/προκηρυξ|θεσ/i.test(title.normalize('NFD').replace(/[̀-ͯ]/g, '')) || /διαγωνισμ/i.test(title.normalize('NFD').replace(/[̀-ͯ]/g, ''))) continue;
    const body = lines.slice(1).join(' ');
    const stated = deadlineFromText(body.replace(/⟦[^⟧]*⟧/g, ' '));
    const pdf = /⟦([^|⟧]+\.pdf[^|⟧]*)\|\s*Προκήρυξη/i.exec(part) ?? /⟦([^|⟧]+\.pdf[^|⟧]*)\|/i.exec(part);
    jobs.push({
      title,
      url: pdf ? new URL(pdf[1], pageUrl).href : pageUrl,
      published: findDate(head[1]),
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
