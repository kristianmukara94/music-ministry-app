// Synthetic plans only. Run with: node --test shared/planner-prep.test.js
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicatePlans, massBadgeLabel, needsHolyMass, readingsDateOf, requiredDateOf, simbangGabiDay, unplannedHolyDays, vigilOf, timePresetsFor, findUntimedTwin, hasPlanTag, isSimbangGabiWindow, simbangNovenaOf, simbangTakesNextDay, timeExampleFor, togglePlanTag, lastSundayPlan, reusableSlots } from './planner-prep.js';
import { PLANNER_LANGS, plannerT } from './planner-i18n.js';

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

test('a Sunday evening Misa de Gallo holding the readings of Monday is counted against Monday', () => {
  const plan = { name: 'Sample · Simbang Gabi · Day 6', massTime: '6:00 PM' };
  assert.equal(requiredDateOf('2026-12-20', ['gospel'], plan), '2026-12-21');
  assert.equal(requiredDateOf('2026-12-20', ['gospel', 'second-reading'], plan), '2026-12-20');
  assert.equal(requiredDateOf('2026-12-20', ['gospel'], { ...plan, name: 'Sample' }), '2026-12-20');
  assert.equal(requiredDateOf('2026-12-20', ['gospel'], { ...plan, massTime: '6:00 AM' }), '2026-12-20');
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

test('one-tap times follow the date, with Simbang Gabi (December 15 to 24) ahead of the weekday', () => {
  assert.deepEqual(timePresetsFor('2026-12-08'), ['6:00 AM', '7:30 AM', '12:15 PM', '6:00 PM']);
  assert.deepEqual(timePresetsFor('2026-12-12'), ['6:00 AM', '8:00 AM', '5:00 PM', '6:00 PM']);
  assert.deepEqual(timePresetsFor('2026-12-06'), ['6:00 AM', '8:00 AM', '9:30 AM', '5:00 PM', '6:30 PM']);
  for (const iso of ['2026-12-15', '2026-12-20', '2026-12-24']) assert.deepEqual(timePresetsFor(iso), ['4:30 AM', '5:00 AM', '5:30 AM', '6:00 PM', '8:00 PM'], iso);
  assert.deepEqual(timePresetsFor('2026-12-25'), timePresetsFor('2026-12-08'));
});

test('an untimed Holy Mass with the same title and language is a likely duplicate', () => {
  const day = [{ id: 1, name: 'Sample  Title', massTime: '', massLanguage: 'English' }, { id: 2, name: 'Other', massTime: '6:00 AM', massLanguage: '' }];
  assert.equal(findUntimedTwin(day, { name: 'sample title', massTime: '', massLanguage: 'en' })?.id, 1);
  assert.equal(findUntimedTwin(day, { name: 'Sample Title', massTime: '', massLanguage: 'Latin' }), null);
  assert.equal(findUntimedTwin(day, { name: 'Sample Title', massTime: '8:00 AM', massLanguage: 'English' }), null);
  assert.equal(findUntimedTwin(day, { name: 'Other', massTime: '', massLanguage: '' }), null);
});

test('the Simbang Gabi window runs December 15 to 24, and December 15 is Day 1 anticipated', () => {
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-24', '2026-12-25'];
  assert.deepEqual(days.map(isSimbangGabiWindow), [false, true, true, true, false]);
  assert.deepEqual(days.map(simbangNovenaOf), [null, { day: 1, anticipated: true }, { day: 1, anticipated: false }, { day: 9, anticipated: false }, null]);
});

test('an evening Holy Mass on December 16 to 23 is the next novena day, anticipated', () => {
  assert.deepEqual(simbangNovenaOf('2026-12-16', '6:00 PM'), { day: 2, anticipated: true });
  assert.deepEqual(simbangNovenaOf('2026-12-16', '5:00 PM'), { day: 2, anticipated: true });
  assert.deepEqual(simbangNovenaOf('2026-12-16', '4:30 AM'), { day: 1, anticipated: false });
  assert.deepEqual(simbangNovenaOf('2026-12-23', '8:00 PM'), { day: 9, anticipated: true });
  assert.deepEqual(simbangNovenaOf('2026-12-15', '6:00 PM'), { day: 1, anticipated: true });
  assert.deepEqual(simbangNovenaOf('2026-12-24', '8:00 PM'), { day: 9, anticipated: false });
});

test('an evening Misa de Gallo on December 15 to 23 takes the next day\'s readings and keeps them', () => {
  assert.ok(simbangTakesNextDay('2026-12-15', '6:00 PM'));
  assert.ok(simbangTakesNextDay('2026-12-23', '5:00 PM'));
  assert.equal(simbangTakesNextDay('2026-12-15', '4:30 AM'), false);
  assert.equal(simbangTakesNextDay('2026-12-16', ''), false);
  assert.equal(simbangTakesNextDay('2026-12-14', '6:00 PM'), false);
  assert.equal(simbangTakesNextDay('2026-12-24', '8:00 PM'), false);
  const reading = (date) => ({ module: 'lectionary', sourceId: `${date}|Gospel` });
  assert.equal(readingsDateOf('2026-12-16', [reading('2026-12-17')]), '2026-12-17');
  assert.equal(readingsDateOf('2026-12-23', [reading('2026-12-24')]), '2026-12-24');
  assert.equal(readingsDateOf('2026-12-16', [reading('2026-12-16')]), '2026-12-16');
  assert.equal(readingsDateOf('2026-12-14', [reading('2026-12-15')]), '2026-12-14');
});

test('the Holy Mass time example follows the date', () => {
  assert.equal(timeExampleFor('2026-12-18'), '4:30 AM, 5:30 AM, 6:00 PM');
  assert.equal(timeExampleFor('2026-11-22'), '6:00 AM, 8:00 AM, 9:30 AM');
  for (const iso of ['2026-12-18', '2026-11-21', '2026-11-22', '2026-11-24']) {
    for (const time of timeExampleFor(iso).split(', ')) assert.ok(timePresetsFor(iso).includes(time), `${iso} ${time}`);
  }
});

test('the Misa de Gallo chip tags a plan name once, takes it off again, and keeps the name within 120 characters', () => {
  const tag = 'Simbang Gabi · Day 3';
  const tagged = togglePlanTag('Sample Title', tag);
  assert.equal(tagged, 'Sample Title · Simbang Gabi · Day 3');
  assert.ok(hasPlanTag(tagged, tag));
  assert.equal(togglePlanTag(tagged, tag), 'Sample Title');
  assert.equal(togglePlanTag('', tag), tag);
  assert.equal(togglePlanTag(tag, tag), '');
  const long = togglePlanTag('x'.repeat(120), tag);
  assert.equal(long.length, 120);
  assert.ok(long.endsWith(tag));
});

test('Create a plan keeps Simbang Gabi times out of the weekly schedule, fills the Gloria, and its words are in all three languages', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const cal = read('src/planner/PlannerCalendarView.tsx');
  assert.match(cal, /const offerRemember = weekly && !isSimbangGabiWindow\(iso\);/);
  assert.match(cal, /kind === 'mass' && offerRemember && remember && canRemember/);
  assert.match(cal, /\{offerRemember && \(/);
  assert.match(read('src/planner/MassPlanner.tsx'), /placeInSlot\(fills, 'gloria', \{ module: 'mass_order'/);
  for (const lang of PLANNER_LANGS) {
    // requiredDateOf knows a tagged plan by this prefix.
    assert.ok(plannerT(lang, 'calSimbang').startsWith('Simbang Gabi · '), lang);
    for (const key of ['massTimeExample', 'simbangBadge', 'simbangBadgeAnticipated', 'simbangChip', 'simbangChipHint', 'createMassSimbangSub']) {
      assert.notEqual(plannerT(lang, key), key, `${lang}.${key}`);
    }
  }
});

test('responses are reused from the Sunday before, in the same language, preferring the same time', () => {
  const plan = (id, extra = {}) => ({ id, liturgicalDate: '2026-11-29', language: 'CEB', massTime: '6:00 AM', massLanguage: 'Cebuano', filledSlots: ['kyrie'], ...extra });
  const plans = [plan(1), plan(2, { massTime: '8:00 AM', filledSlots: ['kyrie', 'sanctus'] }), plan(3, { massLanguage: 'English', language: 'EN' })];
  const pick = (schedule, iso = '2026-12-06') => lastSundayPlan(plans, iso, schedule)?.id ?? null;
  assert.equal(pick({ massTime: '06:00', massLanguage: 'cebuano' }), 1);
  assert.equal(pick({ massTime: '5:00 PM', massLanguage: 'Cebuano' }), 2);
  assert.equal(pick({ massTime: '6:00 AM', massLanguage: 'English' }), 3);
  assert.equal(pick({ massTime: '6:00 AM', massLanguage: 'Latin' }), null);
  assert.equal(pick({ massTime: '6:00 AM', massLanguage: '' }), 3);
  assert.equal(pick({ massLanguage: 'Cebuano' }, '2026-12-07'), null);
  assert.equal(lastSundayPlan([plan(4, { filledSlots: ['gospel', 'entrance'] })], '2026-12-06', { massLanguage: 'Cebuano' }), null);
  assert.equal(lastSundayPlan([plan(5, { massLanguage: '' })], '2026-12-06', { massLanguage: 'Cebuano' })?.id, 5);
});

test('the Gloria is not carried into Advent unless Simbang Gabi sings it', () => {
  assert.ok(!reusableSlots('2026-12-06').includes('gloria'));
  assert.ok(reusableSlots('2026-12-20', true).includes('gloria'));
  assert.ok(!reusableSlots('2027-02-21').includes('gloria'));
  assert.ok(reusableSlots('2026-11-22').includes('gloria'));
  for (const slot of ['psalm', 'gospel', 'gospel-acclamation', 'entrance']) assert.ok(!reusableSlots('2026-11-22').includes(slot), slot);
});

test('Create a plan wires the season pill, taken times, saved-slot removal and reuse', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const cal = read('src/planner/PlannerCalendarView.tsx');
  assert.match(cal, /data-season-badge/);
  assert.match(cal, /\$\{COLOR_PILL\[color\]\}/);
  assert.match(cal, /onClick=\{\(\) => void create\('mass', true\)\}/);
  assert.match(read('src/planner/PlannerView.tsx'), /if \(!stay\) await openPlan/);
  for (const lang of PLANNER_LANGS) for (const key of ['createMassReuseSub', 'createMassSimbangReuseSub', 'createAnother', 'createdAnother']) assert.notEqual(plannerT(lang, key), key, lang + '.' + key);
  assert.match(cal, /taken=\{\(time\) => timeConflictOf\(dayPlans, iso, time\) !== null\}/);
  assert.match(cal, /onClick=\{\(\) => forgetSlot\(slot\.massTime, label\)\}/);
  assert.match(cal, /data-reuse-responses checked=\{reuse\}/);
  assert.match(read('src/planner/PlannerView.tsx'), /reuseResponses\(created\.id, reuseFrom, reusableSlots\(readingsDate, gloria\)\)/);
});
