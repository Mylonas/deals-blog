// Some listing pages (CING) hold every vacancy in one accordion and each job is
// told apart only by its URL fragment. Reading the whole page for such a job
// picks up a neighbour's closing date and salary scale, and the fragment is
// positional (#collapse1 is whatever is first today), so it cannot identify a
// posting on its own.

import { createHash } from 'node:crypto';
import { fold } from './util.mjs';

/** The element the URL's #fragment names, or the whole page when there is none. */
export function sectionFor(html, url) {
  const id = String(url).split('#')[1];
  if (!id) return html;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const open = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*?\\sid=["']${escaped}["'][^>]*>`, 'i').exec(html);
  if (!open) return html;
  const tags = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, 'gi');
  tags.lastIndex = open.index;
  let depth = 0;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(open.index, tags.lastIndex);
  }
  return html.slice(open.index);
}

export function jobId(sourceId, url, title) {
  const key = url.includes('#') ? `${sourceId}|${url}|${fold(title)}` : `${sourceId}|${url}`;
  return createHash('sha1').update(key).digest('hex').slice(0, 12);
}
