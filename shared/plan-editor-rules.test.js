// Synthetic text only. Run with: node --test shared/plan-editor-rules.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acclamationMatches, gloriaOmitted, gospelAcclamationOf } from './plan-editor-rules.js';

test('the Gloria is omitted on Advent and Lent days that are not solemnities or feasts', () => {
  for (const date of ['2026-12-07', '2027-12-12', '2027-02-10', '2027-02-21', '2027-03-24']) assert.equal(gloriaOmitted(date), true, date);
  for (const date of ['2026-11-22', '2026-12-08', '2026-12-25', '2027-03-19', '2027-03-25', '2027-03-27']) assert.equal(gloriaOmitted(date), false, date);
});

test('Simbang Gabi and Misa de Gallo keep the Gloria', () => {
  assert.equal(gloriaOmitted('2026-12-20', 'Fourth Sunday · Simbang Gabi · Day 5'), false);
  assert.equal(gloriaOmitted('2026-12-18', 'Misa de Gallo'), false);
  assert.equal(gloriaOmitted('2026-12-18', 'Weekday'), true);
});

test('the acclamation card shows one acclamation and the verse, with no Alleluia in Lent', () => {
  const framed = 'Alleluia, alleluia.\nFirst line of a verse\nsecond line.\nAlleluia, alleluia.';
  assert.deepEqual(gospelAcclamationOf(framed, '2026-11-22'), { response: 'Alleluia, alleluia.', verse: 'First line of a verse second line.' });
  const lent = gospelAcclamationOf('R. Alleluia, alleluia.\nV. A verse.\nR. Alleluia, alleluia.', '2027-02-21');
  assert.equal(lent.verse, 'A verse.');
  assert.doesNotMatch(lent.response, /alleluia/i);
  assert.equal(gospelAcclamationOf('Alleluia, alleluia.', '2026-11-22'), null);
  assert.equal(gospelAcclamationOf('', '2026-11-22'), null);
});

test('a saved acclamation is shown only in a plan of its own language', () => {
  const en = 'Alleluia, alleluia.\nthe and your of we\nAlleluia, alleluia.';
  const tl = 'Aleluya, aleluya.\nng hindi iyong aming\nAleluya, aleluya.';
  const ceb = 'Aleluya, aleluya.\nug nga kanimo atong\nAleluya, aleluya.';
  for (const [text, own] of [[en, 'en'], [tl, 'tl'], [ceb, 'ceb']]) {
    for (const lang of ['en', 'tl', 'ceb']) assert.equal(acclamationMatches(text, lang), lang === own, `${own} in ${lang}`);
  }
  assert.equal(acclamationMatches('ang pulong sa pulong', 'en'), false);
  assert.equal(acclamationMatches('Aleluya.\nPulong.', 'en'), false);
  assert.equal(acclamationMatches('Word.', 'en'), true);
});
