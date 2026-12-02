// Hymnal cleanup: junk and duplicate detection, language and Mass part suggestions, and the setlist's rows for the Holy Mass queue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryForPart, detectLanguage, detectMassPart, findDuplicates, findJunk, junkReason, setlistQueueRows, suggestTags } from './hymnal-cleanup.js';
import { SONG_CATEGORY_NAMES } from './mass-flow.js';

test('number-only and chord-only titles are junk', () => {
  for (const title of ['12', '003', '1.', '# 45']) assert.equal(junkReason(title), 'number', title);
  for (const title of ['A', 'A E A6/B B7', 'G D Em C', 'F#m7 - Bbmaj7 | Csus4', 'Dsus Cadd9']) assert.equal(junkReason(title), 'chords', title);
});

test('real song titles are not junk', () => {
  for (const title of ['Amen', 'Be Not Afraid', 'Abba Father', 'Ama Namin', 'Gloria', 'Psalm 23', 'A New Day', '']) assert.equal(junkReason(title), null, title);
  assert.deepEqual(findJunk([{ id: 1, title: 'A E' }, { id: 2, title: 'Amen' }]).map((j) => j.song.id), [1]);
});

test('duplicate titles group regardless of case, accents and punctuation, keeping the fullest copy first', () => {
  const groups = findDuplicates([
    { id: 1, title: 'Santo, Santo', stanzaCount: 1, text: 'a' },
    { id: 2, title: 'SANTO  SANTO!', stanzaCount: 3, text: 'b' },
    { id: 3, title: 'Iba', stanzaCount: 1, text: 'x' },
    { id: 4, title: 'Íba', stanzaCount: 1, text: 'X!' },
    { id: 5, title: 'Alone', text: 'y' },
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].songs.map((s) => s.id), [2, 1]);
  assert.equal(groups[0].sameWords, false);
  assert.equal(groups[1].sameWords, true);
});

test('Tagalog, Cebuano and English are told apart', () => {
  assert.equal(detectLanguage('Panginoon, ikaw ang aming Diyos. Ang pag-ibig mo ay hindi magmamaliw sa puso ko'), 'TL');
  assert.equal(detectLanguage('Ginoo, ikaw ang among Dios. Ang imong gugma walay katapusan sa among kasingkasing'), 'CEB');
  assert.equal(detectLanguage('Lord, you are my God and I will sing of your love with all my heart'), 'EN');
});

test('words Cebuano shares with Tagalog never make a Cebuano song Tagalog', () => {
  for (const text of ['Ikaw ang akong kusog, ikaw ang akong kahayag, ako magsalig kanimo', 'Gihigugma ko ikaw, Ginoo, ikaw ra gyud', 'Ako, ikaw, siya, ko, mo, niya, salamat lamang']) {
    assert.notEqual(detectLanguage(text), 'TL', text);
  }
});

test('the copy in use is the one kept', () => {
  const [group] = findDuplicates([{ id: 1, title: 'X', stanzaCount: 5 }, { id: 2, title: 'x', stanzaCount: 1, useCount: 2 }]);
  assert.equal(group.songs[0].id, 2);
});

test('shared words and too little text suggest nothing', () => {
  assert.equal(detectLanguage('Santo sa mga ang kordero'), null);
  assert.equal(detectLanguage('Alleluia alleluia'), null);
  assert.equal(detectLanguage(''), null);
});

test('Mass parts are found by Philippine liturgical keywords', () => {
  const cases = [
    [{ title: 'Kyrie' }, 'kyrie'],
    [{ title: 'Ginoo, Kaloy-i' }, 'kyrie'],
    [{ title: 'Panginoon, Maawa Ka' }, 'kyrie'],
    [{ title: 'Papuri sa Diyos' }, 'gloria'],
    [{ title: 'Himaya sa Dios' }, 'gloria'],
    [{ title: 'Aleluya' }, 'gospel-acclamation'],
    [{ title: 'Alay sa Iyo' }, 'offertory'],
    [{ title: 'Halad' }, 'offertory'],
    [{ title: 'Santo, Santo, Santo' }, 'sanctus'],
    [{ title: 'Kordero ng Diyos' }, 'agnus-dei'],
    [{ title: 'Tinapay ng Buhay' }, 'communion'],
    [{ title: 'Inahan sa Kanunayng Panabang' }, 'marian'],
    [{ title: 'Mass of Joy 3', text: 'Holy, holy, holy Lord, God of hosts' }, 'sanctus'],
  ];
  for (const [song, part] of cases) assert.equal(detectMassPart(song), part, song.title);
});

test('look-alike words are not Mass parts', () => {
  assert.equal(detectMassPart({ title: 'Espiritu Santo' }), null);
  assert.equal(detectMassPart({ title: 'Dinadakila' }), null);
  assert.equal(detectMassPart({ title: 'Marianito' }), null);
  assert.equal(detectMassPart({ title: 'Walang Hanggan', text: 'mag-aalay' }), null);
});

test('parts map onto the shipped category names, and only onto names on the list', () => {
  assert.equal(categoryForPart('sanctus', SONG_CATEGORY_NAMES), 'Holy, Holy, Holy');
  assert.equal(categoryForPart('agnus-dei', SONG_CATEGORY_NAMES), 'Lamb of God');
  assert.equal(categoryForPart('offertory', SONG_CATEGORY_NAMES), 'Preparation of the Gifts');
  assert.equal(categoryForPart('communion', SONG_CATEGORY_NAMES), 'Communion Procession');
  assert.equal(categoryForPart('marian', ['marian song']), 'marian song');
  assert.equal(categoryForPart('kyrie', ['Praise']), null);
});

test('suggestions list only what would change', () => {
  const rows = suggestTags(
    [
      { id: 1, title: 'Ginoo, Kaloy-i', language: 'EN', categories: [], text: 'Ginoo kaloy-i kami, ang imong gugma' },
      { id: 2, title: 'Gloria', language: 'EN', categories: ['Gloria'], text: 'Glory to God in the highest and peace to his people' },
    ],
    SONG_CATEGORY_NAMES,
  );
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].language, rows[0].songCategory, rows[0].unfiled], ['CEB', 'Kyrie', true]);
});

test('setlist rows keep the setlist order and skip deleted and already queued songs', () => {
  const entry = (hymnId, category, deleted = false) => ({ hymnId, title: `S${hymnId}`, category, deleted });
  const { rows, skipped } = setlistQueueRows(
    [entry(1, 'Entrance'), entry(2, 'Communion'), entry(3, 'Offertory'), entry(4, 'General', true), entry(5, 'General')],
    [{ module: 'lyrics', sourceId: '5' }],
  );
  assert.deepEqual(rows.map((r) => [r.sourceId, r.block]), [['1', 'introductory'], ['2', 'communion'], ['3', 'communion']]);
  assert.equal(skipped, 1);
});
