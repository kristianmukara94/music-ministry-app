// The Responsorial Psalm's short card: its reference and its response line by default, the full text (and a verse range) with Show Full Text,
// in the stored and sent forms. Every other reading still defaults to its reference only.
// Synthetic text only: no Bible translation, psalm or lyric is quoted here. Run with: node --test shared/psalm-response.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DISPLAY_MODES,
  defaultDisplayMode,
  displayFromJson,
  displayFromWire,
  displayToJson,
  displayWireFields,
  isDefaultReadingDisplay,
  normalizeReadingDisplay,
  psalmResponseOf,
  readingView,
  responseCardText,
  sameReadingDisplay,
  stripResponseMark,
} from './reading-display.js';

const PSALM = 'Responsorial Psalm';
const CITATION = 'Sample Psalm 1:1–4';
const RESPONSE = 'R. Sample psalm response line.';
// Four numbered verses, with the response written into the text too.
const RAW = ['R. Sample psalm response line.', '', '1 Sample verse line 1', '2 Sample verse line 2', '3 Sample verse line 3', '4 Sample verse line 4'].join('\n');
const psalm = (display, extra = {}) => readingView({ readingType: PSALM, citation: CITATION, rawText: RAW, response: RESPONSE, display, ...extra });

test('the display modes are reference, response and fullText; only the psalm defaults to response', () => {
  assert.deepEqual([...DISPLAY_MODES], ['reference', 'response', 'fullText']);
  assert.equal(defaultDisplayMode(PSALM), 'response');
  for (const type of ['First Reading', 'Second Reading', 'Gospel']) assert.equal(defaultDisplayMode(type), 'reference', type);
});

test('a psalm with nothing saved shows its reference and its response line, and no stanzas', () => {
  const view = psalm(undefined);
  assert.deepEqual(view, { mode: 'response', reference: CITATION, response: 'Sample psalm response line.' });
  assert.equal(responseCardText(view.reference, view.response), 'Sample Psalm 1:1–4\nR. Sample psalm response line.');
  assert.doesNotMatch(responseCardText(view.reference, view.response), /Sample verse line/);
});

test('the other readings still default to the reference only', () => {
  for (const readingType of ['First Reading', 'Second Reading', 'Gospel']) {
    assert.deepEqual(readingView({ readingType, citation: 'Sample Book 1:1–6', rawText: '1 Sample verse line 1', display: undefined }), { mode: 'reference', reference: 'Sample Book 1:1–6' });
  }
  // A stray 'response' on a reading that has none is its reference.
  assert.equal(readingView({ readingType: 'Gospel', citation: 'Sample Book 1:1–6', rawText: 'x', display: { displayMode: 'response' } }).mode, 'reference');
});

test('the response comes from the entry field first, then from a response line in the text, else the reference stands alone', () => {
  assert.equal(psalmResponseOf({ response: '℟ Sample psalm response line.', rawText: '' }), 'Sample psalm response line.');
  assert.equal(psalmResponseOf({ response: '', rawText: RAW }), 'Sample psalm response line.');
  assert.equal(psalmResponseOf({ response: '  ', rawText: '1 Sample verse line 1\nResponse: Sample psalm response line.' }), 'Sample psalm response line.');
  assert.equal(psalmResponseOf({ response: '', rawText: '1 Sample verse line 1\n2 Sample verse line 2' }), '');
  assert.equal(stripResponseMark('R/ Sample psalm response line.'), 'Sample psalm response line.');
  const bare = psalm(undefined, { response: '', rawText: '1 Sample verse line 1' });
  assert.deepEqual(bare, { mode: 'response', reference: CITATION, response: '' });
  assert.equal(responseCardText(bare.reference, bare.response), CITATION, 'no response: the reference alone');
});

test('Show Full Text on the psalm shows its stanzas, and a verse range cuts them: 1–2, 1–3, 2–4', () => {
  const all = psalm({ displayMode: 'fullText' });
  assert.equal(all.mode, 'fullText');
  assert.match(all.text, /Sample verse line 4/);
  const at = (start, end) => psalm({ displayMode: 'fullText', verseRange: { start, end } });
  const verses = (view) => view.text.split('\n').filter((l) => /^\d/.test(l));
  assert.deepEqual(verses(at(1, 2)), ['1 Sample verse line 1', '2 Sample verse line 2']);
  assert.equal(at(1, 2).reference, 'Sample Psalm 1:1–2');
  assert.deepEqual(verses(at(1, 3)), ['1 Sample verse line 1', '2 Sample verse line 2', '3 Sample verse line 3']);
  assert.equal(at(1, 3).reference, 'Sample Psalm 1:1–3');
  assert.deepEqual(verses(at(2, 4)), ['2 Sample verse line 2', '3 Sample verse line 3', '4 Sample verse line 4']);
  assert.equal(at(2, 4).reference, 'Sample Psalm 1:2–4');
});

test('turning Show Full Text off again is the response card, with its background kept', () => {
  const bg = { type: 'preset', value: 'deep-obsidian', overlayOpacity: 0.7 };
  const off = normalizeReadingDisplay({ displayMode: 'reference', cardBackground: bg }, PSALM);
  assert.deepEqual(off, { displayMode: 'response', cardBackground: bg });
  assert.equal(psalm(off).mode, 'response');
  assert.ok(sameReadingDisplay({ displayMode: 'reference' }, { displayMode: 'response' }), 'the two short cards are one choice');
  assert.equal(sameReadingDisplay({ displayMode: 'response' }, { displayMode: 'fullText' }), false);
});

test('the stored form keeps the default as nothing; the sent form names the psalm mode; an older item reads as the default', () => {
  assert.ok(isDefaultReadingDisplay({ displayMode: 'response' }));
  assert.equal(displayToJson({ displayMode: 'response' }), null);
  assert.deepEqual(displayFromJson(null), { displayMode: 'reference' }, 'type-free, it is the short card');
  assert.deepEqual(displayWireFields(displayFromJson(null), PSALM), { displayMode: 'response' });
  assert.deepEqual(displayWireFields(displayFromJson(null), 'Gospel'), { displayMode: 'reference' });
  assert.deepEqual(displayWireFields({ displayMode: 'fullText', verseRange: { start: 2, end: 4 } }, PSALM), { displayMode: 'fullText', verseRange: { start: 2, end: 4 } });
  assert.deepEqual(displayFromWire({ kind: 'reading', text: PSALM }), { displayMode: 'response' });
  assert.deepEqual(displayFromWire({ kind: 'reading', text: PSALM, displayMode: 'reference' }), { displayMode: 'response' }, 'an older laptop or website said reference');
  assert.deepEqual(displayFromWire({ kind: 'reading', text: 'Gospel', displayMode: 'response' }), { displayMode: 'reference' });
});
