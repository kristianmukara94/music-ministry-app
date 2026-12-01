// Scripture references shown with the book named in full. References only: no reading text is quoted here.
// Run with: node --test shared/reference-names.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATHOLIC_BOOKS, bookNameOf, expandReference, isScriptureReference, rangeReference, readingView } from './reading-display.js';
import { resolveBookCode } from './bible-ref.js';
import { psalmKeyOf, pickPsalmResponse } from './psalm-lookup.js';
import { applyFrameTextCase, applyLowerThirdCase } from './text-fit.js';

const expands = (cases) => {
  for (const [typed, shown] of cases) assert.equal(expandReference(typed), shown, typed);
};

test('Old Testament references are named in full, with en dashes and lower-case verse parts', () => {
  expands([
    ['IS 25:6-10A', 'Isaiah 25:6–10a'],
    ['PS 23:1-3A, 3B-4, 5, 6', 'Psalm 23:1–3a, 3b–4, 5, 6'],
    ['Gn 2:7-9; 3:1-7', 'Genesis 2:7–9; 3:1–7'],
    ['Ex. 3:1-8a', 'Exodus 3:1–8a'],
    ['Lv 19:1', 'Leviticus 19:1'],
    ['Nm 24:2-7, 15-17a', 'Numbers 24:2–7, 15–17a'],
    ['Dt 6:4', 'Deuteronomy 6:4'],
    ['Ez 34:11', 'Ezekiel 34:11'],
    ['Dn 7:13', 'Daniel 7:13'],
    ['Prv 8:22', 'Proverbs 8:22'],
    ['Pss 98:1bcde', 'Psalm 98:1bcde'],
    ['Jer 33:14–16', 'Jeremiah 33:14–16'],
  ]);
});

test('the Deuterocanonical books are named', () => {
  expands([
    ['Tb 12:6', 'Tobit 12:6'],
    ['Jdt 13:18', 'Judith 13:18'],
    ['Wis 7:7-11', 'Wisdom 7:7–11'],
    ['Sir 48:1-4, 9-11', 'Sirach 48:1–4, 9–11'],
    ['Bar 5:1-9', 'Baruch 5:1–9'],
    ['1 Mc 4:36', '1 Maccabees 4:36'],
    ['2Mc 7:1', '2 Maccabees 7:1'],
  ]);
});

test('New Testament and numbered books are named, however the number is written', () => {
  expands([
    ['1 Sm 3:1', '1 Samuel 3:1'],
    ['1 Sam 3:1', '1 Samuel 3:1'],
    ['1 Kgs 19:4-8', '1 Kings 19:4–8'],
    ['1 COR 1:3-9', '1 Corinthians 1:3–9'],
    ['II Cor. 5:17', '2 Corinthians 5:17'],
    ['Phil 4:4-7', 'Philippians 4:4–7'],
    ['Phlm 9', 'Philemon 9'],
    ['1 Thes 3:12—4:2', '1 Thessalonians 3:12—4:2'],
    ['1 Thess 5:16', '1 Thessalonians 5:16'],
    ['1 Tm 1:12', '1 Timothy 1:12'],
    ['Heb 10:5', 'Hebrews 10:5'],
    ['Jas 5:7', 'James 5:7'],
    ['1 Pt 1:3', '1 Peter 1:3'],
    ['1 Jn 4:7', '1 John 4:7'],
    ['Rv 21:1', 'Revelation 21:1'],
    ['Mt 26:14—27:66', 'Matthew 26:14—27:66'],
    ['Mk 1:1', 'Mark 1:1'],
    ['Lk 7:18b-23', 'Luke 7:18b–23'],
    ['Jn 11:1-45 OR 11:3-7', 'John 11:1–45 or 11:3–7'],
    ['Acts 2:1', 'Acts 2:1'],
    ['CF. MT 4:4B', 'Cf. Matthew 4:4b'],
    ['Gn 1:1; Ex 2:3', 'Genesis 1:1; Exodus 2:3'],
  ]);
});

test('all 73 books are known by their full names, to the expander and to the offline Bible', () => {
  assert.equal(CATHOLIC_BOOKS.length, 73);
  for (const name of CATHOLIC_BOOKS) {
    assert.equal(bookNameOf(name.toUpperCase()), name);
    assert.ok(resolveBookCode(name), name);
    assert.equal(expandReference(`${name} 1:1`), `${name} 1:1`);
  }
});

test('text that is not a reference is left as typed', () => {
  for (const text of ['', 'Sample Book 1:2-4', 'Is this the day', 'Mark 4 chairs for the choir', 'Song 12 verses', 'Am 7 pm']) {
    assert.equal(expandReference(text), text);
    assert.equal(isScriptureReference(text), false, text);
  }
});

test('a reading view and its verse range name the book in full', () => {
  assert.equal(readingView({ readingType: 'First Reading', citation: 'IS 25:6-10A', rawText: '' }).reference, 'Isaiah 25:6–10a');
  assert.equal(rangeReference('Is 25:6-10', { start: 7, end: 8 }), 'Isaiah 25:7–8');
});

test('a psalm is matched whether it was saved abbreviated, in full or in capitals', () => {
  const key = psalmKeyOf('Ps 23:1-3a, 3b-4');
  assert.equal(psalmKeyOf('Psalm 23:1–3a, 3b–4'), key);
  assert.equal(psalmKeyOf('PS 23:1-3A, 3B-4'), key);
  const rows = [{ date: '2025-12-03', citation: 'Ps 23:1-3a', response: 'Sample response.' }];
  assert.equal(pickPsalmResponse(rows, { date: '2026-12-02', citation: 'Psalm 23:1–3a' }), 'Sample response.');
});

test('an all-caps or lower-case choice leaves the reference written as a reference', () => {
  const frame = { kind: 'text', title: 'First Reading · Isaiah 25:6–10a', headline: 'First Reading', text: 'Isaiah 25:6–10a\nR. Sample response.' };
  const upper = applyFrameTextCase(frame, 'uppercase');
  assert.equal(upper.title, 'FIRST READING · Isaiah 25:6–10a');
  assert.equal(upper.headline, 'FIRST READING');
  assert.equal(upper.text, 'Isaiah 25:6–10a\nR. SAMPLE RESPONSE.');
  assert.equal(applyLowerThirdCase({ line1: 'Gospel', line2: 'Matthew 15:29–37' }, 'lowercase').line2, 'Matthew 15:29–37');
});
