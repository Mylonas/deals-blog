"use client";
import { STR } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";

import { PANCYPRUS_PLACE } from "./JobsMap";

// Leaflet touches window at import time, so the map can only load in the
// browser — same treatment as PriceMap on the price pages.
const JobsMap = dynamic(() => import("./JobsMap"), { ssr: false });

type Lang = "en" | "el" | "ru";

/** One town a job is tied to, resolved by scripts/jobs/lib/location.mjs. */
export type JobLocation = {
  name: string;
  district: string;
  districtName: string;
  lat: number;
  lon: number;
};

export type Job = {
  id: string;
  sourceId: string;
  employer: string;
  sector: string;
  district?: string;
  title: string;
  url: string;
  published: string | null;
  deadline: string | null;
  /** Cyprus wall-clock HH:MM printed beside the deadline, when there is one. */
  deadlineTime?: string;
  /** The notice explicitly stays open until the post is filled. */
  openUntilFilled?: boolean;
  reference: string | null;
  deadlineFrom?: string;
  /** Absent on data scraped before the map was added — treat as unplaced. */
  locations?: JobLocation[];
  locationFrom?: "title" | "employer" | "district" | "pancyprus";
  scale?: string;
};

export type JobsData = { fetchedAt: string; count: number; jobs: Job[]; notStated?: Job[] };

/** Which organisations were checked, and how (built by scripts/jobs/build-orgs.mjs). */
export type OrgsData = {
  direct: { name: string; url?: string }[];
  via: { org: string; orgEn?: string; via: string }[];
  noPage: { org: string; orgEn?: string; url?: string }[];
  unreachable: { name: string; url?: string }[];
};

/** Today's date and time in Cyprus, whatever the reader's timezone is. */
function nicosiaNow(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Nicosia", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** A date with no time runs to the end of that day; with a time, to that minute. */
function isPast(job: Pick<Job, "deadline" | "deadlineTime">, n: { date: string; time: string }) {
  if (!job.deadline) return false;
  if (job.deadline < n.date) return true;
  return job.deadline === n.date && !!job.deadlineTime && job.deadlineTime < n.time;
}

/**
 * Whether a post goes through the ΕΔΥ general written examination before the
 * application, inferred from the title — the source notices carry no explicit
 * flag. It is a Public Service mechanism, so it is only meaningful for the
 * civil-service sector; semi-government bodies, municipalities, universities and
 * research centres run their own procedures.
 *
 *   "required" — a general entry grade whose entry scale does not exceed A8.
 *   "none"     — a senior/promotion post (filled by interview), or a body that
 *                does not use the general exam at all.
 *   "unknown"  — a civil-service post whose title does not reveal the scale;
 *                the applicant must read the notice. Deliberately not guessed.
 */
export type ExamStatus = "required" | "none" | "unknown";

// Promotion and senior first-entry scales are filled through interview, not the
// general written examination — these are the words the notices use for them.
const SENIOR_RE = /ΑΝΩΤΕΡ|ΠΡΩΤΟΣ|ΠΡΩΤΗ|ΔΙΕΥΘΥΝΤ|ΕΦΟΡΟΣ|ΠΡΟΪΣΤΑΜΕΝ/;
// Salary-scale tokens as the notices write them: "Α8", "Κλίμακα Α2-Α5-Α7".
// Greek Alpha or Latin A; we take the lowest number as the entry scale.
const SCALE_RE = /[ΑA]\s?(\d{1,2})/g;

/** Extract the salary-scale range from a title, e.g. "A2–A5–A7" → "A2". */
export function parseScale(title: string): string | null {
  const scales = [...title.matchAll(SCALE_RE)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= 16);
  if (scales.length === 0) return null;
  const sorted = [...new Set(scales)].sort((a, b) => a - b);
  return sorted.length === 1 ? `A${sorted[0]}` : `A${sorted[0]}–A${sorted[sorted.length - 1]}`;
}

export function classifyExam(job: Pick<Job, "sector" | "title" | "scale">): ExamStatus {
  if (job.sector !== "civil-service") return "none";
  const title = job.title.toUpperCase();
  if (SENIOR_RE.test(title)) return "none";
  // Titles often omit the scale; fall back to the one read from the notice.
  // Euro amounts in job.scale do not match and stay "unknown".
  const read = (text: string) => [...text.matchAll(SCALE_RE)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= 16);
  const inTitle = read(title);
  const scales = inTitle.length ? inTitle : read(job.scale ?? "");
  if (scales.length === 0) return "unknown";
  return Math.min(...scales) <= 8 ? "required" : "unknown";
}

const T: Record<Lang, Record<string, string>> = {
  en: {
    total: "open positions", search: "Search position or employer…", any: "All",
    sector: "Sector", employer: "Employer", deadline: "Deadline", position: "Position",
    district: "District", scale: "Scale",
    sortDeadline: "Closing soonest", sortEmployer: "By employer", sortNewest: "Newest first",
    clear: "Clear filters", none: "No positions match your filters.",
    showing: "Showing", of: "of", updated: "Updated", noDeadline: "—",
    closingSoon: "closes in", days: "days", today: "closes today",
    notStatedTitle: "Closing date not stated, check the announcement",
    notStatedIntro: "Recently published; no closing date could be read from the notice. Not counted as open positions above.",
    published: "Published", openUntilFilled: "Open until filled",
    orgsTitle: "Organisations checked", orgsDirect: "Covered directly", orgsVia: "Covered via another body",
    orgsNoPage: "No fixed vacancies page, where to look", orgsDown: "Currently unreachable",
    orgsNoPageHelp: "These organisations advertise posts through the Public Service Commission, the Official Gazette or the press. Check their own site:",
    orgsDownHelp: "The site did not answer, or refuses automated access; their posts may be missing above.",
    note: "Positions are listed in Greek, as published by each employer.",
    exam: "Written exam", examRequired: "Exam required first", examNone: "No general exam",
    examUnknown: "Check the notice", examTag: "Exam", checkTag: "Check notice",
    examNote: "“Written exam” is inferred from the title: the Public Service (ΕΔΥ) general written examination applies to general entry grades (entry scale up to A8) and is sat before applying. Senior, promotion and specialised posts are filled by interview. Always confirm in the official notice.",
  },
  el: {
    total: "κενές θέσεις", search: "Αναζήτηση θέσης ή εργοδότη…", any: "Όλα",
    sector: "Τομέας", employer: "Εργοδότης", deadline: "Προθεσμία", position: "Θέση",
    district: "Επαρχία", scale: "Κλίμακα",
    sortDeadline: "Λήγουν σύντομα", sortEmployer: "Ανά εργοδότη", sortNewest: "Νεότερες πρώτα",
    clear: "Καθαρισμός", none: "Καμία θέση με αυτά τα κριτήρια.",
    showing: "Εμφάνιση", of: "από", updated: "Ενημέρωση", noDeadline: "—",
    closingSoon: "λήγει σε", days: "μέρες", today: "λήγει σήμερα",
    notStatedTitle: "Δεν δηλώνεται ημερομηνία λήξης, δείτε την ανακοίνωση",
    notStatedIntro: "Πρόσφατες αναρτήσεις· δεν διαβάστηκε προθεσμία από την ανακοίνωση. Δεν προσμετρούνται στις ανοικτές θέσεις παραπάνω.",
    published: "Ανάρτηση", openUntilFilled: "Ανοικτή μέχρι πλήρωση",
    orgsTitle: "Οργανισμοί που ελέγχθηκαν", orgsDirect: "Καλύπτονται άμεσα", orgsVia: "Καλύπτονται μέσω άλλου φορέα",
    orgsNoPage: "Χωρίς σταθερή σελίδα θέσεων, πού να ψάξετε", orgsDown: "Προς το παρόν μη προσβάσιμοι",
    orgsNoPageHelp: "Οι οργανισμοί αυτοί αναρτούν θέσεις μέσω της Επιτροπής Δημόσιας Υπηρεσίας, της Επίσημης Εφημερίδας ή του Τύπου. Ελέγξτε τον δικό τους ιστότοπο:",
    orgsDownHelp: "Ο ιστότοπος δεν απάντησε ή δεν επιτρέπει αυτοματοποιημένη πρόσβαση· οι θέσεις τους ενδέχεται να λείπουν παραπάνω.",
    note: "Οι θέσεις παρατίθενται όπως δημοσιεύονται από κάθε εργοδότη.",
    exam: "Γραπτή εξέταση", examRequired: "Απαιτείται εξέταση πρώτα", examNone: "Χωρίς γενική εξέταση",
    examUnknown: "Βλ. προκήρυξη", examTag: "Εξέταση", checkTag: "Βλ. προκήρυξη",
    examNote: "Η ένδειξη «Γραπτή εξέταση» προκύπτει από τον τίτλο: η γενική γραπτή εξέταση της Επιτροπής Δημόσιας Υπηρεσίας (ΕΔΥ) αφορά γενικές θέσεις εισδοχής (αρχική κλίμακα έως Α8) και προηγείται της αίτησης. Θέσεις ευθύνης, προαγωγής και εξειδικευμένες πληρώνονται με συνέντευξη. Επιβεβαιώνετε πάντα στην επίσημη προκήρυξη.",
  },
  ru: {
    total: "вакансий", search: "Поиск должности или работодателя…", any: "Все",
    sector: "Сектор", employer: "Работодатель", deadline: "Срок подачи", position: "Должность",
    district: "Район", scale: "Шкала",
    sortDeadline: "Скоро закрытие", sortEmployer: "По работодателю", sortNewest: "Сначала новые",
    clear: "Сбросить", none: "Нет вакансий по этим фильтрам.",
    showing: "Показано", of: "из", updated: "Обновлено", noDeadline: "—",
    closingSoon: "до закрытия", days: "дн.", today: "закрывается сегодня",
    notStatedTitle: "Срок подачи не указан, смотрите объявление",
    notStatedIntro: "Недавние публикации; срок в объявлении прочитать не удалось. В число открытых вакансий выше не входят.",
    published: "Опубликовано", openUntilFilled: "Открыто до заполнения",
    orgsTitle: "Проверенные организации", orgsDirect: "Проверяются напрямую", orgsVia: "Через другой орган",
    orgsNoPage: "Нет постоянной страницы вакансий, где искать", orgsDown: "Сейчас недоступны",
    orgsNoPageHelp: "Эти организации публикуют вакансии через Комиссию по государственной службе, Официальный вестник или прессу. Смотрите их собственный сайт:",
    orgsDownHelp: "Сайт не ответил или не пускает автоматические запросы; их вакансий выше может не хватать.",
    note: "Вакансии приводятся на греческом языке, как их публикует работодатель.",
    exam: "Письменный экзамен", examRequired: "Сначала нужен экзамен", examNone: "Без общего экзамена",
    examUnknown: "См. объявление", examTag: "Экзамен", checkTag: "См. объявление",
    examNote: "Отметка «Письменный экзамен» выводится из названия: общий письменный экзамен Комиссии по госслужбе (ЕДY) касается общих должностей начального уровня (начальная шкала до A8) и сдаётся до подачи заявления. Руководящие, продвиженческие и узкоспециальные должности замещаются по собеседованию. Всегда сверяйтесь с официальным объявлением.",
  },
};

const SECTORS: Record<string, Record<Lang, string>> = {
  "civil-service": { en: "Civil Service", el: "Δημόσια Υπηρεσία", ru: "Госслужба" },
  "semi-government": { en: "Semi-government", el: "Ημικρατικοί", ru: "Полугосударственные" },
  university: { en: "Universities", el: "Πανεπιστήμια", ru: "Университеты" },
  research: { en: "Research Centres", el: "Ερευνητικά Κέντρα", ru: "Научные центры" },
  "district-organisation": { en: "District Organisations", el: "Επαρχιακοί Οργανισμοί", ru: "Районные организации" },
  municipality: { en: "Municipalities", el: "Δήμοι", ru: "Муниципалитеты" },
};

// Key order is the dropdown order: the island-wide bucket first, then the
// districts as the map reads them.
const DISTRICTS: Record<string, Record<Lang, string>> = {
  pancyprus: { en: "Island-wide", el: "Παγκύπρια", ru: "По всему острову" },
  nicosia: { en: "Nicosia", el: "Λευκωσία", ru: "Никосия" },
  limassol: { en: "Limassol", el: "Λεμεσός", ru: "Лимасол" },
  larnaca: { en: "Larnaca", el: "Λάρνακα", ru: "Ларнака" },
  paphos: { en: "Paphos", el: "Πάφος", ru: "Пафос" },
  famagusta: { en: "Famagusta", el: "Αμμόχωστος", ru: "Фамагуста" },
};

const PAGE_SIZE = 40;

/** Lowercase, no accents, one sigma: «ΘΕΣΗ» must find «Θέση». */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ς/g, "σ");

function daysUntil(date: string, today: string) {
  return Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
}

export default function JobsTable({ data: rawData, orgs, lang }: { data: JobsData; orgs?: OrgsData; lang: Lang }) {
  const t = T[lang];
  // Hide jobs whose deadline has passed in Asia/Nicosia, computed in the
  // browser so the static page never shows an expired post between refreshes.
  const [now, setNow] = useState<{ date: string; time: string } | null>(null);
  useEffect(() => {
    setNow(nicosiaNow());
  }, []);
  const data = useMemo<JobsData>(
    () => (now ? { ...rawData, jobs: rawData.jobs.filter((j) => !isPast(j, now)) } : rawData),
    [rawData, now],
  );
  const today = now?.date ?? nicosiaNow().date;
  const [q, setQ] = useState("");
  const [sector, setSector] = useState("");
  const [district, setDistrict] = useState("");
  const [employer, setEmployer] = useState("");
  const [exam, setExam] = useState<"" | ExamStatus>("");
  const [sort, setSort] = useState<"deadline" | "employer" | "newest">("deadline");
  const [page, setPage] = useState(1);
  // A town name, PANCYPRUS_PLACE, or null for everywhere. Separate from the
  // district dropdown on purpose: the map narrows to one town, the dropdown to a
  // whole district, and the two are useful together.
  const [place, setPlace] = useState<string | null>(null);

  const selectPlace = (next: string | null) => {
    setPlace((current) => (current === next ? null : next));
    setPage(1);
  };

  const employers = useMemo(
    () => [...new Set(data.jobs.map((j) => j.employer))].sort((a, b) => a.localeCompare(b, "el")),
    [data.jobs],
  );
  // Driven off the label maps rather than the data, so both dropdowns keep a
  // deliberate order instead of whichever employer happened to be scraped first.
  const sectors = useMemo(
    () => Object.keys(SECTORS).filter((s) => data.jobs.some((j) => j.sector === s)),
    [data.jobs],
  );
  const districts = useMemo(
    () => Object.keys(DISTRICTS).filter((d) => data.jobs.some((j) => j.district === d)),
    [data.jobs],
  );

  const filtered = useMemo(() => {
    const needle = fold(q.trim());
    const rows = data.jobs.filter((job) => {
      if (sector && job.sector !== sector) return false;
      // Island-wide employers stay visible under every district: an ΕΔΥ
      // competition is open to Larnaca whatever the Commission's own address is.
      if (district && job.district !== district && job.district !== "pancyprus") return false;
      if (employer && job.employer !== employer) return false;
      if (exam && classifyExam(job) !== exam) return false;
      // The island-wide chip is the complement of the pins: a post with no town
      // is not shown anywhere on the map, so this is the only way to reach it.
      if (place === PANCYPRUS_PLACE && (job.locations ?? []).length > 0) return false;
      if (place !== null && place !== PANCYPRUS_PLACE && !(job.locations ?? []).some((l) => l.name === place)) return false;
      if (needle && !fold(`${job.title} ${job.employer}`).includes(needle)) return false;
      return true;
    });

    return rows.sort((a, b) => {
      if (sort === "employer") return a.employer.localeCompare(b.employer, "el") || a.title.localeCompare(b.title, "el");
      if (sort === "newest") return (b.published ?? "").localeCompare(a.published ?? "");
      // Deadline first, undated last — an undated row is not "closing never".
      if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
      if (a.deadline) return -1;
      if (b.deadline) return 1;
      return a.employer.localeCompare(b.employer, "el");
    });
  }, [data.jobs, q, sector, district, employer, exam, place, sort]);

  const visible = filtered.slice(0, page * PAGE_SIZE);

  // Recently published posts whose closing date could not be read. Same search
  // and dropdown filters as the list above, but never counted as open positions.
  const notStated = useMemo(() => {
    const needle = fold(q.trim());
    return (rawData.notStated ?? []).filter((job) => {
      if (sector && job.sector !== sector) return false;
      if (district && job.district !== district && job.district !== "pancyprus") return false;
      if (employer && job.employer !== employer) return false;
      if (needle && !fold(`${job.title} ${job.employer}`).includes(needle)) return false;
      return true;
    });
  }, [rawData.notStated, q, sector, district, employer]);
  const reset = () => {
    setQ(""); setSector(""); setDistrict(""); setEmployer(""); setExam(""); setPlace(null); setPage(1);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3 text-sm">
        <span className="font-semibold">{filtered.length} {t.total}</span>
        <span className="text-gray-600 dark:text-gray-400">· {t.updated} {data.fetchedAt.slice(0, 10)}</span>
      </div>

      {/* Every job, not `filtered` — the pins are the overview, so they must not
          shrink as the table filters or clicking one would erase the rest. */}
      <JobsMap jobs={data.jobs} place={place} onSelect={selectPlace} lang={lang} />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 mb-4">
        <input
          aria-label={t.search}
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
          placeholder={t.search}
          className="w-full min-w-0 min-h-[44px] border rounded-lg px-3 py-2 bg-white dark:bg-gray-900 dark:border-gray-700 sm:col-span-2 lg:col-span-4"
        />
        <select
          aria-label={t.district}
          value={district}
          onChange={(e) => { setDistrict(e.target.value); setPage(1); }}
          className="w-full min-w-0 min-h-[44px] border rounded-lg px-3 py-2 bg-white dark:bg-gray-900 dark:border-gray-700"
        >
          <option value="">{t.district}: {t.any}</option>
          {districts.map((d) => <option key={d} value={d}>{DISTRICTS[d][lang]}</option>)}
        </select>
        <select
          aria-label={t.sector}
          value={sector}
          onChange={(e) => { setSector(e.target.value); setPage(1); }}
          className="w-full min-w-0 min-h-[44px] border rounded-lg px-3 py-2 bg-white dark:bg-gray-900 dark:border-gray-700"
        >
          <option value="">{t.sector}: {t.any}</option>
          {sectors.map((s) => <option key={s} value={s}>{SECTORS[s]?.[lang] ?? s}</option>)}
        </select>
        <select
          aria-label={t.exam}
          value={exam}
          onChange={(e) => { setExam(e.target.value as "" | ExamStatus); setPage(1); }}
          className="w-full min-w-0 min-h-[44px] border rounded-lg px-3 py-2 bg-white dark:bg-gray-900 dark:border-gray-700"
        >
          <option value="">{t.exam}: {t.any}</option>
          <option value="required">{t.examRequired}</option>
          <option value="none">{t.examNone}</option>
          <option value="unknown">{t.examUnknown}</option>
        </select>
        <select
          aria-label={t.employer}
          value={employer}
          onChange={(e) => { setEmployer(e.target.value); setPage(1); }}
          className="w-full min-w-0 min-h-[44px] border rounded-lg px-3 py-2 bg-white dark:bg-gray-900 dark:border-gray-700"
        >
          <option value="">{t.employer}: {t.any}</option>
          {employers.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-4 text-sm">
        <select
          aria-label={{ en: "Sort by", el: "Ταξινόμηση", ru: "Сортировка" }[lang]}
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          className="min-h-[44px] border rounded-lg px-3 py-1.5 bg-white dark:bg-gray-900 dark:border-gray-700"
        >
          <option value="deadline">{t.sortDeadline}</option>
          <option value="employer">{t.sortEmployer}</option>
          <option value="newest">{t.sortNewest}</option>
        </select>
        <button onClick={reset} className="inline-flex items-center min-h-[44px] px-2 text-blue-700 dark:text-blue-400 underline">{t.clear}</button>
      </div>

      {visible.length === 0 ? (
        <p className="text-gray-600 dark:text-gray-400 py-8 text-center">{t.none}</p>
      ) : (
        <div tabIndex={0} role="region" aria-label={STR[lang].tools.jobs} className="scroll-hint overflow-x-auto">
          <table className="w-full text-sm border-collapse">
<caption className="sr-only">{STR[lang].tools.jobs}</caption>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-gray-600 dark:text-gray-400">
                <th scope="col" className="py-2 pr-3 font-semibold">{t.employer}</th>
                <th scope="col" className="py-2 pr-3 font-semibold">{t.position}</th>
                <th scope="col" className="py-2 pr-3 font-semibold whitespace-nowrap">{t.scale}</th>
                <th scope="col" className="py-2 font-semibold whitespace-nowrap">{t.deadline}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((job) => {
                const left = job.deadline ? daysUntil(job.deadline, today) : null;
                const urgent = left !== null && left <= 7;
                const ex = classifyExam(job);
                return (
                  <tr key={job.id} className="border-t border-gray-200 dark:border-gray-800 align-top">
                    <td className="py-2.5 pr-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                      {job.employer}
                      {job.district && DISTRICTS[job.district] && (
                        <span className="block text-xs text-gray-600 dark:text-gray-400">{DISTRICTS[job.district][lang]}</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        {job.title}
                      </a>
                      {job.reference && (
                        <span className="block text-xs text-gray-600 dark:text-gray-400">{job.reference}</span>
                      )}
                      {ex === "required" && (
                        <span className="inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                          {t.examTag}
                        </span>
                      )}
                      {ex === "unknown" && (
                        <span className="inline-block mt-1 text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                          {t.checkTag}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-gray-600 dark:text-gray-400 tabular-nums">
                      {job.scale ?? parseScale(job.title) ?? "—"}
                    </td>
                    <td className={`py-2.5 whitespace-nowrap tabular-nums ${urgent ? "text-red-600 dark:text-red-400 font-semibold" : ""}`}>
                      {job.deadline ?? (job.openUntilFilled ? t.openUntilFilled : t.noDeadline)}
                      {job.deadline && job.deadlineTime && <span className="block text-xs font-normal">{job.deadlineTime}</span>}
                      {left !== null && left >= 0 && left <= 7 && (
                        <span className="block text-xs font-normal">
                          {left === 0 ? t.today : `${t.closingSoon} ${left} ${t.days}`}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {visible.length < filtered.length && (
        <div className="text-center mt-5">
          <button
            onClick={() => setPage((p) => p + 1)}
            className="px-4 py-2 rounded-lg border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
          >
            {t.showing} {visible.length} {t.of} {filtered.length}
          </button>
        </div>
      )}

      {notStated.length > 0 && (
        <section className="mt-10" aria-labelledby="not-stated-heading">
          <h2 id="not-stated-heading" className="text-lg font-semibold mb-1">{t.notStatedTitle}</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">{t.notStatedIntro}</p>
          <ul className="text-sm divide-y divide-gray-200 dark:divide-gray-800 border-y border-gray-200 dark:border-gray-800">
            {notStated.map((job) => (
              <li key={job.id} className="py-2 flex flex-wrap gap-x-3 gap-y-1">
                <span className="text-gray-600 dark:text-gray-400">{job.employer}</span>
                <a href={job.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 dark:text-blue-400 hover:underline">
                  {job.title}
                </a>
                {job.published && (
                  <span className="text-xs text-gray-600 dark:text-gray-400 tabular-nums">{t.published} {job.published}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-gray-600 dark:text-gray-400 mt-6">{t.note}</p>
      <p className="text-xs text-gray-600 dark:text-gray-400 mt-2">{t.examNote}</p>

      {orgs && (
        <details className="mt-8 text-sm">
          <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center">
            {t.orgsTitle} ({orgs.direct.length + orgs.via.length + orgs.noPage.length + orgs.unreachable.length})
          </summary>
          <div className="mt-2 space-y-4">
            <OrgGroup title={`${t.orgsDirect} (${orgs.direct.length})`}>
              {orgs.direct.map((o) => <OrgItem key={o.name} name={o.name} url={o.url} />)}
            </OrgGroup>
            <OrgGroup title={`${t.orgsVia} (${orgs.via.length})`}>
              {orgs.via.map((o) => <li key={o.org}>{lang === "el" ? o.org : o.orgEn ?? o.org} <span className="text-gray-600 dark:text-gray-400">· {o.via}</span></li>)}
            </OrgGroup>
            <OrgGroup title={`${t.orgsNoPage} (${orgs.noPage.length})`} help={t.orgsNoPageHelp}>
              {orgs.noPage.map((o) => <OrgItem key={o.org} name={lang === "el" ? o.org : o.orgEn ?? o.org} url={o.url} />)}
            </OrgGroup>
            <OrgGroup title={`${t.orgsDown} (${orgs.unreachable.length})`} help={t.orgsDownHelp}>
              {orgs.unreachable.map((o) => <OrgItem key={o.name} name={o.name} url={o.url} />)}
            </OrgGroup>
          </div>
        </details>
      )}
    </div>
  );
}

function OrgGroup({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="font-medium">{title}</h3>
      {help && <p className="text-xs text-gray-600 dark:text-gray-400 mb-1">{help}</p>}
      <ul className="columns-1 sm:columns-2 gap-6 list-disc pl-5">{children}</ul>
    </div>
  );
}

function OrgItem({ name, url }: { name: string; url?: string }) {
  return (
    <li>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-700 dark:text-blue-400 hover:underline">{name}</a>
      ) : (
        name
      )}
    </li>
  );
}
