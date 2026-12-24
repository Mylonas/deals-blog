import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { findDeadline, findDate } from './util.mjs';
import { deadlineFromText } from './pdf.mjs';
import { isPastDeadline, nicosiaNow } from './time.mjs';
import { applyReviews } from './review.mjs';

const reviews = JSON.parse(readFileSync(new URL('../../../src/data/public-jobs-review.json', import.meta.url), 'utf8'));
const FILLER = ' ΠΡΟΚΗΡΥΞΗ ΘΕΣΗΣ ΠΛΗΡΩΣΗ ΚΕΝΗΣ ΘΕΣΗΣ ΣΤΟΝ ΟΡΓΑΝΙΣΜΟ';

test('every quoted deadline in the reviewed evidence is read back, with its time', () => {
  let checked = 0;
  for (const r of reviews.filter((x) => x.deadline && ['open', 'closed'].includes(x.verdict))) {
    const quotes = [...r.evidence.matchAll(/[«"]([^»"]+)[»"]/g)].map((m) => m[1]);
    // A quote that prints no year is never guessed — the review carries those.
    if (!quotes.some((q) => /\d{4}/.test(q))) continue;
    const got = quotes.map((q) => deadlineFromText(q + FILLER)).find((d) => d.deadline);
    assert.ok(got, `no deadline read from: ${quotes[0]}`);
    assert.equal(got.deadline, r.deadline, quotes[0]);
    if (r.deadlineTime) assert.equal(got.deadlineTime, r.deadlineTime, quotes[0]);
    checked++;
  }
  assert.ok(checked > 60, `only ${checked} cases checked`);
});

test('a date without a year is not a date', () => {
  assert.equal(findDate('Υποβολή αιτήσεων μέχρι 16 Οκτωβρίου και ώρα 2:00μ.μ.'), null);
  assert.equal(deadlineFromText('Υποβολή αιτήσεων μέχρι 16 Οκτωβρίου και ώρα 2:00μ.μ.' + FILLER).deadline, null);
});

test('Greek and English wording, with times', () => {
  const cases = [
    ['το αργότερο μέχρι την Τετάρτη 18 Νοεμβρίου 2026 και ώρα 14:00', '2026-11-18', '14:00'],
    ['μέχρι τις 2:00 μμ της Παρασκευής 8 Ιανουαρίου 2027', '2027-01-08', '14:00'],
    ['Καμιά αίτηση δεν θα γίνει δεκτή μετά από την 20η Νοεμβρίου 2026 και ώρα 14:00', '2026-11-20', '14:00'],
    ['Τελευταία ημέρα υποβολής αιτήσεων είναι η Δευτέρα 4 Ιανουαρίου, 2027', '2027-01-04', null],
    ['ΠΑΡΑΤΑΣΗ ΠΡΟΚΗΡΥΞΗΣ ΕΩΣ ΤΙΣ 14 ΣΕΠΤΕΜΒΡΙΟΥ 2026 3:00μ.μ.', '2026-09-14', '15:00'],
    ['Deadline for applications: 30 September 2026', '2026-09-30', null],
    ['Applications must be received by Monday, 31 August 2026', '2026-08-31', null],
  ];
  for (const [text, date, time] of cases) {
    const got = findDeadline(text);
    assert.equal(got?.date, date, text);
    assert.equal(got?.time ?? null, time, text);
  }
});

test('a weekday that contradicts the date means no date is read', () => {
  // 21 Dec 2026 is a Monday, not a Friday: the notice contradicts itself.
  assert.equal(findDeadline('το αργότερο μέχρι και τη Παρασκευή 21 Δεκεμβρίου 2026'), null);
  assert.equal(findDeadline('το αργότερο μέχρι και τη Δευτέρα 21 Δεκεμβρίου 2026')?.date, '2026-12-21');
});

test('a bare hour with no marker is ambiguous and not guessed', () => {
  assert.equal(findDeadline('μέχρι 12/01/2027 ώρα 2:00')?.time ?? null, null);
});

test('a date with no deadline wording is not a deadline', () => {
  const page = 'Αναρτήθηκε 11/12/2026. Η εταιρεία ιδρύθηκε το 1995. Περιγραφή θέσης και προσόντων του υποψηφίου για τη θέση.';
  assert.equal(deadlineFromText(page).deadline, null);
});

test('deadlines are judged in Cyprus time, to the minute when a time is printed', () => {
  // 2026-12-11 12:30 UTC is 14:30 in Nicosia (UTC+2).
  const at = new Date('2026-12-11T12:30:00Z');
  assert.deepEqual(nicosiaNow(at), { date: '2026-12-11', time: '14:30' });
  assert.equal(isPastDeadline({ deadline: '2026-12-11', deadlineTime: '14:00' }, at), true);
  assert.equal(isPastDeadline({ deadline: '2026-12-11', deadlineTime: '15:00' }, at), false);
  assert.equal(isPastDeadline({ deadline: '2026-12-11' }, at), false); // no time: runs to end of day
  assert.equal(isPastDeadline({ deadline: '2026-12-10' }, at), true);
  // 23:30 UTC on the 11th is already the 12th in Cyprus.
  assert.equal(isPastDeadline({ deadline: '2026-12-11' }, new Date('2026-12-11T23:30:00Z')), true);
});

test('reviews: closed rows are dropped, open rows get the reviewed deadline, a later official deadline wins', () => {
  const rv = [
    { id: 'a', verdict: 'closed', deadline: '2026-11-01' },
    { id: 'b', verdict: 'open', deadline: '2026-12-31', deadlineTime: '12:00' },
    { id: 'c', verdict: 'closed', deadline: '2026-11-01' },
    { id: 'd', verdict: 'not-a-job' },
    { id: 'e', sourceId: 's', title: 'Θέση  Λειτουργού', verdict: 'open', deadline: '2026-12-20' },
    { id: 'f', verdict: 'open-until-filled' },
  ];
  const jobs = [
    { id: 'a', deadline: null },
    { id: 'b', deadline: null },
    { id: 'c', deadline: '2026-12-15' }, // extended on the official page
    { id: 'd', deadline: null },
    { id: 'x', sourceId: 's', title: 'θεση λειτουργου', deadline: null }, // matched by source + title, new URL
    { id: 'f', deadline: null },
    { id: 'g', deadline: null }, // never reviewed
  ];
  const { jobs: out } = applyReviews(jobs, rv);
  const byId = Object.fromEntries(out.map((j) => [j.id, j]));
  assert.equal(byId.a, undefined);
  assert.equal(byId.d, undefined);
  assert.equal(byId.b.deadline, '2026-12-31');
  assert.equal(byId.b.deadlineTime, '12:00');
  assert.equal(byId.c.deadline, '2026-12-15');
  assert.equal(byId.x.deadline, '2026-12-20');
  assert.equal(byId.f.openUntilFilled, true);
  assert.equal(byId.g.deadline, null);
});
