// Synthetic plans only. Run with: node --test shared/planner-prep.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicatePlans, massBadgeLabel, needsHolyMass, readingsDateOf, requiredDateOf, simbangGabiDay, unplannedHolyDays, vigilOf } from './planner-prep.js';

test('Sundays and solemnities with no plan are listed, earliest first, from today on', () => {
  assert.deepEqual(unplannedHolyDays(2026, 11, []), ['2026-12-06', '2026-12-08', '2026-12-13', '2026-12-20', '2026-12-25', '2026-12-27']);
  assert.deepEqual(unplannedHolyDays(2026, 11, [{ liturgicalDate: '2026-12-13' }], '2026-12-08'), ['2026-12-08', '2026-12-20', '2026-12-25', '2026-12-27']);
  assert.equal(needsHolyMass('2026-12-07'), false);
});

test('Simbang Gabi counts December 16 to 24, and vigils are December 24 and Saturdays', () => {
  assert.deepEqual(['2026-12-15', '2026-12-16', '2026-12-24', '2026-12-25'].map(simbangGabiDay), [null, 1, 9, null]);
  assert.equal(vigilOf('2026-12-24'), 'christmas');
  assert.equal(vigilOf('2026-12-05'), 'saturday');
  assert.equal(vigilOf('2026-12-07'), null);
  assert.equal(vigilOf('2026-04-04'), null, 'Holy Saturday is the Easter Vigil itself');
});

test('a badge names the time and language, and numbers untimed plans that share a title', () => {
  const holy = (code, n) => `Holy Mass${n ? ` #${n}` : ''} (${code})`;
  const plan = { id: 1, name: 'Sample Plan', liturgicalDate: '2026-12-01', language: 'EN' };
  const twin = { ...plan, id: 2, name: ' sample  plan ' };
  const other = { ...plan, id: 3, name: 'Sample Wedding' };
  assert.equal(massBadgeLabel({ ...plan, massTime: '6:00 AM', massLanguage: 'Cebuano' }, [plan, twin], holy), '6:00 AM · CEB');
  assert.equal(massBadgeLabel(plan, [plan], holy), 'Holy Mass (EN)');
  assert.deepEqual([plan, twin].map((p) => massBadgeLabel(p, [plan, twin], holy)), ['Holy Mass #1 (EN)', 'Holy Mass #2 (EN)']);
  assert.equal(massBadgeLabel(plan, [plan, other], holy), 'Sample Plan');
  assert.equal(massBadgeLabel({ ...plan, massLanguage: 'Tagalog' }, [plan, other], holy), 'Holy Mass (TL)');
  assert.equal(massBadgeLabel(plan, [plan, { ...twin, massTime: '6:00 AM' }, other], holy), 'Sample Plan');
});

test('a vigil plan holding the next day\'s readings keeps taking them; every other plan takes its own date', () => {
  const reading = (date) => ({ module: 'lectionary', sourceId: `${date}|Gospel` });
  assert.equal(readingsDateOf('2026-12-05', [reading('2026-12-06')]), '2026-12-06');
  assert.equal(readingsDateOf('2026-12-24', [reading('2026-12-25')]), '2026-12-25');
  assert.equal(readingsDateOf('2026-10-31', [reading('2026-11-01')]), '2026-11-01');
  assert.equal(readingsDateOf('2026-12-05', []), '2026-12-05');
  assert.equal(readingsDateOf('2026-12-05', [reading('2026-11-29')]), '2026-12-05', 'copied from last week');
  assert.equal(readingsDateOf('2026-12-07', [reading('2026-12-08')]), '2026-12-07', 'not a vigil day');
});

test('a vigil day plan with a Second Reading is counted against the next day', () => {
  assert.equal(requiredDateOf('2026-12-05', ['second-reading']), '2026-12-06');
  assert.equal(requiredDateOf('2026-12-05', ['gospel']), '2026-12-05');
  assert.equal(requiredDateOf('2026-12-07', ['second-reading']), '2026-12-07');
});

test('empty and identical plans of one Holy Mass are flagged; different ones and the one in Go Live are kept', () => {
  const item = (sourceId) => ({ block: 'word', slot: null, module: 'custom', sourceId });
  const plan = (id, items, extra = {}) => ({ id, name: 'Sample Plan', liturgicalDate: '2026-12-01', language: 'EN', items, ...extra });
  const ids = (plans, held) => findDuplicatePlans(plans, held).map((d) => d.plan.id).sort();
  assert.deepEqual(ids([plan(1, []), plan(2, [item('a')]), plan(3, [item('a')]), plan(4, [item('b')])]), [1, 3]);
  assert.deepEqual(ids([plan(1, []), plan(2, [])]), [2], 'one of two empty plans stays');
  assert.deepEqual(ids([plan(1, []), plan(2, [])], [2]), [1]);
  assert.deepEqual(ids([plan(1, []), plan(2, [item('a')])], [1]), []);
  assert.deepEqual(ids([plan(1, [], { name: 'Sample Wedding' }), plan(2, [])]), []);
  assert.deepEqual(ids([plan(1, [], { massTime: '6:00 AM' }), plan(2, [], { massTime: '8:00 AM' })]), []);
  assert.deepEqual(ids([plan(1, []), plan(2, [], { liturgicalDate: '2026-12-02' })]), []);
});
