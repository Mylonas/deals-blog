import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from './psc.mjs';

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

test('"No documents found" is a valid empty result', () => {
  assert.deepEqual(parse(fx('psc-empty.html')), []);
});

test('rows give title, link, deadline and reference', () => {
  const jobs = parse(fx('psc-rows.html'));
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].title, 'Λειτουργός Πληροφορικής');
  assert.equal(jobs[0].url, 'https://www.psc.gov.cy/psc/psc.nsf/All/ABC123?OpenDocument');
  assert.match(jobs[0].deadline, /2027-01-15/);
  assert.match(jobs[0].reference, /5012.*1234/);
});

test('missing table still errors', () => {
  assert.throws(() => parse('<html></html>'), /layout changed/);
});
