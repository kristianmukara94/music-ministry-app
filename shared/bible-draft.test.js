// Drafts from the offline Bible: no verse numbers, and the Gospel Acclamation framed for the season.
// Run with: node --test shared/bible-draft.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acclamationFor, bibleDraftText, comparableDraft, stripVerseNumbers } from './bible-draft.js';
import { readingView } from './reading-display.js';

const ALLELUIA = 'Alleluia, alleluia.';
const LENT = 'Praise to you, Lord Jesus Christ, King of endless glory.';
const passages = [[{ verse: 1, text: 'In the beginning.' }, { verse: 2, text: 'The earth was formless.' }], [{ verse: 10, text: 'God called it good.' }]];

test('leading verse numbers are stripped, numbers inside a line stay', () => {
  assert.equal(stripVerseNumbers('1 One.\n2 Two.\n10a Ten.\nHe fasted 40 days.'), 'One.\nTwo.\nTen.\nHe fasted 40 days.');
  assert.equal(stripVerseNumbers('Heading\n\n3 Three.'), 'Heading\n\nThree.');
});

test('a drafted reading is prose with its ending and no verse numbers', () => {
  assert.equal(bibleDraftText(passages, 'First Reading'), 'In the beginning.\nThe earth was formless.\nGod called it good.\nThe word of the Lord.');
  assert.match(bibleDraftText(passages, 'Gospel'), /\nThe Gospel of the Lord\.$/);
  assert.equal(bibleDraftText(passages, 'Responsorial Psalm'), 'In the beginning.\nThe earth was formless.\n\nGod called it good.');
});

test('the Gospel Acclamation is framed by the Alleluia, and by the Lenten acclamation in Lent and Holy Week', () => {
  const verse = [[{ verse: 4, text: 'One does not live on bread alone.' }]];
  const draft = (date) => bibleDraftText(verse, 'Gospel Acclamation', { date });
  assert.equal(draft('2026-12-06'), `${ALLELUIA}\nOne does not live on bread alone.\n${ALLELUIA}`);
  assert.equal(draft('2026-02-22'), `${LENT}\nOne does not live on bread alone.\n${LENT}`);
  // 2026: Ash Wednesday 18 February, Palm Sunday 29 March, Easter 5 April.
  assert.equal(acclamationFor('2026-02-17'), ALLELUIA);
  assert.equal(acclamationFor('2026-02-18'), LENT);
  assert.equal(acclamationFor('2026-04-01'), LENT);
  assert.equal(acclamationFor('2026-04-05'), ALLELUIA);
});

test('the acclamation framing is in the language of the Bible drafted from', () => {
  const verse = [[{ verse: 4, text: 'Verse.' }]];
  const framed = {
    tl: ['Aleluya, aleluya.', 'Papuri sa Iyo, Panginoong Hesukristo, Hari ng walang hanggang kaluwalhatian.'],
    ceb: ['Aleluya, aleluya.', 'Pagdayeg kanimo, Ginoong Hesukristo, Hari sa himaya nga walay kataposan.'],
  };
  for (const [language, [alleluia, lent]] of Object.entries(framed)) {
    for (const [date, frame] of [['2026-12-06', alleluia], ['2026-02-22', lent]]) {
      const draft = bibleDraftText(verse, 'Gospel Acclamation', { language, date });
      assert.equal(draft, `${frame}\nVerse.\n${frame}`);
      assert.equal(comparableDraft(draft), 'Verse.');
    }
  }
});

test('a verse range saved on a plan shows the whole drafted reading, never its ending alone', () => {
  const rawText = bibleDraftText(passages, 'First Reading');
  const display = { displayMode: 'fullText', verseRange: { start: 2, end: 4 } };
  const view = readingView({ readingType: 'First Reading', citation: 'Gn 1:1-10', rawText, display });
  assert.equal(view.text, rawText);
  assert.equal(view.range, null);
});

test('a draft saved with verse numbers or without framing still reads as the same draft', () => {
  assert.equal(comparableDraft('1 In the beginning.\n2 The earth.'), comparableDraft('In the beginning.\nThe earth.'));
  assert.equal(comparableDraft('One verse.'), comparableDraft(`${ALLELUIA}\nOne verse.\n${ALLELUIA}`));
  assert.notEqual(comparableDraft('One verse.'), comparableDraft('Another verse.'));
});
