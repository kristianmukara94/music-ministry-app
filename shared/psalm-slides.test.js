// The psalm refrain's preview line and its slides under both presentations, and the Lectionary screen that uses them.
// Run with: node --test shared/psalm-slides.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { psalmSlides, psalmSlideTexts, refrainLine, responseFrame, normalizeRefrainMode } from './psalm-slides.js';
import { CATHOLIC_BOOKS, expandReference } from './reading-display.js';
import { parseLectionaryCitation } from './lectionary-citation.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const RESPONSE = 'Sample response line that is long enough to need a second line on the slide.';
const pages = ['Stanza one\nsecond line', 'Stanza two'];

test('the refrain line is the whole response behind one "R. " mark', () => {
  assert.equal(refrainLine(RESPONSE), `R. ${RESPONSE}`);
  assert.equal(refrainLine(`R. ${RESPONSE}`), `R. ${RESPONSE}`);
  assert.equal(refrainLine('  '), '');
});

test('header mode keeps the psalm frame, one slide per stanza', () => {
  const frame = responseFrame({ key: 'k', title: 't', response: `R. ${RESPONSE}`, pages });
  assert.equal(frame.kind, 'psalm');
  assert.equal(frame.response, RESPONSE);
  assert.deepEqual(frame.pages, pages);
  assert.deepEqual(psalmSlideTexts(pages, RESPONSE, 'header'), pages);
  assert.equal(normalizeRefrainMode(null), 'header');
});

test('separate mode puts an R. slide after each stanza, with its backdrop', () => {
  assert.deepEqual(psalmSlideTexts(pages, RESPONSE, 'separate'), [pages[0], `R. ${RESPONSE}`, pages[1], `R. ${RESPONSE}`]);
  const frame = responseFrame({ key: 'k', title: 't', response: RESPONSE, pages, mode: 'separate', cardBackdrops: ['a', 'b'] });
  assert.equal(frame.kind, 'deck');
  assert.equal(frame.key, 'k');
  assert.deepEqual(frame.slides[0].map((l) => l.role), ['reader', 'reader']);
  assert.deepEqual(frame.slides[1], [{ role: 'response', text: RESPONSE }]);
  assert.deepEqual(frame.cardBackdrops, ['a', 'a', 'b', 'b']);
});

test('with no refrain or no stanzas, separate mode adds no slides', () => {
  assert.equal(psalmSlides(pages, '', 'separate').length, 2);
  assert.deepEqual(psalmSlides([], RESPONSE, 'separate'), []);
  assert.equal(responseFrame({ title: 't', response: '', pages, mode: 'separate' }).kind, 'psalm');
});

test('an Ordo citation opens in full, and every full book name still reads from the Bible', () => {
  assert.equal(expandReference('Ps 85:9-10, 11-12, 13-14'), 'Psalm 85:9–10, 11–12, 13–14');
  for (const book of CATHOLIC_BOOKS) assert.ok(parseLectionaryCitation(`${book} 1:1–2`), book);
});

test('the preview wraps the whole refrain, the card follows the draft, and Show all sits in the footer', () => {
  const deck = read('src/lectionary/LectionaryDeck.tsx');
  const cards = read('src/lectionary/FullReadings.tsx');
  assert.doesNotMatch(deck, /response \|\| '…'/);
  assert.match(deck, /const line = refrainLine\(/);
  assert.match(deck, /draftResponse=\{dirty && isPsalm \? response : null\}/);
  assert.match(cards, /draftResponse \?\? congregationResponse/);
  assert.ok(cards.indexOf("t('showAllSlides'") > cards.indexOf("t('editPart')"));
});
