// Ministries' temporary / seasonal / contract posts, the Police, the Fire
// Service and the National Guard (ΣΥΟΠ, contract NCOs) publish their calls as
// ordinary announcements on their gov.cy sections, not on ΕΔΥ.
//
// gov.cy sits behind an Azure WAF that serves a plain JavaScript page first, so
// it needs a browser that runs scripts. This uses an ordinary, unmodified
// Chromium (playwright-core): no stealth plugin, no fingerprint changes, no
// proxy, no challenge solving. If gov.cy refuses it, the source simply fails
// and is reported — it is not worked around.
//
// robots.txt (checked) only disallows /search/, ?s= and wp-admin. Requests are
// spaced out and kept to the first listing pages of each section.

import { findDate, fold, NOT_A_JOB_RE } from '../lib/util.mjs';
import { deadlineFromText } from '../lib/pdf.mjs';

// Section slug -> employer shown on the page.
const SECTIONS = {
  mod: 'Υπουργείο Άμυνας / Εθνική Φρουρά',
  police: 'Αστυνομία Κύπρου',
  mjpo: 'Υπουργείο Δικαιοσύνης και Δημόσιας Τάξης (Πυροσβεστική)',
  mfa: 'Υπουργείο Εξωτερικών',
  mof: 'Υπουργείο Οικονομικών',
  moi: 'Υπουργείο Εσωτερικών',
  moh: 'Υπουργείο Υγείας',
  mlsi: 'Υπουργείο Εργασίας και Κοινωνικών Ασφαλίσεων',
};
const LISTINGS = ['news/', 'mi-katigoriopoiimeno/', 'mi-katigoriopoiimeno/page/2/'];

// Anchored to a word start: folded Greek has no \b, and «υποθέσεις» contains «θέσεις».
const WANTED_RE =
  /(?<![α-ω])(προκηρυξ|προσληψ|κεν[ηε]σ?\s*θεσ|θεσ(?:η|εισ|εων)\s|εκτακτ\w*\s+προσωπικ|εργοδοτηση|ωρομισθ|εποχιακ|συμβασιουχ|συμβαση\s+ορισμενου)/;
// Tenders and schemes use the same «προκήρυξη» wording; results tables, exams
// and ceremonies are the machinery around a competition, not an opening.
const UNWANTED_RE =
  /(διαγωνισμ|πλειοδοτ|πινακα|πινακεσ|αποτελεσμ|φοιτητικ|μεριμν|ψυχομετρικ|εξετασ|δοκιμασ|τελετη|χαιρετισμ|ομιλια|παραταση|σχεδιο|επιχορηγ|υποτροφ|ενοικιασ|δημοπρασ)/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** True when an announcement title looks like a call for staff. */
export function isJobTitle(title) {
  const t = fold(title);
  return WANTED_RE.test(t) && !UNWANTED_RE.test(t) && !NOT_A_JOB_RE.test(t);
}

export async function scrape(source) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await (await browser.newContext({ locale: 'el-GR' })).newPage();
    const hits = new Map();

    for (const [slug, employer] of Object.entries(SECTIONS)) {
      for (const listing of LISTINGS) {
        const url = `https://www.gov.cy/${slug}/${listing}`;
        try {
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: source.timeout ?? 45000 });
          await page.waitForSelector('#mainContainer a, main a', { timeout: 15000 }).catch(() => {});
          const items = await page.evaluate((slug) => {
            const seen = new Set();
            const out = [];
            for (const a of document.querySelectorAll('#mainContainer a, main a')) {
              const text = a.innerText.trim().replace(/\s+/g, ' ');
              if (text.length < 20 || seen.has(a.href)) continue;
              if (!a.href.includes(`/${slug}/`) || /\/page\/|\/news\/?$/.test(a.href)) continue;
              seen.add(a.href);
              out.push({ text, href: a.href, context: (a.closest('li, article, div')?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 400) });
            }
            return out;
          }, slug);
          for (const item of items) {
            // The link text sometimes carries a date/type prefix: «4 Δεκεμβρίου 2026 Ανακοινωθέν Θέμα: …».
            const title = item.text.replace(/^\d{1,2}\s+\S+\s+\d{4}\s+(?:Ανακοινωθέν|Ομιλία[^A-ZΑ-Ω]*|Δελτίο[^A-ZΑ-Ω]*)?\s*/u, '').trim();
            if (!isJobTitle(title) || hits.has(item.href)) continue;
            hits.set(item.href, { title, url: item.href, employer, published: findDate(item.text) ?? findDate(item.context) });
          }
        } catch {
          // One section being slow or missing must not lose the others.
        }
        await sleep(1200);
      }
    }

    const jobs = [];
    for (const hit of hits.values()) {
      let deadline = null;
      let deadlineTime;
      let published = hit.published;
      try {
        await page.goto(hit.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForSelector('#mainContainer, main', { timeout: 15000 }).catch(() => {});
        const body = await page.evaluate(() => (document.querySelector('#mainContainer, main') ?? document.body).innerText);
        const stated = deadlineFromText(body);
        deadline = stated.deadline ?? null;
        deadlineTime = stated.deadlineTime;
        published ??= findDate(body.slice(0, 600));
      } catch {
        // Keep the row without a deadline; it falls under "not stated" if recent.
      }
      jobs.push({
        title: hit.title,
        url: hit.url,
        employer: hit.employer,
        published,
        deadline,
        ...(deadlineTime ? { deadlineTime } : {}),
        reference: null,
      });
      await sleep(1000);
    }
    return jobs;
  } finally {
    await browser.close();
  }
}
