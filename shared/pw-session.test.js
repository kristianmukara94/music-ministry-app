// Create a plan for Praise & Worship. Run with: node --test shared/pw-session.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLANNER_LANGS, plannerT } from './planner-i18n.js';
import { PW_LANGUAGES, PW_NAME_PRESETS, matchesPresetName, previousPwSession, previousPwSessions, sessionSchedule, songLanguageOfSession, withoutCopySuffix } from './pw-session.js';
import { scheduleLabel } from './mass-schedule.js';

const session = (id, liturgicalDate, segmentCount = 12) => ({ id, liturgicalDate, segmentCount });

test('the previous session is the latest on or before the day, the newest made on a tie, and never a later or empty one', () => {
  const list = [session(1, '2026-12-01'), session(2, '2026-12-04'), session(3, '2026-12-04'), session(4, '2026-12-11'), session(5, '2026-12-07', 0)];
  assert.equal(previousPwSession(list, '2026-12-08').id, 3);
  assert.equal(previousPwSession(list, '2026-12-11').id, 4);
  assert.equal(previousPwSession(list, '2026-11-30'), null);
  assert.equal(previousPwSession([], '2026-12-08'), null);
});

test('every earlier session can be copied from, latest first, and its name is shown without (Copy) tags', () => {
  const list = [session(1, '2026-12-01'), session(2, '2026-12-04'), session(3, '2026-12-04'), session(4, '2026-12-11'), session(5, '2026-12-07', 0)];
  assert.deepEqual(previousPwSessions(list, '2026-12-08').map((s) => s.id), [3, 2, 1]);
  assert.equal(withoutCopySuffix('Youth Night (Copy) (Copy)'), 'Youth Night');
  assert.equal(withoutCopySuffix('Copy (Copy) night'), 'Copy (Copy) night');
  assert.equal(withoutCopySuffix('(Copy)'), '(Copy)');
});

test('a preset is lit only when the plan name is its name', () => {
  assert.equal(matchesPresetName(' praise & WORSHIP ', 'Praise & Worship'), true);
  assert.equal(matchesPresetName('Friday Praise & Worship', 'Praise & Worship'), false);
  assert.equal(matchesPresetName('Praise & Worship Night', 'Praise & Worship'), false);
});

test('a session shows its time and language, and its Library opens on that language', () => {
  const made = { id: 1, sessionTime: '7:00 PM', sessionLanguage: 'Tagalog' };
  assert.equal(scheduleLabel(sessionSchedule(made), { short: true }), '7:00 PM · TL');
  assert.equal(scheduleLabel(sessionSchedule({}), { short: true }), '');
  assert.deepEqual(PW_LANGUAGES.map((l) => songLanguageOfSession({ sessionLanguage: l })), ['EN', 'TL', 'CEB']);
  assert.equal(songLanguageOfSession({ sessionLanguage: '' }), '');
});

test('the Create a plan dialog offers the presets, time, copy and Create & Add Another, in all three languages', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const cal = read('src/planner/PlannerCalendarView.tsx');
  assert.match(cal, /data-pw-preset=\{id\}/);
  assert.match(cal, /presets=\{PW_TIME_PRESETS\}/);
  assert.match(cal, /data-copy-lineup checked=\{copyLineup\}/);
  assert.match(cal, /onClick=\{\(\) => void create\('pw', true\)\}/);
  assert.match(cal, /suggestedName=\{kind === 'pw' \? t\('pwSessionName'/);
  assert.match(read('src/planner/PlannerView.tsx'), /copyFrom: reuseFrom/);
  assert.match(read('src/praise-worship/Library.tsx'), /initial: \{ language: sessionSongLanguage \}/);
  const keys = ['pwTime', 'pwLanguageHint', 'pwSessionName', 'pwPresets', 'pwCopyLineup', 'pwCopyLineupHint', 'pwCopyFrom', 'pwCopyLineupInto', 'pwCreateCopySub', 'pwCreatedAnother', ...PW_NAME_PRESETS.map((id) => `pwPreset_${id}`)];
  for (const lang of PLANNER_LANGS) for (const key of keys) assert.notEqual(plannerT(lang, key), key, `${lang}.${key}`);
  assert.equal(plannerT('en', 'pwSessionName', { day: 'Friday', kind: plannerT('en', 'pwPreset_praise') }), 'Friday Praise & Worship');
});
