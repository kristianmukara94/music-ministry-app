// The Philippine liturgical date and cycles behind the Responsorial Psalm, the psalm citation each date gets, and finding its response in the
// parish's own Lectionary. Synthetic response text only. Run with: node --test shared/psalm-lookup.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMMON_PSALMS, dayCodeOf, observancesOf, ordoDayOf, sundayCycleOf, weekdayCycleOf, dateOfIso } from './liturgical-day.js';
import { parseLectionaryCitation } from './lectionary-citation.js';
import { SEASONS } from './liturgical-season.js';
import { PSALM, withAllReadings } from './daily-readings.js';
import { pickPsalmResponse, psalmKeyOf } from './psalm-lookup.js';

const ordo = JSON.parse(readFileSync(new URL('../src/data/lectionary_ordo.json', import.meta.url), 'utf8'));
const code = (iso) => dayCodeOf(dateOfIso(iso));
const observed = (iso) => observancesOf(iso).map((o) => o.id);

test('the Sunday and weekday cycles turn on the First Sunday of Advent', () => {
  for (const [iso, sunday, weekday] of [['2025-11-30', 'A', 'II'], ['2026-11-28', 'A', 'II'], ['2026-11-29', 'B', 'I'], ['2027-11-27', 'B', 'I'], ['2027-11-28', 'C', 'II']]) {
    assert.deepEqual([sundayCycleOf(dateOfIso(iso)), weekdayCycleOf(dateOfIso(iso))], [sunday, weekday], iso);
  }
});

test('the Philippine solemnities and feasts have their own day, with its own psalm', () => {
  for (const [iso, expected] of [
    ['2027-01-01', '01-01'], ['2027-01-03', 'epiphany'], ['2027-01-17', 'santo-nino'], ['2027-05-09', 'ascension'], ['2027-05-30', 'corpus'],
    ['2027-11-01', '11-01'], ['2027-11-02', '11-02'], ['2026-12-08', '12-08'], ['2026-12-25', '12-25'],
  ]) {
    assert.equal(code(iso), expected, iso);
    assert.ok(ordoDayOf(ordo, iso).citations[PSALM], `${iso} has a psalm`);
  }
});

test('Simbang Gabi covers 16 to 24 December, and the Philippine memorials keep the weekday readings', () => {
  for (let day = 16; day <= 24; day += 1) assert.ok(observed(`2026-12-${day}`).includes('simbang-gabi'), `December ${day}`);
  assert.deepEqual(observed('2026-12-15'), []);
  assert.deepEqual(observed('2026-12-25'), []);
  assert.deepEqual(observed('2025-04-02'), ['san-pedro-calungsod']);
  assert.deepEqual(observed('2027-09-28'), ['san-lorenzo-ruiz']);
  assert.equal(code('2027-09-28'), 'ot26-2');
  // Holy Week, the Octave of Easter and a Sunday take the memorial's place.
  for (const iso of ['2026-04-02', '2027-04-02', '2025-09-28']) assert.deepEqual(observed(iso), [], iso);
});

test('every date has a psalm citation, and a day the Ordo lacks takes the season\'s common psalm', () => {
  for (let d = new Date(2026, 0, 1); d.getFullYear() < 2030; d.setDate(d.getDate() + 1)) assert.ok(ordoDayOf(ordo, d).citations[PSALM], d.toDateString());
  assert.deepEqual(ordoDayOf({ days: {} }, '2026-12-02').citations, { [PSALM]: COMMON_PSALMS.advent });
  for (const season of SEASONS) assert.ok(parseLectionaryCitation(COMMON_PSALMS[season]), season);
});

const row = (date, response, citation = 'Sample Psalm 1:1-4') => ({ date, citation, response });
const target = { date: '2026-12-06', citation: 'Sample Psalm 1:1–4' };
// "Sample Psalm" is no Bible book, so these keys are the tidied text; a real book name is read as passages.

test('one psalm is one key however it is written', () => {
  assert.equal(psalmKeyOf('Ps 1:1–4'), psalmKeyOf('Psalm 1:1-4'));
  assert.equal(psalmKeyOf('Sample Psalm 1:1–4'), psalmKeyOf('sample psalm 1:1-4'));
  assert.notEqual(psalmKeyOf('Ps 1:1-4'), psalmKeyOf('Ps 1:1-3'));
  assert.equal(psalmKeyOf(''), '');
});

test('the response saved for the same psalm is offered, the same liturgical day first', () => {
  assert.equal(pickPsalmResponse([row('2026-11-10', 'Sample response one.')], target), 'Sample response one.');
  // 10 December 2023 was also the Second Sunday of Advent.
  assert.equal(pickPsalmResponse([row('2026-11-10', 'Sample response one.'), row('2023-12-10', 'Sample response two.')], target), 'Sample response two.');
  assert.equal(pickPsalmResponse([row('2026-11-10', 'Sample response one.'), row('2026-11-11', 'sample  response one.')], target), 'Sample response one.');
});

test('nothing is offered when the saved responses differ, or are for another psalm or this date', () => {
  assert.equal(pickPsalmResponse([row('2026-11-10', 'Sample response one.'), row('2026-11-11', 'Sample response two.')], target), '');
  assert.equal(pickPsalmResponse([row('2026-11-10', 'Sample response one.', 'Sample Psalm 2:1-4')], target), '');
  assert.equal(pickPsalmResponse([row(target.date, 'Sample response one.')], target), '');
  assert.equal(pickPsalmResponse([row('2026-11-10', 'Sample response one.')], { date: target.date, citation: '' }), '');
});

test('auto-fill puts a psalm with only its reference and response in its slot; a reading with no text still waits for it', () => {
  const day = {
    readings: [
      { readingType: PSALM, citation: 'Sample Psalm 1:1–4', congregationResponse: 'Sample psalm response line.', rawText: '' },
      { readingType: 'Gospel', citation: 'Sample Book 1:1-4', rawText: '' },
    ],
  };
  const out = withAllReadings([], '2026-12-06', day);
  assert.deepEqual(out.placed, [PSALM]);
  assert.deepEqual(out.items.map((i) => [i.slot, i.sourceId, i.display]), [['psalm', `2026-12-06|${PSALM}`, undefined]]);
});
