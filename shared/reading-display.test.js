// How a Holy Mass reading slot is shown: the reference by default, or its full text, all of it or a range of verses.
// Synthetic text only: no Bible translation, reading or lyric is quoted here. Run with: node --test shared/reading-display.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_READING_DISPLAY,
  citationVerseBounds,
  clampVerseRange,
  displayFromJson,
  displayFromWire,
  displayToJson,
  displayWireFields,
  isDefaultReadingDisplay,
  normalizeReadingDisplay,
  rangePresets,
  rangeReference,
  readingUnits,
  readingView,
  sameReadingDisplay,
  sliceReadingText,
  takesDisplay,
  unitBounds,
} from './reading-display.js';

// Six numbered verses and the closing words, as a reading drafted from the Bible is saved.
const SIX = ['1 Sample verse line 1', '2 Sample verse line 2', '3 Sample verse line 3', '4 Sample verse line 4', '5 Sample verse line 5', '6 Sample verse line 6', '', 'Sample closing line.'].join('\n');
const CITATION = 'Sample Book 1:1–6';

test('a reading with nothing saved shows its reference only', () => {
  assert.deepEqual(normalizeReadingDisplay(undefined), { displayMode: 'reference' });
  assert.deepEqual(normalizeReadingDisplay(null), { displayMode: 'reference' });
  assert.deepEqual(normalizeReadingDisplay({}), { displayMode: 'reference' });
  assert.deepEqual(normalizeReadingDisplay({ displayMode: 'something else' }), { displayMode: 'reference' });
  assert.deepEqual(DEFAULT_READING_DISPLAY, { displayMode: 'reference' });
  assert.equal(isDefaultReadingDisplay(undefined), true);

  const view = readingView({ readingType: 'First Reading', citation: CITATION, rawText: SIX });
  assert.deepEqual(view, { mode: 'reference', reference: CITATION });
});

test('each of the four reading slots takes the choice; the Prayer of the Faithful and Gospel Acclamation always show their text', () => {
  for (const type of ['First Reading', 'Responsorial Psalm', 'Second Reading', 'Gospel']) assert.equal(takesDisplay(type), true, type);
  for (const type of ['Prayer of the Faithful', 'Gospel Acclamation', 'Other']) assert.equal(takesDisplay(type), false, type);
  const view = readingView({ readingType: 'Prayer of the Faithful', citation: '', rawText: 'Sample intention 1' });
  assert.equal(view.mode, 'fullText');
  assert.equal(view.text, 'Sample intention 1');
});

test('Show Full Text with no range shows the whole reading and its own reference', () => {
  const view = readingView({ readingType: 'Gospel', citation: CITATION, rawText: SIX, display: { displayMode: 'fullText' } });
  assert.deepEqual(view, { mode: 'fullText', text: SIX, reference: CITATION, range: null });
});

test('a reading is cut into its numbered verses, with the closing words kept apart', () => {
  const parsed = readingUnits(SIX);
  assert.equal(parsed.kind, 'verse');
  assert.deepEqual(parsed.units.map((u) => u.n), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parsed.after, ['Sample closing line.']);
  assert.deepEqual(unitBounds(parsed), { min: 1, max: 6 });
});

for (const [start, end, verses, label] of [
  [1, 2, [1, 2], 'Sample Book 1:1–2'],
  [1, 3, [1, 2, 3], 'Sample Book 1:1–3'],
  [2, 4, [2, 3, 4], 'Sample Book 1:2–4'],
]) {
  test(`verses ${start}–${end} slice the text and relabel the reference`, () => {
    const view = readingView({ readingType: 'First Reading', citation: CITATION, rawText: SIX, display: { displayMode: 'fullText', verseRange: { start, end } } });
    assert.equal(view.mode, 'fullText');
    assert.deepEqual(view.range, { start, end });
    assert.equal(view.reference, label);
    const expected = [verses.map((n) => `${n} Sample verse line ${n}`).join('\n'), 'Sample closing line.'].join('\n\n');
    assert.equal(view.text, expected);
  });
}

test('the quick ranges are All, 1–2, 1–3 and 2–4, offered only where the reading is long enough', () => {
  assert.deepEqual(rangePresets({ min: 1, max: 6 }).map((p) => p.label), ['All', '1–2', '1–3', '2–4']);
  assert.deepEqual(rangePresets({ min: 1, max: 6 })[3].range, { start: 2, end: 4 });
  // A reading of three verses: 1–3 would be All again, and 2–4 runs past its end.
  assert.deepEqual(rangePresets({ min: 1, max: 3 }).map((p) => p.label), ['All', '1–2']);
  // A reading that starts later counts from its own first verse.
  assert.deepEqual(rangePresets({ min: 14, max: 22 }).map((p) => p.label), ['All', '14–15', '14–16', '15–17']);
  assert.deepEqual(rangePresets(null).map((p) => p.label), ['All']);
});

test('an invalid range is clamped into the reading, and one that covers it all means All', () => {
  const bounds = { min: 1, max: 6 };
  assert.deepEqual(clampVerseRange({ start: 0, end: 3 }, bounds), { start: 1, end: 3 }, 'before the first verse: the first verse');
  assert.deepEqual(clampVerseRange({ start: -4, end: 2 }, bounds), { start: 1, end: 2 });
  assert.deepEqual(clampVerseRange({ start: 4, end: 40 }, bounds), { start: 4, end: 6 });
  assert.deepEqual(clampVerseRange({ start: 5, end: 2 }, bounds), { start: 2, end: 5 }, 'a reversed pair is put in order');
  assert.deepEqual(clampVerseRange({ start: 9, end: 12 }, bounds), { start: 6, end: 6 }, 'past the end: the last verse');
  assert.equal(clampVerseRange({ start: 1, end: 6 }, bounds), null);
  assert.equal(clampVerseRange({ start: 1, end: 99 }, bounds), null);
  assert.equal(clampVerseRange({ start: 'x', end: 2 }, bounds), null);
  assert.equal(clampVerseRange({ start: 2, end: 3 }, null), null);

  const view = readingView({ readingType: 'Gospel', citation: CITATION, rawText: SIX, display: { displayMode: 'fullText', verseRange: { start: 5, end: 60 } } });
  assert.deepEqual(view.range, { start: 5, end: 6 });
  assert.equal(view.reference, 'Sample Book 1:5–6');
  assert.ok(view.text.startsWith('5 Sample verse line 5\n6 Sample verse line 6'));
});

test('a range that selects nothing never blanks the screen', () => {
  assert.equal(sliceReadingText(SIX, { start: 50, end: 60 }), SIX);
  assert.equal(sliceReadingText(SIX, null), SIX);
});

test('a reading without verse numbers is cut by stanza, and its citation stays as it is', () => {
  const psalm = 'Sample stanza 1 line a\nSample stanza 1 line b\n\nSample stanza 2 line a\n\nSample stanza 3 line a\n---\nSample stanza 4 line a';
  const parsed = readingUnits(psalm);
  assert.equal(parsed.kind, 'part');
  assert.deepEqual(parsed.units.map((u) => u.n), [1, 2, 3, 4]);
  const view = readingView({ readingType: 'Responsorial Psalm', citation: 'Sample Psalm 1:1-8', rawText: psalm, display: { displayMode: 'fullText', verseRange: { start: 2, end: 3 } } });
  assert.equal(view.text, 'Sample stanza 2 line a\n\nSample stanza 3 line a');
  assert.equal(view.reference, 'Sample Psalm 1:1-8');
});

test('lines that continue a verse stay with it, and a heading above the first verse is kept', () => {
  const text = 'Sample heading\n\n1 Sample verse line 1\nSample continued line\n2 Sample verse line 2\n3 Sample verse line 3';
  assert.equal(sliceReadingText(text, { start: 1, end: 1 }), 'Sample heading\n\n1 Sample verse line 1\nSample continued line');
  assert.equal(sliceReadingText(text, { start: 3, end: 3 }), 'Sample heading\n\n3 Sample verse line 3');
});

test('the reference label follows the range', () => {
  assert.equal(rangeReference(CITATION, { start: 2, end: 4 }), 'Sample Book 1:2–4');
  assert.equal(rangeReference(CITATION, { start: 3, end: 3 }), 'Sample Book 1:3');
  assert.equal(rangeReference('1 Sample 2:3-9', { start: 4, end: 5 }), '1 Sample 2:4–5');
  assert.equal(rangeReference('Sample Book 1:20-2:5', { start: 21, end: 22 }), 'Sample Book 1:20-2:5 (vv. 21–22)');
  assert.equal(rangeReference('Sample Book', { start: 1, end: 2 }), 'Sample Book (vv. 1–2)');
  assert.equal(rangeReference('', { start: 1, end: 2 }), 'vv. 1–2');
  assert.equal(rangeReference(CITATION, null), CITATION);
});

test('a citation gives the bounds a planner without the text can offer', () => {
  assert.deepEqual(citationVerseBounds('Sample Book 1:1-6'), { min: 1, max: 6 });
  assert.deepEqual(citationVerseBounds('Sample Book 2:14a, 36-41'), { min: 14, max: 41 });
  assert.equal(citationVerseBounds('Sample Book 1:20-2:5'), null);
  assert.equal(citationVerseBounds('Sample Book'), null);
});

test('stored and sent forms round-trip; the default is never stored, and always sent', () => {
  assert.equal(displayToJson(undefined), null);
  assert.equal(displayToJson({ displayMode: 'reference', verseRange: { start: 1, end: 2 } }), null);
  assert.deepEqual(displayFromJson(null), { displayMode: 'reference' });
  assert.deepEqual(displayFromJson('not json'), { displayMode: 'reference' });

  for (const display of [{ displayMode: 'fullText' }, { displayMode: 'fullText', verseRange: { start: 2, end: 4 } }]) {
    assert.deepEqual(displayFromJson(displayToJson(display)), display);
    const wire = JSON.parse(JSON.stringify({ key: 'k', kind: 'reading', text: 'Gospel', ...displayWireFields(display) }));
    assert.deepEqual(displayFromWire(wire), display);
    assert.equal(sameReadingDisplay(displayFromWire(wire), display), true);
  }
  // The mode is always sent, so the website can tell a planner's choice from a laptop that predates it.
  assert.deepEqual(displayWireFields({ displayMode: 'reference' }), { displayMode: 'reference' });
  assert.deepEqual(displayWireFields(undefined), { displayMode: 'reference' });
  // A plan item from before this has neither field: the reference only.
  assert.deepEqual(displayFromWire({ key: 'k', kind: 'reading', text: 'Gospel' }), { displayMode: 'reference' });
  // A range without the full text is dropped; a reversed one is put in order.
  assert.deepEqual(normalizeReadingDisplay({ displayMode: 'reference', verseRange: { start: 1, end: 2 } }), { displayMode: 'reference' });
  assert.deepEqual(normalizeReadingDisplay({ displayMode: 'fullText', verseRange: { start: 4, end: 2 } }), { displayMode: 'fullText', verseRange: { start: 2, end: 4 } });
  assert.equal(sameReadingDisplay({ displayMode: 'fullText' }, { displayMode: 'fullText', verseRange: { start: 1, end: 2 } }), false);
});
