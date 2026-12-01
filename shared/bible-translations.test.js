// Tests for NABRE's registration, the 73-book Catholic canon, the footer notice, and the checks on an imported pack.
// Run with: node --test shared/bible-translations.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CATHOLIC_CANON,
  DEUTEROCANONICAL_CODES,
  NABRE_FOOTER,
  NABRE_ID,
  NABRE_TRANSLATION,
  canonBookByCode,
  canonBookByNumber,
  isInstalled,
  translationFooter,
  validateBiblePack,
} from './bible-translations.js';

const WEB = JSON.parse(fs.readFileSync(new URL('../resources/bible/web.json', import.meta.url), 'utf8'));

test('NABRE is registered with the name and footer the Bible module shows', () => {
  assert.equal(NABRE_ID, 'NABRE');
  assert.equal(NABRE_TRANSLATION.id, 'NABRE');
  assert.equal(NABRE_TRANSLATION.name, 'NABRE — New American Bible (CBCP / PH Lectionary)');
  assert.equal(NABRE_TRANSLATION.language, 'en');
  assert.equal(
    NABRE_FOOTER,
    'Scripture texts: New American Bible, Revised Edition (NABRE) © Confraternity of Christian Doctrine (CCD). Local parish copy.',
  );
});

test('the canon is the 73 books in the same numbers and codes as the bundled Bibles', () => {
  assert.equal(CATHOLIC_CANON.length, 73);
  assert.deepEqual(
    CATHOLIC_CANON.map((b) => [b.number, b.code]),
    WEB.books.map((b) => [b.number, b.code]),
  );
  for (const code of ['TOB', 'JDT', 'WIS', 'SIR', 'BAR', '1MA', '2MA']) {
    assert.ok(DEUTEROCANONICAL_CODES.includes(code), code);
    assert.equal(canonBookByCode(code).testament, 'OT', `${code} sits among the Old Testament`);
  }
  assert.equal(canonBookByCode('jhn').number, 43);
  assert.equal(canonBookByNumber(73).code, '2MA');
  assert.equal(canonBookByNumber(74), null);
  assert.equal(canonBookByCode('XYZ'), null);
  assert.equal(CATHOLIC_CANON.filter((b) => b.testament === 'NT').length, 27);
});

test('the footer is the NABRE notice for NABRE and the license line for the others', () => {
  assert.equal(translationFooter(NABRE_TRANSLATION), NABRE_FOOTER);
  assert.equal(translationFooter({ id: 'WEB', license: 'Public domain', attribution: 'World English Bible.' }, 'License'), 'License: Public domain. World English Bible.');
  assert.equal(translationFooter(null), '');
});

test('a translation is installed unless the list says it is not', () => {
  assert.equal(isInstalled({ id: 'WEB' }), true);
  assert.equal(isInstalled({ id: 'NABRE', installed: false }), false);
  assert.equal(isInstalled({ id: 'NABRE', installed: true }), true);
});

const pack = (verses, extra = {}) => ({ translation: { id: 'NABRE' }, verses, ...extra });

test('a pack with only verses is accepted and gets the full 73-book canon', () => {
  const out = validateBiblePack(pack([[43, 3, 16, ' For God so loved the world. ']]));
  assert.equal(out.books.length, 73);
  assert.equal(out.verses[0][3], 'For God so loved the world.');
  assert.equal(out.bookCount, 1);
  assert.equal(out.translation.id, 'NABRE');
});

test('deuterocanonical books resolve like any other', () => {
  const out = validateBiblePack(pack([[67, 1, 1, 'Tobit text.'], [69, 3, 1, 'Wisdom text.'], [70, 1, 1, 'Sirach text.'], [73, 7, 1, 'Maccabees text.']]));
  assert.equal(out.bookCount, 4);
});

test('a pack book name replaces the canon name; its number and code must still be canonical', () => {
  const out = validateBiblePack(pack([[22, 1, 1, 'x']], { books: [{ number: 22, code: 'SNG', name: 'Canticle of Canticles' }] }));
  assert.equal(out.books[21].name, 'Canticle of Canticles');
  assert.throws(() => validateBiblePack(pack([[1, 1, 1, 'x']], { books: [{ number: 74, code: 'ZZZ', name: 'Extra' }] })), /73-book Catholic canon/);
  assert.throws(() => validateBiblePack(pack([[1, 1, 1, 'x']], { books: [{ number: 1, code: 'EXO', name: 'Genesis' }] })), /73-book Catholic canon/);
});

test('a pack that is not NABRE, empty, or malformed is refused with a plain message', () => {
  assert.throws(() => validateBiblePack(null), /not a Bible pack/);
  assert.throws(() => validateBiblePack([]), /not a Bible pack/);
  assert.throws(() => validateBiblePack({ translation: { id: 'WEB' }, verses: [[1, 1, 1, 'x']] }), /for WEB, not NABRE/);
  assert.throws(() => validateBiblePack(pack([])), /no verses/);
  assert.throws(() => validateBiblePack(pack([[74, 1, 1, 'x']])), /73-book Catholic canon/);
  assert.throws(() => validateBiblePack(pack([[1, 0, 1, 'x']])), /bad chapter or verse/);
  assert.throws(() => validateBiblePack(pack([[1, 1, 1, '  ']])), /no text/);
  assert.throws(() => validateBiblePack(pack([[1, 1, 1]])), /\[book, chapter, verse, text\]/);
});

test('a lowercase id in the pack is accepted', () => {
  assert.doesNotThrow(() => validateBiblePack({ translation: { id: 'nabre' }, verses: [[1, 1, 1, 'x']] }));
});

test('a NABRE passage is a valid plan reference, so the Bible and the Lectionary can add it', async () => {
  const { parseSourceId, formatSourceId } = await import('./bible-ref.js');
  assert.deepEqual(parseSourceId(formatSourceId('NABRE', 'Wisdom', 3, '1-9')), { translationId: 'NABRE', bookName: 'Wisdom', chapter: 3, from: 1, to: 9 });
  assert.equal(parseSourceId('XYZ|Wisdom|3|1-9'), null);
});
