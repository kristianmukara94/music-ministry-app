// The background behind a Holy Mass reading's card and its verse slides: the season, a preset or a picture, the dimmer, and one verse's own.
// Also how it rides with the reading's display choice (shared/reading-display.js) in the stored and sent forms.
// Synthetic text only: no Bible translation, reading or lyric is quoted here. Run with: node --test shared/card-background.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_PRESETS,
  DEFAULT_OVERLAY,
  OVERLAY_MAX,
  OVERLAY_MIN,
  SEASON_BACKDROPS,
  applyToAllVerses,
  cardBackdropsForPages,
  cardBackgroundForVerse,
  clampOverlay,
  describeCardBackground,
  normalizeCardBackground,
  pageVerses,
  resolveCardBackdrop,
  sameCardBackground,
  seasonBackdropKey,
  setVerseBackground,
} from './card-background.js';
import {
  displayFromJson,
  displayFromWire,
  displayToJson,
  displayWireFields,
  isDefaultReadingDisplay,
  normalizeReadingDisplay,
  readingView,
  sameReadingDisplay,
} from './reading-display.js';

const PICTURE = 'apcc-media://media/42';
const season = (overlayOpacity = DEFAULT_OVERLAY) => ({ type: 'season', value: 'auto', overlayOpacity });
const preset = (value, overlayOpacity = DEFAULT_OVERLAY) => ({ type: 'preset', value, overlayOpacity });

// A synthetic reading of six numbered verses, with a heading and closing words.
const SAMPLE = ['A reading from Sample Book', '', '1 Sample verse line 1', '2 Sample verse line 2', '3 Sample verse line 3', '4 Sample verse line 4', '5 Sample verse line 5', '6 Sample verse line 6', '', 'Sample closing words.'].join('\n');

test('no choice is no background: a plan from before this keeps its plan look', () => {
  for (const value of [undefined, null, {}, 'season', [], { type: 'plaid' }]) assert.equal(normalizeCardBackground(value), null);
  assert.equal(resolveCardBackdrop(null), null);
  assert.equal(cardBackdropsForPages(null, ['1 Sample verse line 1']), undefined);
});

test('the three sources, each tidied', () => {
  assert.deepEqual(normalizeCardBackground({ type: 'season', value: 'whatever' }), season());
  assert.deepEqual(normalizeCardBackground(preset('sanctuary-gold', 0.6)), preset('sanctuary-gold', 0.6));
  assert.equal(normalizeCardBackground(preset('not-a-preset')), null, 'an unknown preset is no choice');
  assert.deepEqual(normalizeCardBackground({ type: 'image', value: PICTURE, overlayOpacity: 0.5 }), { type: 'image', value: PICTURE, overlayOpacity: 0.5 });
  for (const bad of ['https://example.com/x.png', 'file:///C:/x.png', 'apcc-media://thumb/4', '']) {
    assert.equal(normalizeCardBackground({ type: 'image', value: bad }), null, `${bad} is not a Media Library picture`);
  }
  assert.deepEqual(
    CARD_PRESETS.map((p) => p.id),
    ['sanctuary-gold', 'cathedral-stone', 'warm-parchment', 'soft-sanctuary-light', 'deep-obsidian'],
  );
  for (const p of CARD_PRESETS) assert.doesNotMatch(p.css, /url\(/, `${p.name} needs no file, so it works offline`);
});

test('the overlay dimmer stays between 30% and 85%', () => {
  assert.equal(OVERLAY_MIN, 0.3);
  assert.equal(OVERLAY_MAX, 0.85);
  assert.equal(clampOverlay(0.1), 0.3);
  assert.equal(clampOverlay(0.95), 0.85);
  assert.equal(clampOverlay(0.555), 0.56);
  assert.equal(clampOverlay('abc'), DEFAULT_OVERLAY);
  assert.equal(clampOverlay(undefined), DEFAULT_OVERLAY);
  assert.equal(normalizeCardBackground({ type: 'season', overlayOpacity: 2 }).overlayOpacity, 0.85);
});

test('Auto Season Theme follows the season, and a solemnity wears its own', () => {
  assert.equal(seasonBackdropKey({ season: 'advent', rank: 'sunday' }), 'advent');
  assert.equal(seasonBackdropKey({ season: 'ordinary-time', rank: 'solemnity' }), 'solemnity');
  assert.equal(seasonBackdropKey({ season: 'lent' }), 'lent');
  assert.equal(seasonBackdropKey({ season: 'easter' }), 'easter');
  assert.equal(seasonBackdropKey({}), 'ordinary-time', 'an unknown day is Ordinary Time');
  assert.equal(resolveCardBackdrop(season(), { season: 'advent' }).css, SEASON_BACKDROPS.advent);
  assert.equal(resolveCardBackdrop(season(), { season: 'lent', rank: 'solemnity' }).css, SEASON_BACKDROPS.solemnity);
});

test('a preset draws its own backdrop; a picture sits over the season, so a missing file still leaves a clean card', () => {
  const gold = resolveCardBackdrop(preset('sanctuary-gold', 0.7), { season: 'easter' });
  assert.deepEqual(gold, { css: CARD_PRESETS[0].css, image: null, overlay: 0.7 });
  const picture = resolveCardBackdrop({ type: 'image', value: PICTURE, overlayOpacity: 0.4 }, { season: 'easter' });
  assert.deepEqual(picture, { css: SEASON_BACKDROPS.easter, image: PICTURE, overlay: 0.4 });
  assert.equal(describeCardBackground(preset('deep-obsidian', 0.65)), 'Deep Obsidian · 65% dim');
});

test('a verse may have its own background; every other verse follows the reading', () => {
  const bg = { ...preset('cathedral-stone'), perVerse: { 3: preset('sanctuary-gold', 0.8) } };
  assert.deepEqual(cardBackgroundForVerse(bg, 3), preset('sanctuary-gold', 0.8));
  assert.deepEqual(cardBackgroundForVerse(bg, 2), preset('cathedral-stone'));
  assert.deepEqual(cardBackgroundForVerse(bg, null), preset('cathedral-stone'));
  assert.equal(cardBackgroundForVerse(null, 3), null);
});

test('per-verse backgrounds are tidied: bad verse numbers and unreadable backgrounds are dropped', () => {
  const bg = normalizeCardBackground({ ...season(), perVerse: { 0: preset('warm-parchment'), x: preset('warm-parchment'), 1000: season(), '04': season(0.5), 2: { type: 'nope' }, 7: preset('deep-obsidian') } });
  assert.deepEqual(Object.keys(bg.perVerse), ['4', '7']);
  assert.equal(normalizeCardBackground({ ...season(), perVerse: { 2: { type: 'nope' } } }).perVerse, undefined, 'none left: no map at all');
});

test('Apply to this verse, then follow the reading again', () => {
  let bg = setVerseBackground(null, 2, preset('soft-sanctuary-light', 0.6));
  assert.deepEqual(bg, { ...season(), perVerse: { 2: preset('soft-sanctuary-light', 0.6) } }, 'the other verses get the season under the one that differs');
  bg = setVerseBackground(bg, 4, preset('deep-obsidian'));
  assert.deepEqual(Object.keys(bg.perVerse), ['2', '4']);
  bg = setVerseBackground(bg, 2, null);
  assert.deepEqual(Object.keys(bg.perVerse), ['4']);
  bg = setVerseBackground(bg, 4, null);
  assert.deepEqual(bg, season(), 'the last verse override gone: no map left');
  assert.equal(setVerseBackground(null, 3, null), null, 'clearing a verse on no background stays no background');
});

test('Apply to all verses in reading clears every verse override', () => {
  const bg = { ...season(), perVerse: { 2: preset('deep-obsidian'), 5: preset('warm-parchment') } };
  assert.deepEqual(applyToAllVerses(bg, preset('sanctuary-gold', 0.5)), preset('sanctuary-gold', 0.5));
  assert.equal(applyToAllVerses(bg, null), null);
});

test('each slide is tagged with the verse it starts, carried over a slide that continues a verse', () => {
  const pages = ['1 Sample verse line 1\n2 Sample verse line 2', 'more of verse two', '3\u00a0Sample verse line 3', 'A heading only'];
  assert.deepEqual(pageVerses(pages), [1, 2, 3, 3]);
  assert.deepEqual(pageVerses(['A reading from Sample Book', '1 Sample verse line 1']), [null, 1], 'a heading before any verse has none');
  assert.deepEqual(pageVerses(['stanza', 'stanza', 'stanza'], { kind: 'part', firstUnit: 2 }), [2, 3, 4]);
});

test('the slides of a reading get the reading\'s backdrop, and a verse\'s own on the slide it starts', () => {
  const day = { season: 'ordinary-time' };
  const bg = { ...preset('cathedral-stone', 0.5), perVerse: { 3: preset('sanctuary-gold', 0.8) } };
  const pages = ['2 Sample verse line 2', '3 Sample verse line 3', '4 Sample verse line 4'];
  const backdrops = cardBackdropsForPages(bg, pages, { day });
  assert.equal(backdrops.length, 3);
  assert.equal(backdrops[0].css, CARD_PRESETS[1].css);
  assert.deepEqual(backdrops[1], { css: CARD_PRESETS[0].css, image: null, overlay: 0.8 });
  assert.equal(backdrops[2].css, CARD_PRESETS[1].css);
  assert.ok(sameCardBackground(bg, normalizeCardBackground(bg)));
});

// ---- With the reading's display choice ----

test('a reading defaults to the reference only, with no background', () => {
  assert.deepEqual(normalizeReadingDisplay(undefined), { displayMode: 'reference' });
  assert.ok(isDefaultReadingDisplay(undefined));
  assert.equal(displayToJson(undefined), null);
  const view = readingView({ readingType: 'Gospel', citation: 'Sample Book 1:1–6', rawText: SAMPLE });
  assert.deepEqual(view, { mode: 'reference', reference: 'Sample Book 1:1–6' });
});

test('verse ranges 1–2, 1–3 and 2–4 slice the full text and relabel the reference', () => {
  const at = (start, end) => readingView({ readingType: 'First Reading', citation: 'Sample Book 1:1–6', rawText: SAMPLE, display: { displayMode: 'fullText', verseRange: { start, end } } });
  const lines = (view) => view.text.split('\n').filter((l) => /^\d/.test(l));
  assert.deepEqual(lines(at(1, 2)), ['1 Sample verse line 1', '2 Sample verse line 2']);
  assert.equal(at(1, 2).reference, 'Sample Book 1:1–2');
  assert.deepEqual(lines(at(1, 3)), ['1 Sample verse line 1', '2 Sample verse line 2', '3 Sample verse line 3']);
  assert.equal(at(1, 3).reference, 'Sample Book 1:1–3');
  assert.deepEqual(lines(at(2, 4)), ['2 Sample verse line 2', '3 Sample verse line 3', '4 Sample verse line 4']);
  assert.equal(at(2, 4).reference, 'Sample Book 1:2–4');
  assert.match(at(2, 4).text, /Sample closing words\./, 'the closing words stay');
});

test('a reference-only card with a background is stored, sent and read back', () => {
  const display = { displayMode: 'reference', cardBackground: preset('warm-parchment', 0.6) };
  assert.equal(isDefaultReadingDisplay(display), false, 'a background alone is worth storing');
  const json = displayToJson(display);
  assert.deepEqual(JSON.parse(json), { displayMode: 'reference', cardBackground: preset('warm-parchment', 0.6) });
  assert.deepEqual(displayFromJson(json), display);
  const wire = displayWireFields(display);
  assert.deepEqual(wire, { displayMode: 'reference', cardBackground: preset('warm-parchment', 0.6) });
  assert.deepEqual(displayFromWire({ kind: 'reading', text: 'Gospel', ...wire }), display);
});

test('the full text with a range and per-verse backgrounds survives the stored and sent forms', () => {
  const display = {
    displayMode: 'fullText',
    verseRange: { start: 2, end: 4 },
    cardBackground: { type: 'image', value: PICTURE, overlayOpacity: 0.55, perVerse: { 3: preset('deep-obsidian', 0.85) } },
  };
  assert.ok(sameReadingDisplay(displayFromJson(displayToJson(display)), display));
  assert.ok(sameReadingDisplay(displayFromWire(displayWireFields(display)), display));
  assert.equal(sameReadingDisplay(display, { ...display, cardBackground: undefined }), false, 'a background change is a change');
});

test('an older plan item (no background, no mode) still reads safely', () => {
  assert.deepEqual(displayFromWire({ kind: 'reading', text: 'Gospel' }), { displayMode: 'reference' });
  assert.deepEqual(displayFromJson('{"displayMode":"fullText","verseRange":{"start":1,"end":2}}'), { displayMode: 'fullText', verseRange: { start: 1, end: 2 } });
  assert.deepEqual(displayFromJson('{"displayMode":"reference","cardBackground":{"type":"preset","value":"gone"}}'), { displayMode: 'reference' }, 'a background that cannot be read is dropped');
});
