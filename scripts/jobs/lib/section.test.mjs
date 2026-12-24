import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionFor, jobId } from './section.mjs';
import { scaleFromText } from './pdf.mjs';

const page = `<div id="collapse1" class="c"><div><p>PayScale: A5/A7+4</p></div><p>Application deadline: Friday, 8 January 2027</p></div>
<div id="collapse2"><div>Scale A13/A15</div> should reach the Institute by Monday, 31 August 2026</div>`;

test('a fragment URL reads only its own accordion section', () => {
  const second = sectionFor(page, 'https://x.cy/v#collapse2');
  assert.ok(second.includes('31 August 2026'));
  assert.ok(!second.includes('2027') && !second.includes('A5'));
  const first = sectionFor(page, 'https://x.cy/v#collapse1');
  assert.ok(first.includes('8 January 2027') && !first.includes('August'));
  assert.equal(scaleFromText(first.replace(/<[^>]+>/g, ' ')), 'A5–A7');
  assert.equal(sectionFor(page, 'https://x.cy/v'), page);
});

test('a reused anchor does not inherit the previous posting id', () => {
  const url = 'https://x.cy/v#collapse1';
  assert.notEqual(jobId('cing', url, 'POST-DOCTORAL FELLOW'), jobId('cing', url, 'EXECUTIVE SECRETARY'));
});
