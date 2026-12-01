// Rosary sequence with optional prayers, presentation options, and the editor's slide-fit gauge.
// Run: node --test shared/rosary-sequence.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  advance,
  beadPosition,
  closingPrayers,
  playableOptions,
  decadeTracker,
  remapPosition,
  positionOfClosing,
  positionOfDecade,
  rosarySequence,
  stepAt,
  stepsPerDecade,
  STEPS_PER_DECADE,
  TOTAL_POSITIONS,
  totalPositions,
} from './rosary-logic.js';
import { rosaryT } from './rosary-i18n.js';
import { PRESENTATION_DEFAULTS, sanitizePresentation, slideFit, wrappedLineCount } from './rosary-presentation.js';

test('the default sequence: Fatima in each decade, then Hail Holy Queen, the Litany and the Concluding Prayer', () => {
  assert.equal(STEPS_PER_DECADE, 14);
  assert.equal(TOTAL_POSITIONS, 6 + 5 * 14 + 3);
  assert.deepEqual(closingPrayers(), ['hail_holy_queen', 'litany_loreto', 'concluding']);
  assert.equal(stepAt(6 + 13).kind, 'fatima');
  assert.equal(stepAt(TOTAL_POSITIONS - 1).kind, 'concluding');
});

test('turning the Fatima prayer off shortens every decade and moves the later decades up', () => {
  const o = { fatima: false };
  assert.equal(stepsPerDecade(o), 13);
  assert.equal(totalPositions(o), 6 + 5 * 13 + 3);
  assert.equal(rosarySequence(o).filter((s) => s.kind === 'fatima').length, 0);
  assert.equal(positionOfDecade(2, o), 6 + 13);
  assert.deepEqual(stepAt(positionOfDecade(2, o), o), { section: 'decade', decade: 2, kind: 'announce', bead: null });
  // The bead positions follow: the fourth Hail Mary of the second decade.
  const step = stepAt(positionOfDecade(2, o), o);
  assert.deepEqual(stepAt(beadPosition(step, 4, o), o), { section: 'decade', decade: 2, kind: 'hail_mary', bead: 4 });
});

test('St. Michael comes before the Litany, and the Concluding Prayer is always last', () => {
  assert.deepEqual(closingPrayers({ stMichael: true }), ['hail_holy_queen', 'st_michael', 'litany_loreto', 'concluding']);
  assert.deepEqual(closingPrayers({ litany: false, stMichael: true }), ['hail_holy_queen', 'st_michael', 'concluding']);
  const all = { stMichael: true };
  assert.equal(stepAt(totalPositions(all) - 1, all).kind, 'concluding');
  assert.equal(positionOfClosing('litany_loreto', { litany: false }), -1);
  assert.equal(positionOfClosing('concluding', all), totalPositions(all) - 1);
});

test('a position past the end lands on the last step of the chosen sequence', () => {
  const o = { litany: false };
  assert.equal(stepAt(999, o).kind, 'concluding');
});

test('a Litany with no text is left out of the steps until text is added', () => {
  const row = (textEn, textTl = '', textCeb = '') => [{ key: 'litany_loreto', textEn, textTl, textCeb }];
  const empty = playableOptions({}, row('  \n'), 'en');
  assert.equal(empty.litany, false);
  assert.equal(totalPositions(empty), totalPositions() - 1);
  assert.equal(playableOptions({}, [], 'en').litany, false);
  assert.equal(playableOptions({}, row('Lord, have mercy.'), 'en').litany, true);
  // Another language falls back to English; text in that language alone does not fill the English slide.
  assert.equal(playableOptions({}, row('Lord, have mercy.'), 'ceb').litany, true);
  assert.equal(playableOptions({}, row('', 'Panginoon, maawa ka.'), 'tl').litany, true);
  assert.equal(playableOptions({}, row('', 'Panginoon, maawa ka.'), 'en').litany, false);
  // A Litany switched off stays off, and the other options pass through.
  assert.deepEqual(playableOptions({ litany: false, stMichael: true }, row('Lord'), 'en'), { fatima: true, litany: false, stMichael: true });
});

test('presentation options keep the defaults for anything missing or of the wrong type', () => {
  assert.deepEqual(sanitizePresentation(null), PRESENTATION_DEFAULTS);
  assert.deepEqual(sanitizePresentation({ beadTracker: 'yes', fatima: false, backgroundId: 7, extra: 1 }), {
    ...PRESENTATION_DEFAULTS,
    fatima: false,
    backgroundId: 7,
  });
  assert.equal(sanitizePresentation({ backgroundId: -1 }).backgroundId, null);
  assert.equal(sanitizePresentation({ backgroundId: 2.5 }).backgroundId, null);
});

test('the fit gauge wraps word by word and flags text past four lines', () => {
  assert.equal(wrappedLineCount('', 10), 0);
  assert.equal(wrappedLineCount('aaaa bbbb', 9), 1);
  assert.equal(wrappedLineCount('aaaa bbbbb', 9), 2);
  assert.equal(wrappedLineCount('one\ntwo', 40), 2);
  // A word longer than the line takes as many lines as it needs.
  assert.equal(wrappedLineCount('ab cdefghijkl', 5), 3);
  assert.equal(wrappedLineCount('ab cdefghijklm', 5), 4);

  const short = slideFit('The angel Gabriel greets Mary, and she says yes to God’s plan.');
  assert.equal(short.fits, true);
  assert.equal(short.capacity, 45 * 4);
  const long = slideFit('word '.repeat(60));
  assert.equal(long.fits, false);
  assert.ok(long.lines > 4);
});

test('Next and Previous visit every part of every step, in order, and stop at both ends', () => {
  const total = totalPositions();
  const partsAt = (p) => (p % 7 === 0 ? 4 : 1);
  const expected = Array.from({ length: total }, (_, position) => Array.from({ length: partsAt(position) }, (_, chunk) => ({ position, chunk }))).flat();
  const walk = (start, delta) => {
    const seen = [start];
    for (let to = advance(start, delta, total, partsAt); to; to = advance(to, delta, total, partsAt)) seen.push(to);
    return seen;
  };
  assert.deepEqual(walk(expected[0], 1), expected);
  assert.deepEqual(walk(expected.at(-1), -1), [...expected].reverse());
});

test('switching a prayer on or off keeps the operator on the same prayer', () => {
  const on = {};
  const noFatima = { fatima: false };
  // The third decade's fifth Hail Mary stays the third decade's fifth Hail Mary.
  const hailMary = beadPosition(stepAt(positionOfDecade(3, on), on), 5, on);
  assert.deepEqual(stepAt(remapPosition(hailMary, on, noFatima), noFatima), stepAt(hailMary, on));
  assert.deepEqual(stepAt(remapPosition(remapPosition(hailMary, on, noFatima), noFatima, on), on), stepAt(hailMary, on));
  // Standing on a prayer that is switched off steps back to the one before it.
  assert.equal(stepAt(remapPosition(positionOfDecade(2, on) - 1, on, noFatima), noFatima).kind, 'glory_be');
  const noLitany = { litany: false };
  assert.equal(stepAt(remapPosition(positionOfClosing('litany_loreto', on), on, noLitany), noLitany).kind, 'hail_holy_queen');
  assert.equal(totalPositions({ fatima: false, litany: false }), totalPositions() - 6);
});

test('the decade tracker is OF, 1 to 10, GB and Fatima, each pointing at its own step', () => {
  const labels = (o) => decadeTracker(4, o).map((b) => b.label);
  assert.deepEqual(labels(), ['OF', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'GB', 'Fatima']);
  assert.deepEqual(labels({ fatima: false }), ['OF', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'GB']);
  for (const b of decadeTracker(4)) {
    const step = stepAt(b.position);
    assert.equal(step.decade, 4);
    assert.equal(step.kind, b.kind);
  }
});

test('the keyboard hint shows both arrows in every language', () => {
  assert.equal(rosaryT('en', 'hotkeys'), 'Space or → next · ← previous · Enter take live');
  for (const lang of ['tl', 'ceb']) assert.match(rosaryT(lang, 'hotkeys'), /→ .+ · ← /);
});
