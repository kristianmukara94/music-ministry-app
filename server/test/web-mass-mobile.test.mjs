// The phone layer of the Holy Mass editor: drafts, the sync status line, the date strip, moving items, Auto-Fill and Duplicate Previous Mass.
// Run with: node --test server/test/web-mass-mobile.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  autoFillSegments,
  canMoveAcross,
  dateStrip,
  dayBadge,
  draftFromState,
  draftIsCurrent,
  draftPatch,
  monthCells,
  moveEntryAcross,
  moveEntryBy,
  parseDraft,
  planStatus,
  previousMass,
  projectorPreview,
  relativeTime,
  replaceEntry,
  rosarySetFor,
  sheetSongs,
  shiftMonth,
  syncStatus,
} from '../../web/js/mass-mobile-model.js';
import { massRows } from '../../web/js/plan-model.js';
import { MASS_PLAN } from '../../web/js/sample-data.js';
import { slotEntries } from '../../web/js/plan-model.js';

const rows = massRows(MASS_PLAN);
const titles = (segments, id) => slotEntries(segments[id]).map((e) => e.songId ?? e.text);

test('a draft keeps everything Save plan would send, and reads back only for its own plan', () => {
  const state = { segments: { s1: { songId: 'a' } }, notes: { s1: 'capo 2' }, extra: [], meta: {}, contentHubItems: [], appearance: {}, language: 'TL', name: 'Mass', massTime: '8:00 AM', massLanguage: 'Tagalog', dirty: true, saving: false };
  const plan = { id: 'p1', updatedAt: '2026-11-30T01:00:00.000Z' };
  const draft = draftFromState(state, plan, { now: new Date('2026-11-30T02:00:00Z'), pendingPush: true });
  assert.equal(draft.baseUpdatedAt, plan.updatedAt);
  assert.equal(draft.pendingPush, true);
  assert.equal('dirty' in draft.data, false, 'screen-only fields are not stored');
  assert.deepEqual(draftPatch(draft).segments, state.segments);
  // The record is a copy: changing the state afterwards does not change it.
  state.segments.s1.songId = 'z';
  assert.equal(draft.data.segments.s1.songId, 'a');
  assert.ok(parseDraft(JSON.stringify(draft), 'p1'));
  assert.equal(parseDraft(JSON.stringify(draft), 'p2'), null);
  assert.equal(parseDraft('not json', 'p1'), null);
  assert.equal(parseDraft(JSON.stringify({ v: 9, planId: 'p1', data: { segments: {} } }), 'p1'), null);
  assert.equal(parseDraft(JSON.stringify({ v: 1, planId: 'p1', data: {} }), 'p1'), null);
  assert.equal(draftIsCurrent(draft, plan), true);
  assert.equal(draftIsCurrent(draft, { ...plan, updatedAt: '2026-11-30T03:00:00.000Z' }), false);
});

test('the status line names each state in the words the top bar shows', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  assert.equal(syncStatus({ hasPlan: false }).label, '');
  assert.equal(syncStatus({ hasPlan: true, dirty: true, now }).label, 'Saved locally');
  assert.equal(syncStatus({ hasPlan: true, saving: true, dirty: true, now }).label, 'Syncing to Booth…');
  assert.equal(syncStatus({ hasPlan: true, offline: true, pendingPush: true, dirty: true, now }).label, 'Offline — Will sync when online');
  assert.equal(syncStatus({ hasPlan: true, offline: true, dirty: true, now }).label, 'Offline — Saved locally');
  assert.equal(syncStatus({ hasPlan: true, syncedAt: '2026-11-30T11:59:50Z', now }).label, 'Synced · Just now');
  assert.equal(syncStatus({ hasPlan: true, syncedAt: '2026-11-30T11:55:00Z', now }).label, 'Synced · 5 min ago');
  assert.equal(syncStatus({ hasPlan: true, error: 'x', dirty: true, now }).key, 'error');
  // Syncing wins over everything, and offline wins over an old error.
  assert.equal(syncStatus({ hasPlan: true, saving: true, offline: true, pendingPush: true, now }).key, 'syncing');
  assert.equal(relativeTime('2026-11-30T09:00:00Z', now), '3 h ago');
});

test('a plan is Empty, Draft or Synced to Booth', () => {
  assert.equal(planStatus(null), 'empty');
  assert.equal(planStatus({ itemCount: 0, filledSlots: [] }), 'empty');
  assert.equal(planStatus({ itemCount: 4, synced_at: null }), 'draft');
  assert.equal(planStatus({ itemCount: 4, synced_at: '2026-11-30T00:00:00Z' }), 'synced');
});

test('the date strip lists Masses with their status, and Empty Sundays and Holy Days to start from', () => {
  const plans = [
    { id: 'a', name: '1st Advent 8am', liturgical_date: '2026-11-29', massTime: '8:00 AM', itemCount: 5, synced_at: '2026-11-28T00:00:00Z', kind: 'mass' },
    { id: 'b', name: '1st Advent 6am', liturgical_date: '2026-11-29', massTime: '6:00 AM', itemCount: 3, synced_at: null, kind: 'mass' },
    { id: 'c', name: 'Worship night', liturgical_date: '2026-12-04', itemCount: 3, kind: 'pw' },
  ];
  const strip = dateStrip({ today: '2026-11-30', plans, current: plans[0], weeks: 4 });
  assert.deepEqual(strip.slice(0, 2).map((i) => [i.planId, i.status, i.current]), [['b', 'draft', false], ['a', 'synced', true]], 'one day: in time order');
  assert.ok(!strip.some((i) => i.planId === 'c'), 'a Praise & Worship plan is not a Holy Mass');
  const empties = strip.filter((i) => i.status === 'empty').map((i) => i.iso);
  assert.ok(empties.includes('2026-12-06') && empties.includes('2026-12-08'), 'the next Sunday and the Immaculate Conception');
  assert.ok(!empties.includes('2026-12-01'), 'a plain weekday is not offered');
  assert.equal(strip[0].label, 'Sun 29 Nov');
  assert.equal(strip.find((i) => i.iso === '2026-12-06').badge.label, 'Advent');
  assert.equal(strip.find((i) => i.iso === '2026-12-08').badge.label, 'Solemnity');
  assert.equal(dayBadge('2027-06-13').label, 'Ordinary Time');
  assert.equal(dayBadge('2027-02-14').label, 'Lent');
  assert.equal(dayBadge('2027-04-04').season, 'easter');
});

test('the open plan stays on the strip even when its day is long past', () => {
  const old = { id: 'o', name: 'Old', liturgical_date: '2026-01-04', itemCount: 2, kind: 'mass' };
  assert.ok(dateStrip({ today: '2026-11-30', plans: [old], current: old, weeks: 2 }).some((i) => i.planId === 'o'));
  assert.ok(!dateStrip({ today: '2026-11-30', plans: [old], current: null, weeks: 2 }).some((i) => i.planId === 'o'));
});

test('the calendar drawer shows each day with its colour and its best Mass status', () => {
  const plans = [
    { id: 'a', liturgical_date: '2026-12-06', itemCount: 2, synced_at: null, kind: 'mass' },
    { id: 'b', liturgical_date: '2026-12-06', itemCount: 2, synced_at: 'x', kind: 'mass' },
  ];
  const cells = monthCells(2026, 11, plans).flat();
  const sunday = cells.find((c) => c.iso === '2026-12-06');
  assert.deepEqual([sunday.count, sunday.status, sunday.color, sunday.inMonth, sunday.planId], [2, 'synced', 'violet', true, null]);
  assert.equal(cells.find((c) => c.iso === '2026-11-29').inMonth, false);
  assert.deepEqual(shiftMonth({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 0 }, -1), { year: 2025, month: 11 });
});

test('moving an item inside a slot, to another slot, and replacing it', () => {
  const segments = { s1: { songId: 'a', more: [{ songId: 'b', key: 's1.2' }, { songId: 'c', key: 's1.3' }] }, s17: { songId: 'z' } };
  assert.deepEqual(titles(moveEntryBy(segments, 's1', 0, 1), 's1'), ['b', 'a', 'c']);
  assert.deepEqual(titles(moveEntryBy(segments, 's1', 2, -1), 's1'), ['a', 'c', 'b']);
  assert.equal(moveEntryBy(segments, 's1', 0, -1), segments, 'off the top: nothing changes');
  assert.equal(moveEntryBy(segments, 's1', 2, 1), segments, 'off the bottom: nothing changes');
  const across = moveEntryAcross(segments, 's1', 1, 's17', 0);
  assert.deepEqual(titles(across, 's1'), ['a', 'c']);
  assert.deepEqual(titles(across, 's17'), ['b', 'z']);
  assert.equal(slotEntries(across.s17)[0].key, undefined, 'the old key is left behind');
  assert.deepEqual(titles(moveEntryAcross(segments, 's1', 0, 's17'), 's17'), ['z', 'a'], 'no index: the end');
  assert.deepEqual(titles(moveEntryAcross(segments, 's1', 0, 's1', 2), 's1'), ['b', 'c', 'a'], 'same slot: a reorder');
  assert.deepEqual(titles(replaceEntry(segments, 's1', 1, { songId: 'q' }), 's1'), ['a', 'q', 'c']);
  assert.deepEqual(titles(replaceEntry(segments, 's17', 0, { songId: 'q' }), 's17'), ['q']);
  assert.deepEqual(titles(replaceEntry({}, 's5', 0, { songId: 'q' }), 's5'), ['q'], 'an empty slot just takes it');
});

test("a day's reading is not moved to another slot, but may be reordered in its own", () => {
  const reading = { text: 'First Reading', contentType: 'scripture' };
  const segments = { s20: { ...reading }, s1: { songId: 'a' } };
  assert.equal(canMoveAcross(reading), false);
  assert.equal(moveEntryAcross(segments, 's20', 0, 's1'), segments);
  assert.equal(canMoveAcross({ songId: 'a' }), true);
});

test('Auto-Fill puts the day in its readings and the standard spoken parts, and leaves a filled or sung slot alone', () => {
  const sunday = '2026-12-06';
  const { segments, filled } = autoFillSegments({ segments: { s16: { songId: 'comm' }, s19: { text: 'Our own collect', contentType: 'prayer' } }, rows, date: sunday });
  const slotOf = (id) => rows.find((r) => r.id === id)?.massSlotId;
  assert.ok(filled.length > 4);
  for (const id of ['s20', 's22']) assert.ok(slotEntries(segments[id]).length, `reading in ${id}`);
  assert.equal(slotEntries(segments.s2)[0]?.text, 'I Confess (Confiteor)');
  assert.equal(slotEntries(segments.s24)[0]?.text, 'Nicene Creed', 'the Sunday Creed');
  assert.equal(slotEntries(segments.s19)[0]?.text, 'Our own collect', 'a filled slot is kept');
  assert.equal(slotEntries(segments.s1).length, 0, 'a hymn slot is left for the planner');
  assert.equal(slotEntries(segments.s3).length, 0);
  assert.equal(slotEntries(segments.s23).length, 0, 'the optional Homily is not filled');
  assert.ok(!filled.some((id) => slotOf(id) === 'homily'));
  // A weekday has no Creed (it is a Sunday and solemnity part).
  const weekday = autoFillSegments({ rows, date: '2026-12-02' });
  assert.equal(slotEntries(weekday.segments.s24).length, 0);
});

test('Duplicate Previous Mass picks the latest earlier Mass that has something in it', () => {
  const plan = { id: 'now', date: '2026-12-06', massTime: '8:00 AM' };
  const plans = [
    { id: 'old', liturgical_date: '2026-11-22', itemCount: 6, kind: 'mass' },
    { id: 'empty', liturgical_date: '2026-11-29', itemCount: 0, kind: 'mass' },
    { id: 'six', liturgical_date: '2026-11-29', itemCount: 4, massTime: '6:00 AM', kind: 'mass' },
    { id: 'eight', liturgical_date: '2026-11-29', itemCount: 4, massTime: '8:00 AM', kind: 'mass' },
    { id: 'later', liturgical_date: '2026-12-13', itemCount: 4, kind: 'mass' },
    { id: 'pw', liturgical_date: '2026-12-01', itemCount: 4, kind: 'pw' },
  ];
  assert.equal(previousMass(plans, plan).id, 'eight');
  assert.equal(previousMass(plans, { ...plan, massTime: '' }).id, 'six');
  assert.equal(previousMass([plans[3]], { id: 'x', date: '2026-01-01' }), null);
});

test('the sheet filters hymns by language and search, the slot category first, and never reaches for the words', () => {
  const songs = [
    { id: '1', title: 'Pag-ibig ng Diyos', category: 'Communion Procession', language: 'Tagalog' },
    { id: '2', title: 'Be Not Afraid', category: 'Entrance Procession', language: 'English' },
    { id: '3', title: 'Ang Ginoo', category: 'Entrance Procession', language: 'Cebuano' },
    { id: '4', title: 'Gone', category: 'Recessional', language: 'English', removed: true },
  ];
  assert.deepEqual(sheetSongs(songs).map((s) => s.id), ['1', '2', '3']);
  assert.deepEqual(sheetSongs(songs, { language: 'English' }).map((s) => s.id), ['2']);
  assert.deepEqual(sheetSongs(songs, { query: 'ceb' }).map((s) => s.id), ['3']);
  assert.deepEqual(sheetSongs(songs, { category: 'Entrance Procession' }).map((s) => s.id), ['2', '3', '1']);
  const preview = projectorPreview({ kind: 'song', title: 'Be Not Afraid', category: 'Entrance Procession', language: 'English', key: 'D' });
  assert.equal(preview.foot, 'EN · Key D');
  assert.equal(preview.body, '', 'no lyrics on the website');
  assert.equal(projectorPreview({ kind: 'custom', title: 'Welcome', text: 'Good morning' }).body, 'Good morning');
  assert.equal(projectorPreview(null), null);
  assert.equal(rosarySetFor('2026-12-06').id, 'glorious');
  assert.equal(rosarySetFor('2026-12-05').id, 'joyful');
});
