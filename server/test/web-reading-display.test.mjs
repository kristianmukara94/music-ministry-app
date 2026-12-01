// How a Holy Mass reading is shown, in the web planner: the shared rules copied byte for byte, the reference only by default, Show Full Text
// with quick ranges and Start / End verse, and the choice saved on the plan and read back. Synthetic references only, no reading text.
// Run with: node --test server/test/web-reading-display.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const load = (...rel) => import(pathToFileURL(path.join(root, ...rel)).href);

const model = await load('web', 'js', 'plan-model.js');
const sample = await load('web', 'js', 'sample-data.js');
const workspace = await load('web', 'js', 'mass-workspace.js');
const mobile = await load('web', 'js', 'mass-mobile-model.js');
const server = await load('server', 'lib', 'plan-sync.js');
const bgUi = await load('web', 'js', 'card-background-ui.js');

const ROWS = model.massRows(sample.MASS_PLAN);
const GOSPEL_ROW = ROWS.find((r) => r.slot === 22);
const CITATION = 'Sample Book 1:1-6';
const gospel = (extra = {}) => ({ text: 'Gospel', contentType: 'scripture', ...extra });

test('the web uses the laptop\'s rules: reading-display.js is a byte-for-byte copy of shared/reading-display.js', () => {
  const shared = fs.readFileSync(path.join(root, 'shared', 'reading-display.js'));
  const web = fs.readFileSync(path.join(root, 'web', 'js', 'reading-display.js'));
  assert.ok(shared.equals(web), 'copy shared/reading-display.js to web/js/reading-display.js');
});

test('a reading added to a plan is saved as the reference only, and says so', () => {
  const items = model.massToItems({ segments: { [GOSPEL_ROW.id]: gospel() }, notes: {}, extra: [] }, ROWS);
  const item = items.find((i) => i.slot === 22);
  assert.equal(item.kind, 'reading');
  assert.equal(item.displayMode, 'reference');
  assert.equal('verseRange' in item, false);
  assert.deepEqual(server.checkItems(items, new Set()).find((i) => i.slot === 22).displayMode, 'reference', 'the website takes it');
});

test('Show Full Text with verses 2–4 is saved on the plan and read back into the editor', () => {
  let segments = { [GOSPEL_ROW.id]: gospel() };
  segments = model.withEntryDisplay(segments, GOSPEL_ROW.id, 0, { displayMode: 'fullText', verseRange: { start: 2, end: 4 } });
  const items = model.massToItems({ segments, notes: {}, extra: [] }, ROWS);
  const item = items.find((i) => i.slot === 22);
  assert.deepEqual([item.displayMode, item.verseRange], ['fullText', { start: 2, end: 4 }]);
  assert.deepEqual(server.checkItems(items, new Set()).find((i) => i.slot === 22).verseRange, { start: 2, end: 4 });

  const back = model.massFromItems(JSON.parse(JSON.stringify(items)), ROWS);
  const [entry] = model.describeEntries(back.segments[GOSPEL_ROW.id], []);
  assert.deepEqual(entry.display, { displayMode: 'fullText', verseRange: { start: 2, end: 4 } });
  // Turning it off again keeps no range.
  const off = model.withEntryDisplay(back.segments, GOSPEL_ROW.id, 0, { displayMode: 'reference' });
  assert.deepEqual(model.describeEntries(off[GOSPEL_ROW.id], [])[0].display, { displayMode: 'reference' });
});

test('a plan item from before the choice reads as the reference only', () => {
  const back = model.massFromItems([{ key: 's22', group: 'word', order: 1, kind: 'reading', text: 'Gospel', slot: 22 }], ROWS);
  assert.deepEqual(model.describeEntries(back.segments[GOSPEL_ROW.id], [])[0].display, { displayMode: 'reference' });
});

test('an entry that is not one of the day\'s readings takes no choice', () => {
  const segments = { [GOSPEL_ROW.id]: { text: 'Sample note' } };
  assert.deepEqual(model.withEntryDisplay(segments, GOSPEL_ROW.id, 0, { displayMode: 'fullText' }), { ...segments, [GOSPEL_ROW.id]: { text: 'Sample note' } });
  const item = model.massToItems({ segments, notes: {}, extra: [] }, ROWS).find((i) => i.slot === 22);
  assert.equal('displayMode' in item, false);
});

test('the controls: the switch, then the quick ranges from the citation and Start / End verse', () => {
  const entry = { index: 0, title: 'Gospel', display: { displayMode: 'reference' } };
  const off = workspace.readingDisplayHtml(entry, 'r22', true, { citation: CITATION, label: 'Holy Gospel' });
  assert.match(off, /role="switch" aria-checked="false"/);
  assert.match(off, /Reference only/);
  assert.doesNotMatch(off, /data-reading-range/);

  const on = workspace.readingDisplayHtml({ ...entry, display: { displayMode: 'fullText', verseRange: { start: 2, end: 4 } } }, 'r22', true, { citation: CITATION, label: 'Holy Gospel' });
  assert.deepEqual([...on.matchAll(/data-reading-range="([^"]+)"/g)].map((m) => m[1]), ['all', '1-2', '1-3', '2-4']);
  assert.match(on, /aria-pressed="true" data-reading-range="2-4"/);
  assert.match(on, /data-role="reading-start"[^>]*value="2"/);
  assert.match(on, /data-role="reading-end"[^>]*value="4"/);
  assert.match(on, /min="1" max="6"/);
  assert.match(on, /Verses 2–4/);
  // View only: every control is locked.
  const locked = workspace.readingDisplayHtml(entry, 'r22', false, { citation: CITATION });
  assert.match(locked, /data-reading-full[^>]* disabled/);
});

test('what each control asks for, clamped into the citation\'s verses and never reversed', () => {
  const ref = { display: { displayMode: 'reference' } };
  const full = (verseRange) => ({ display: { displayMode: 'fullText', ...(verseRange ? { verseRange } : {}) } });
  assert.deepEqual(workspace.readingDisplayFrom({ full: true }, ref, CITATION), { displayMode: 'fullText' });
  assert.deepEqual(workspace.readingDisplayFrom({ full: true }, full({ start: 2, end: 4 }), CITATION), { displayMode: 'reference' });
  assert.deepEqual(workspace.readingDisplayFrom({ range: '1-3' }, full(), CITATION), { displayMode: 'fullText', verseRange: { start: 1, end: 3 } });
  assert.deepEqual(workspace.readingDisplayFrom({ range: 'all' }, full({ start: 1, end: 3 }), CITATION), { displayMode: 'fullText' });
  assert.deepEqual(workspace.readingDisplayFrom({ start: '3' }, full(), CITATION), { displayMode: 'fullText', verseRange: { start: 3, end: 6 } });
  assert.deepEqual(workspace.readingDisplayFrom({ end: '40' }, full({ start: 2, end: 4 }), CITATION), { displayMode: 'fullText', verseRange: { start: 2, end: 6 } });
  assert.deepEqual(workspace.readingDisplayFrom({ start: '5' }, full({ start: 2, end: 3 }), CITATION), { displayMode: 'fullText', verseRange: { start: 5, end: 5 } }, 'a start past the end takes the end with it');
  assert.deepEqual(workspace.readingDisplayFrom({ end: '1' }, full({ start: 3, end: 4 }), CITATION), { displayMode: 'fullText', verseRange: { start: 1, end: 1 } });
  assert.deepEqual(workspace.readingDisplayFrom({ start: '1' }, full({ start: 2, end: 6 }), CITATION), { displayMode: 'fullText' }, 'the whole reading again is All');
  assert.equal(workspace.readingDisplayFrom({}, full(), CITATION), null);
});

test('the reading pill shows the reference narrowed to the chosen verses', () => {
  const entries = [{ index: 0, title: 'Gospel', contentType: 'scripture', display: { displayMode: 'fullText', verseRange: { start: 2, end: 4 } } }];
  const html = workspace.entryPillsHtml(entries, 'r22', true, { referenceOf: () => `Sample Sunday · ${CITATION}`, citationOf: () => CITATION });
  assert.match(html, /Sample Sunday · Sample Book 1:2–4/);
});

test('the phone preview says what the screen shows: the reference only, or the full text and its verses', () => {
  const base = { kind: 'reading', title: 'Holy Gospel', citation: CITATION, dayName: 'Sample Sunday' };
  assert.equal(mobile.projectorPreview({ ...base, display: { displayMode: 'reference' } }).foot, 'Reference only');
  assert.equal(mobile.projectorPreview({ ...base, display: { displayMode: 'fullText', verseRange: { start: 2, end: 4 } } }).foot, 'Full text · verses 2–4');
  assert.equal(mobile.projectorPreview(base).foot, '', 'a reading about to be added has no choice yet');
});

// ---- The reading card's background ----

const PRESET = { type: 'preset', value: 'warm-parchment', overlayOpacity: 0.6 };
const PSALM_ROW = ROWS.find((r) => r.slot === 4);
const psalmEntry = (extra = {}) => ({ text: 'Responsorial Psalm', contentType: 'scripture', ...extra });
const PSALM_CITATION = 'Sample Psalm 1:1-4';

test('the web uses the same background rules as the laptop: card-background.js is a byte-for-byte copy', () => {
  const shared = fs.readFileSync(path.join(root, 'shared', 'card-background.js'));
  const web = fs.readFileSync(path.join(root, 'web', 'js', 'card-background.js'));
  assert.ok(shared.equals(web), 'copy shared/card-background.js to web/js/card-background.js');
});

test('a background and a verse of its own are saved on the plan, taken by the website and read back', () => {
  const cardBackground = { ...PRESET, perVerse: { 3: { type: 'season', value: 'auto', overlayOpacity: 0.8 } } };
  let segments = { [GOSPEL_ROW.id]: gospel() };
  segments = model.withEntryDisplay(segments, GOSPEL_ROW.id, 0, { displayMode: 'fullText', verseRange: { start: 2, end: 4 }, cardBackground });
  const items = model.massToItems({ segments, notes: {}, extra: [] }, ROWS);
  const item = items.find((i) => i.slot === 22);
  assert.deepEqual(item.cardBackground, cardBackground);
  assert.deepEqual(server.checkItems(items, new Set()).find((i) => i.slot === 22).cardBackground, cardBackground);
  const back = model.massFromItems(JSON.parse(JSON.stringify(items)), ROWS);
  assert.deepEqual(model.describeEntries(back.segments[GOSPEL_ROW.id], [])[0].display, { displayMode: 'fullText', verseRange: { start: 2, end: 4 }, cardBackground });
});

test('changing Show Full Text or the range keeps the background', () => {
  const entry = { display: { displayMode: 'reference', cardBackground: PRESET } };
  const full = workspace.readingDisplayFrom({ full: true }, entry, CITATION);
  assert.deepEqual(full, { displayMode: 'fullText', cardBackground: PRESET });
  assert.deepEqual(workspace.readingDisplayFrom({ range: '1-2' }, { display: full }, CITATION), { displayMode: 'fullText', verseRange: { start: 1, end: 2 }, cardBackground: PRESET });
  assert.match(workspace.readingDisplayHtml({ index: 0, title: 'Gospel', display: entry.display }, 'r', true, { citation: CITATION }), /data-reading-bg/);
});

test('the website refuses a background it cannot read, or one on an entry that is not a reading', () => {
  const base = { key: 's22', group: 'word', order: 1, kind: 'reading', text: 'Gospel', slot: 22, displayMode: 'reference' };
  assert.throws(() => server.checkItems([{ ...base, cardBackground: { type: 'preset', value: 'not-a-preset' } }], new Set()), /background/);
  assert.throws(() => server.checkItems([{ ...base, cardBackground: { type: 'image', value: 'https://example.com/x.png' } }], new Set()), /background/);
  assert.throws(() => server.checkItems([{ key: 's1', group: 'gathering', order: 1, kind: 'rite', text: 'Sample rite', cardBackground: PRESET }], new Set()), /background/);
  // A dimmer out of range is brought inside it.
  assert.equal(server.checkItems([{ ...base, cardBackground: { ...PRESET, overlayOpacity: 0.99 } }], new Set())[0].cardBackground.overlayOpacity, 0.85);
});

test('a laptop from before display choices keeps the background the website has', () => {
  const stored = [{ key: 's22', group: 'word', order: 1, kind: 'reading', text: 'Gospel', slot: 22, displayMode: 'reference', cardBackground: PRESET }];
  const older = [{ key: 's22', group: 'word', order: 1, kind: 'reading', text: 'Gospel', slot: 22 }];
  assert.deepEqual(server.restoreWebFields(older, stored)[0].cardBackground, PRESET);
  // A laptop that sends its mode and no background has cleared it.
  assert.equal(server.restoreWebFields([{ ...older[0], displayMode: 'reference' }], stored)[0].cardBackground, undefined);
});

test('the web dialog lists verses one by one only while the full text is shown', () => {
  assert.deepEqual(bgUi.backgroundVerses({ displayMode: 'reference' }, CITATION), []);
  assert.deepEqual(bgUi.backgroundVerses({ displayMode: 'fullText' }, CITATION), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(bgUi.backgroundVerses({ displayMode: 'fullText', verseRange: { start: 2, end: 4 } }, CITATION), [2, 3, 4]);
  assert.match(bgUi.backdropStyle(PRESET, {}), /--lp-card-scrim:0\.6/);
});

// ---- The Responsorial Psalm: its reference and response line by default ----

test('a Responsorial Psalm added to a plan is saved as its reference and response, and the website takes it', () => {
  const items = model.massToItems({ segments: { [PSALM_ROW.id]: psalmEntry() }, notes: {}, extra: [] }, ROWS);
  const item = items.find((i) => i.slot === 4);
  assert.equal(item.displayMode, 'response');
  assert.equal(server.checkItems(items, new Set()).find((i) => i.slot === 4).displayMode, 'response');
  const back = model.massFromItems(JSON.parse(JSON.stringify(items)), ROWS);
  assert.deepEqual(model.describeEntries(back.segments[PSALM_ROW.id], [])[0].display, { displayMode: 'response' });
  // An older plan item with no mode reads as the psalm default too.
  const old = model.massFromItems([{ key: 's4', group: 'word', order: 1, kind: 'reading', text: 'Responsorial Psalm', slot: 4 }], ROWS);
  assert.deepEqual(model.describeEntries(old.segments[PSALM_ROW.id], [])[0].display, { displayMode: 'response' });
});

test('the psalm Show Full Text switch goes to the full text and back to the response, keeping a range and a background on the way', () => {
  const entry = { title: 'Responsorial Psalm', display: { displayMode: 'response', cardBackground: PRESET } };
  assert.match(workspace.readingDisplayHtml({ index: 0, ...entry }, 'r', true, { citation: PSALM_CITATION }), /Reference \+ response/);
  const full = workspace.readingDisplayFrom({ full: true }, entry, PSALM_CITATION);
  assert.deepEqual(full, { displayMode: 'fullText', cardBackground: PRESET });
  const ranged = workspace.readingDisplayFrom({ range: '2-4' }, { ...entry, display: full }, PSALM_CITATION);
  assert.deepEqual(ranged, { displayMode: 'fullText', verseRange: { start: 2, end: 4 }, cardBackground: PRESET });
  assert.deepEqual(workspace.readingDisplayFrom({ full: true }, { ...entry, display: ranged }, PSALM_CITATION), { displayMode: 'response', cardBackground: PRESET });
  // The Gospel switch still goes back to the reference only.
  assert.deepEqual(workspace.readingDisplayFrom({ full: true }, { title: 'Gospel', display: { displayMode: 'fullText' } }, CITATION), { displayMode: 'reference' });
});

test('the website takes response, reference and fullText, and refuses a response with a range', () => {
  const psalm = { key: 's4', group: 'word', order: 1, kind: 'reading', text: 'Responsorial Psalm', slot: 4 };
  for (const displayMode of ['reference', 'response', 'fullText']) assert.equal(server.checkItems([{ ...psalm, displayMode }], new Set())[0].displayMode, displayMode);
  assert.throws(() => server.checkItems([{ ...psalm, displayMode: 'response', verseRange: { start: 1, end: 2 } }], new Set()), /verse range/);
  assert.throws(() => server.checkItems([{ ...psalm, displayMode: 'stanzas' }], new Set()), /reference, its response or its full text/);
  // A laptop from before the choice sends no mode: the website keeps the psalm one.
  assert.equal(server.restoreWebFields([psalm], [{ ...psalm, displayMode: 'response' }])[0].displayMode, 'response');
});

test('the phone preview says the psalm shows its reference and response', () => {
  const preview = mobile.projectorPreview({ kind: 'reading', title: 'Responsorial Psalm', citation: PSALM_CITATION, dayName: 'Sample Day', display: { displayMode: 'response' } });
  assert.equal(preview.foot, 'Reference + response');
  assert.equal(preview.body, PSALM_CITATION);
});
