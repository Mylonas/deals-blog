import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as cut from './cut.mjs';
import * as cna from './cna.mjs';
import * as dsa from './dsa.mjs';
import { isJobTitle } from './govcy.mjs';

test('ΤΕΠΑΚ: posts are read out of the index page, not the index page itself', () => {
  const html = `<div id="jobs-container"><div class="row">
    <p class="post-content"><a onclick="x()">Μία (1) Θέση Ειδικής/Ειδικού Επιστήμονα στη Βιβλιοθήκη</a></p>
    <p class="post-date">Δημοσίευση: Fri Nov 27 11:25:00 EET 2026 Υποβολή αιτήσεων μέχρι: 18-12-2026 13:00</p>
    <div id="job_vacancy_0"><a href="https://www.cut.ac.cy/hr/jobs/article?contentId=659790">View</a></div></div>
    <p class="post-content"><a>Μια (1) θέση ΔΕΠ</a></p>
    <p class="post-date">Δημοσίευση: Fri Dec 04 08:15:00 EET 2026 Υποβολή αιτήσεων μέχρι: 03/03/2027 και ώρα 23:59 GMT+2</p>
    <div><a href="/digitalAssets/660/660010.pdf">pdf</a></div></div>`;
  const jobs = cut.parse(html, 'https://www.cut.ac.cy/hr/jobs/job-vacancies-administrative-staff/');
  assert.equal(jobs.length, 2);
  assert.deepEqual([jobs[0].published, jobs[0].deadline, jobs[0].deadlineTime], ['2026-11-27', '2026-12-18', '13:00']);
  assert.equal(jobs[0].url, 'https://www.cut.ac.cy/hr/jobs/article?contentId=659790');
  assert.equal(jobs[1].deadline, '2027-03-03');
  assert.match(jobs[1].url, /660010\.pdf$/);
});

test('ΚΥΠΕ: vacancies are kept, tenders are not', () => {
  const html = `<p>15/10/2026 - Διαγωνισμός για την παροχή υπηρεσιών</p><ul><li>Προκηρύσσει ανοικτό διαγωνισμό.</li></ul>
    <p>12/06/2026 - <strong>Προκήρυξη δύο (2) θέσεων Βοηθών Γραμματειακών Λειτουργών</strong></p>
    <ul><li>Αιτήσεις θα γίνονται δεκτές έως την Παρασκευή, 10 Ιουλίου 2026 και ώρα 13:00.
      <ul><li><a href="https://cna.org.cy/files/vacancy.pdf">Προκήρυξη</a></li></ul></li></ul>`;
  const jobs = cna.parse(html, 'https://cna.org.cy/prokhrykseis');
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].deadline, jobs[0].deadlineTime, jobs[0].published], ['2026-07-10', '13:00', '2026-06-12']);
  assert.equal(jobs[0].url, 'https://cna.org.cy/files/vacancy.pdf');
});

test('ΑΨΑ: an extension line gives the deadline; the pager does not leak one', () => {
  const entry = (date, title, extra) => `<div class="blog-row-articles"><div class="date"><h6 class="date">${date}</h6></div>
    <div class="title"><h3><a href="/careers/x">${title}</a></h3></div>${extra}</div>`;
  const html = entry('10 Αυγούστου 2026', 'Προκήρυξη για την πλήρωση θέσης Μηχανικού', '<p>ΠΑΡΑΤΑΣΗ ΠΡΟΚΗΡΥΞΗΣ ΕΩΣ ΤΙΣ 14 ΣΕΠΤΕΜΒΡΙΟΥ 2026 3:00μ.μ.</p>') +
    entry('17 Φεβρουαρίου 2025', 'Προκήρυξη θέσης Τεχνικού', '<p>Γίνονται δεκτές αιτήσεις.</p> Σελίδα 1 από 2 11/12/2026 10:01');
  const jobs = dsa.parse(html, 'https://dsa.cy/careers');
  assert.equal(jobs[0].deadline, '2026-09-14');
  assert.equal(jobs[0].deadlineTime, '15:00');
  assert.equal(jobs[1].deadline, null);
});

test('gov.cy announcements: calls for staff pass, tenders and result tables do not', () => {
  assert.equal(isJobTitle('Προκήρυξη Θέσης Επιστημονικού Συνεργάτη στη Μόνιμη Αντιπροσωπεία'), true);
  assert.equal(isJobTitle('ΑΝΑΚΟΙΝΩΣΗ - Πρόσληψη Συμβασιούχων Οπλιτών (ΣΥΟΠ) στην Εθνική Φρουρά'), true);
  assert.equal(isJobTitle('Προκήρυξη Β’ Πλειοδοτικού Διαγωνισμού'), false);
  assert.equal(isJobTitle('Τρίτη σύλληψη σε σχέση με υποθέσεις εμπρησμών'), false);
  assert.equal(isJobTitle('Δημοσίευση Τελικού Πίνακα των υποψηφίων για πρόσληψη ΣΥΟΠ'), false);
  assert.equal(isJobTitle('Διεξαγωγή Ψυχομετρικών Εξετάσεων για πρόσληψη στην Πυροσβεστική'), false);
});
