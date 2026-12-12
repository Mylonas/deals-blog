// Shared fetch + HTML helpers. Everything here is plain Node — none of the
// public-sector sites need a real browser, they are all server-rendered.

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'el,en;q=0.8',
};

// Small government hosts drop connections and time out fairly often; a single
// blip should not read as "this employer has no vacancies today".
export async function get(url, { timeout = 45000, json = false, attempts = 3 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
      // Retrying a 404/410 just wastes time — only transient statuses are worth it.
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        if (res.status < 500 && res.status !== 429) throw Object.assign(err, { fatal: true });
        throw err;
      }
      return json ? res.json() : res.text();
    } catch (err) {
      if (err.fatal) throw err;
      lastError = err;
      if (attempt < attempts) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastError;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»' };

export function decode(html) {
  return html
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp|laquo|raquo);/g, (m, name) => ENTITIES[name] ?? m);
}

/**
 * Lowercase and strip diacritics. Greek sites write headings in caps, and
 * uppercasing Greek drops the accents — «Θέσεις Εργασίας» becomes «ΘΕΣΕΙΣ
 * ΕΡΓΑΣΙΑΣ», which no accented pattern matches however case-insensitive it is.
 * Every pattern below is written accent-free and tested against this.
 *
 * Final sigma is folded to medial for the same reason: lowercasing «ΚΕΝΕΣ
 * ΘΕΣΕΙΣ» yields «κενεσ θεσεισ», so a pattern spelled with ς misses it — which
 * is how ΑΡΚ's notices, whose slugs come from an uppercase headline, were
 * invisible. Write σ, never ς, in the patterns below.
 */
export function fold(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ');
}

/** Tests one of the patterns below against accent-folded text. */
export const matches = (re, value) => re.test(fold(value));

export function text(html) {
  return decode(String(html).replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/** Every <a> on the page as { href, label }, with scripts and styles stripped first. */
export function links(html, baseUrl) {
  const clean = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const out = [];
  for (const m of clean.matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = text(m[2]);
    let href;
    try {
      href = new URL(decode(m[1]), baseUrl).href;
    } catch {
      continue;
    }
    if (/^(javascript|mailto|tel):/i.test(href)) continue;
    out.push({ href, label });
  }
  return out;
}

// Greek month names in the genitive, as they appear in «μέχρι τις 20 Φεβρουαρίου 2026».
// Accent-free: findDate folds its input first.
const GREEK_MONTHS = [
  'ιανουαρ', 'φεβρουαρ', 'μαρτ', 'απριλ', 'μα[ιϊ]', 'ιουν', 'ιουλ', 'αυγουστ',
  'σεπτεμβρ', 'οκτωβρ', 'νοεμβρ', 'δεκεμβρ',
];
const EN_MONTHS = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
];
// Tolerates the ordinal suffix and stray punctuation that notices use:
// «14 Αυγούστου 2026», «την 31 η Αυγούστου , 2026», «1ης Σεπτεμβρίου 2026».
const GREEK_DATE_RE = new RegExp(
  `(\\d{1,2})\\s*(?:η[σν]?|ον|ου)?\\s+(${GREEK_MONTHS.join('|')})\\S*\\s*,?\\s*(\\d{4})`,
);
// «31 August 2026», «31st of August, 2026», «August 31, 2026».
const EN_DATE_RE = new RegExp(
  `(\\d{1,2})\\s*(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${EN_MONTHS.join('|')})[a-z]*\\.?\\s*,?\\s*(\\d{4})`,
);
const EN_DATE_US_RE = new RegExp(
  `(${EN_MONTHS.join('|')})[a-z]*\\.?\\s+(\\d{1,2})\\s*(?:st|nd|rd|th)?\\s*,?\\s*(\\d{4})`,
);

// Index = Date#getUTCDay(): Sunday first. Accent-free, final sigma folded.
const WEEKDAYS = [/^κυριακ|^sun/, /^δευτερ|^mon/, /^τριτ|^tue/, /^τεταρτ|^wed/, /^πεμπτ|^thu/, /^παρασκευ|^fri/, /^σαββατ|^sat/];
const WEEKDAY_RE = /(κυριακ\S*|δευτερ\S*|τριτ\S*|τεταρτ\S*|πεμπτ\S*|παρασκευ\S*|σαββατ\S*|sun\w*|mon\w*|tue\w*|wed\w*|thu\w*|fri\w*|sat\w*)[\s,.]*(?:την\s+|τη\s+|\d)?[^a-zα-ω]*$/;

const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * First date in a string, with where it sits: { date: yyyy-mm-dd, index, end }
 * or null. Handles dd/mm/yyyy, Greek long form and English long form. Never
 * guesses: a date with no year is not a date.
 */
export function findDateMatch(value) {
  const str = fold(value);
  const hits = [];

  const numeric = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(str);
  if (numeric) {
    const [, d, mo, y] = numeric;
    if (Number(d) <= 31 && Number(mo) >= 1 && Number(mo) <= 12) {
      hits.push({ date: iso(y, mo, d), index: numeric.index, end: numeric.index + numeric[0].length });
    }
  }

  const greek = GREEK_DATE_RE.exec(str);
  if (greek) {
    const [, d, monthWord, y] = greek;
    const month = GREEK_MONTHS.findIndex((m) => new RegExp(`^${m}`).test(monthWord)) + 1;
    if (month > 0) hits.push({ date: iso(y, month, d), index: greek.index, end: greek.index + greek[0].length });
  }

  const en = EN_DATE_RE.exec(str);
  if (en) {
    const month = EN_MONTHS.indexOf(en[2]) + 1;
    hits.push({ date: iso(en[3], month, en[1]), index: en.index, end: en.index + en[0].length });
  }
  const us = EN_DATE_US_RE.exec(str);
  if (us) {
    const month = EN_MONTHS.indexOf(us[1]) + 1;
    hits.push({ date: iso(us[3], month, us[2]), index: us.index, end: us.index + us[0].length });
  }

  hits.sort((a, b) => a.index - b.index);
  const first = hits[0];
  if (!first) return null;
  // A notice that names a weekday which is not that date's weekday contradicts
  // itself («Παρασκευή 21 Δεκεμβρίου 2026» is a Monday). Neither reading is
  // safe, so no date is returned.
  const named = WEEKDAY_RE.exec(str.slice(Math.max(0, first.index - 22), first.index));
  if (named) {
    const [y, m, d] = first.date.split('-').map(Number);
    const actual = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const said = WEEKDAYS.findIndex((re) => re.test(named[1]));
    if (said !== -1 && said !== actual) return null;
  }
  return first;
}

/** A date anywhere in a string -> yyyy-mm-dd. */
export function findDate(value) {
  return findDateMatch(value)?.date ?? null;
}

/**
 * Clock time printed beside a deadline -> «HH:MM», or null. Reads the text just
 * after the date first («… 18/12/2026 και ώρα 14:00»), then just before it
 * («… μέχρι τις 2:00 μμ της Παρασκευής 8 Ιανουαρίου»). A bare 1-7 with no
 * π.μ./μ.μ. marker is ambiguous and is NOT guessed.
 */
export function findTimeNear(value, match) {
  const str = fold(value);
  const read = (slice) => {
    for (const m of slice.matchAll(
      /(?:ωρα\s*)?(\d{1,2})\s*[:.]\s*(\d{2})\s*(π\s*\.?\s*μ|μ\s*\.?\s*μ|am\b|pm\b|a\.m|p\.m)?|ωρα\s*(\d{1,2})\s*(π\s*\.?\s*μ|μ\s*\.?\s*μ|am\b|pm\b)/g,
    )) {
      let h = Number(m[1] ?? m[4]);
      const min = Number(m[2] ?? 0);
      const mark = (m[3] ?? m[5] ?? '').replace(/[\s.]/g, '');
      if (h > 23 || min > 59) continue;
      if (mark === 'μμ' || mark === 'pm') { if (h < 12) h += 12; }
      else if (mark === 'πμ' || mark === 'am') { /* «12:00 π.μ.» is written for noon here; keep 12 */ }
      else if (h >= 1 && h <= 7) continue; // ambiguous without a marker
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
    return null;
  };
  const after = str.slice(match.end, match.end + 60).replace(/\d{1,2}[/.-]\d{1,2}[/.-]\d{4}/g, ' ');
  const before = str.slice(Math.max(0, match.index - 60), match.index);
  return read(after) ?? read(before);
}

/** { date, time } for the first date in the string, or null. */
export function findDeadline(value) {
  const m = findDateMatch(value);
  if (!m) return null;
  return { date: m.date, time: findTimeNear(value, m) };
}

// Vacancy wording used across Greek-language public-sector sites, plus the
// English equivalents the universities and semi-government bodies use.
// προκ[ηυ]ρ[υη]ξ also catches the common misspelling «προκύρηξη».
export const VACANCY_RE =
  /(κεν[εη]σ?\s*θεσ|θεσ(?:η|εισ|εων)\s+εργασ|προκ[ηυ]ρ[υη]ξ|προσληψ|στελεχωσ|ωρομισθ|vacanc|job\s+(?:opening|position)|recruitment|careers?)/;

// The same vocabulary covers procurement, scholarships and grant schemes —
// «προκήρυξη διαγωνισμού» is a tender, not a job. Drop those outright.
export const NOT_A_JOB_RE = new RegExp(
  [
    // procurement, grants, scholarships — same «προκήρυξη» wording, different thing
    'διαγωνισμ', 'προσφορα', 'προσφορων', 'υποτροφ', 'στεγαστικ',
    'σχεδιο\\s+(?:χορηγι|παροχ|αναζωογ)', 'υποβολησ\\s+προτασεων',
    'tender', 'procurement', 'scholarship',
    // outcomes of a past competition, not an opening
    'αποτελεσματ', 'καταλογοσ\\s+επιτυχοντων', 'επιτυχοντ',
    // the same, for the sites whose only title is a latin-transliterated slug
    'apotelesmat', 'prokatarktikos\\s+katalogos', 'epitychont',
    // the exam/interview machinery around a competition that has already closed
    'γραπτ[ηεσ]+\\s+εξετασ', 'τεστ\\s+ικανοτητ', 'προφορικ[ηεσ]+\\s+εξετασ',
    'ολοκληρωμενεσ\\s+προκηρυξεισ',
    // paperwork attached to a posting: the application form, the terms annex
    // separators are flexible: these often arrive as a filename, «ΠΛΑΙΣΙΟ-ΓΙΑ-ΠΡΟΣΛΗΨΗ-….pdf»
    '^αιτηση', 'εντυπο[\\s-]+αιτησ', '^παραρτημα', '^οδηγιεσ', 'πλαισιο[\\s-]+για[\\s-]+προσληψη',
    // union/party notices that mention θέσεις εργασίας in passing
    'συνδιασκεψ', 'συνεδρι', 'συντεχν',
    // the standing rules of recruitment, and the GDPR notice every applicant
    // portal links beside its postings — permanent fixtures, never an opening
    'κανονισμ\\S*\\s+προσληψ', 'πολιτικη\\s+προσληψ', 'δηλωση\\s+επεξεργασιασ',
    'recruitment\\s+(privacy|policy|regulation)', 'regulation\\s+concerning',
    'privacy\\s+notice',
    // a withdrawn competition, and the property notices that share the wording
    '^ακυρωση', 'ενοικιασ', 'εκμισθωσ',
    // index, FAQ and committee pages that sit beside the postings
    'συχνεσ\\s+ερωτησεισ', '\\bfaq\\b', '^προηγουμενεσ\\s+κενεσ', '^ολοκληρωμενεσ\\s+θεσεισ',
    'βρειτε\\s+τα\\s+παντα', '^επιτροπη\\s+προσληψησ', '^www\\.\\S+$', '^διαδικασια\\s+προσληψησ',
    '^προκηρυξεισ\\s+(?:θεσεων|τμηματων)', '^κατηγοριεσ\\s+προσωπικου',
  ].join('|'),
);

// Link text that says nothing about the job — the notice is the document behind it.
export const GENERIC_LINK_RE = /^(download|ληψη|pdf|εδω|here|click here|\d+|)$/;

/** Notices are published as files at least as often as as web pages. */
export const DOCUMENT_RE = /\.(pdf|docx?|xlsx?)(\?|$)/i;

/**
 * Dates a notice from its URL, which is often the only date available — and an
 * undated notice never expires. Two shapes carry one: WordPress uploads at
 * /wp-content/uploads/YYYY/MM/, and dated permalinks at /YYYY/MM/DD/.
 * A month-only match is conservatively taken as the first of the month.
 */
export function dateFromUrlPath(href) {
  const permalink = /\/(20\d{2})\/(\d{2})\/(\d{2})\//.exec(href);
  if (permalink) return `${permalink[1]}-${permalink[2]}-${permalink[3]}`;

  const upload = /\/uploads\/(20\d{2})\/(\d{2})\//.exec(href);
  return upload ? `${upload[1]}-${upload[2]}-01` : null;
}

/**
 * A usable title for a link whose label says nothing: its last path segment,
 * cleaned up. Works for a PDF filename and equally for the slug of an ordinary
 * page — ΑΡΚ links its notices from an image, so the URL is all there is.
 */
export function titleFromPdfUrl(href) {
  const file = decodeURIComponent(href.split('/').pop().split('?')[0]);
  return file
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Labels that name the vacancies page itself — these are what we follow when
// discovering where an employer lists its openings.
export const DISCOVERY_LABEL_RE =
  /^(κενεσ?\s*θεσεισ(\s*εργασιασ)?|θεσεισ\s*εργασιασ|προκηρυξεισ(\s*θεσεων)?|εργοδοτηση|ευκαιριεσ\s*(εργοδοτησησ|απασχολησησ)|προσληψεισ|σταδιοδρομια|καριερα|vacancies|careers?|jobs|recruitment|employment(\s*opportunities)?|work\s*with\s*us)$/;

// Labels to drop when reading a listing page: the page's own nav, plus generic
// "read more" links. These must NOT be discovery targets — following a
// «Περισσότερα» from a homepage lands on whatever news item happens to be at the
// top, which is how four sources silently scraped an unrelated article.
export const NAV_LABEL_RE = new RegExp(
  `^(${DISCOVERY_LABEL_RE.source.slice(1, -1)}|αρχειο\\s+προκηρυξεων|archive|περισσοτερα|more|δειτε\\s+ολ(?:εσ|α).*|skip\\s+to\\s+content)$`,
);
