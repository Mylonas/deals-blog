import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickCarried } from './carry.mjs';

const prev = { jobs: [
  { id: 'a', sourceId: 'eoa', deadline: '2026-12-31' },
  { id: 'b', sourceId: 'ok', deadline: '2026-12-31' },
  { id: 'c', sourceId: 'eoa', deadline: '2026-01-01' },
] };
const isLive = (j) => j.deadline > '2026-12-12';

test('source that answers with zero rows and no error keeps its still-open jobs', () => {
  const results = [{ source: { id: 'eoa' }, jobs: [], error: null }, { source: { id: 'ok' }, jobs: [{ id: 'b' }], error: null }];
  const out = pickCarried({ previous: prev, results, freshIds: new Set(['b']), isLive });
  assert.deepEqual(out.map((j) => j.id), ['a']);
  assert.equal(out[0].deadline, '2026-12-31');
  assert.equal(out[0].carriedForward, true);
});

test('errored source is carried; healthy source rows are not duplicated', () => {
  const results = [{ source: { id: 'eoa' }, jobs: [], error: 'x' }, { source: { id: 'ok' }, jobs: [{ id: 'b' }], error: null }];
  assert.deepEqual(pickCarried({ previous: prev, results, freshIds: new Set(['b']), isLive }).map((j) => j.id), ['a']);
});
