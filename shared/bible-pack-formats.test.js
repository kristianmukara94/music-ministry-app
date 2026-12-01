// Tests for importing a parish's own NABRE copy in each accepted file format, reading the deuterocanonical books out of it, and the
// footer notice shown while NABRE is active. Run with: node --test shared/bible-pack-formats.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookNumberByName, packFromText } from './bible-pack-formats.js';
import { NABRE_FOOTER, NABRE_TRANSLATION, translationFooter, validateBiblePack } from './bible-translations.js';

const WIS = 69;
const SIR = 70;
const rowsOf = (pack) => validateBiblePack(pack).verses;

test('a books/chapters JSON pack becomes verse rows, Wisdom 3:1-9 and Sirach 24:1-4 included', () => {
  const text = JSON.stringify({
    translation: { id: 'NABRE' },
    books: [
      {
        name: 'Wisdom',
        chapters: [
          ['w1.1'],
          ['w2.1'],
          ['The souls of the just are in the hand of God.', 'In the view of the foolish.', 'And their passing away.', 'But they are in peace.', 'For if before men.', 'Chastised a little.', 'In the time of their visitation.', 'They shall judge nations.', 'Those who trust in him.'],
        ],
      },
      { name: 'Sirach', chapters: Array.from({ length: 24 }, (_, c) => (c < 23 ? ['x'] : ['Wisdom sings her own praises.', 'In the assembly of the Most High.', 'In the midst of her people.', 'In the full assembly of the Mighty One.'])) },
    ],
  });
  const rows = rowsOf(packFromText(text));
  const wis = rows.filter(([b, c]) => b === WIS && c === 3);
  assert.equal(wis.length, 9);
  assert.deepEqual(wis[0], [WIS, 3, 1, 'The souls of the just are in the hand of God.']);
  assert.deepEqual(rows.filter(([b, c]) => b === SIR && c === 24).map((r) => r[2]), [1, 2, 3, 4]);
});

test('Zefania XML is read, with entities decoded and notes dropped', () => {
  const xml = `<?xml version="1.0"?><XMLBIBLE><BIBLEBOOK bnumber="69" bname="Wisdom of Solomon"><CHAPTER cnumber="3">
    <VERS vnumber="1">The souls of the just &amp; holy<NOTE>x</NOTE></VERS><VERS vnumber="2">In the view of the foolish.</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`;
  assert.deepEqual(rowsOf(packFromText(xml)), [[WIS, 3, 1, 'The souls of the just & holy'], [WIS, 3, 2, 'In the view of the foolish.']]);
});

test('OSIS XML is read, both container and milestone verses', () => {
  const container = '<osis><osisText><div type="book" osisID="Sir"><verse osisID="Sir.24.1">Wisdom sings.</verse></div></osisText></osis>';
  assert.deepEqual(rowsOf(packFromText(container)), [[SIR, 24, 1, 'Wisdom sings.']]);
  const milestone = '<osis><osisText><verse sID="Wis.3.1"/>The souls of the just<verse eID="Wis.3.1"/></osisText></osis>';
  assert.deepEqual(rowsOf(packFromText(milestone)), [[WIS, 3, 1, 'The souls of the just']]);
});

test('a book outside the canon, XML that is not a Bible, and text that is not a pack are refused plainly', () => {
  assert.throws(() => packFromText('{"books":[{"name":"Enoch","chapters":[["x"]]}]}'), /73-book Catholic canon/);
  assert.throws(() => packFromText('<html></html>'), /Zefania or OSIS/);
  assert.throws(() => packFromText('not json'), /not a Bible pack/);
});

test('book names resolve the ways a parish copy spells them', () => {
  assert.equal(bookNumberByName('Wisdom of Solomon'), WIS);
  assert.equal(bookNumberByName('Ecclesiasticus'), SIR);
  assert.equal(bookNumberByName('1 Maccabees'), 72);
  assert.equal(bookNumberByName('Enoch'), null);
});

test('the footer for NABRE is the CCD attribution for a local parish copy', () => {
  assert.equal(
    translationFooter(NABRE_TRANSLATION),
    'Scripture texts: New American Bible, Revised Edition (NABRE) © Confraternity of Christian Doctrine (CCD). Local parish copy.',
  );
  assert.equal(NABRE_FOOTER, translationFooter(NABRE_TRANSLATION));
});
