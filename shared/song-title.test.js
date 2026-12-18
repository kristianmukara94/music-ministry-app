// Tests for what counts as a song title, and that the Word importer and the website use the same rules.
// Run with: node --test shared/song-title.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { splitSongbookNumber, tidyTitle, titleProblem, titleSortKey } from './song-title.js';
import { parseTextSongs } from './docx-song-parser.js';

test('chord lines, bare numbers and cues are not titles; real names are', () => {
  for (const t of ['A', 'D', 'A\tE\tA6/B B7', 'Am D G C Am B7 Em', 'Am\tDm\tE\tAm\tDm\tE', 'G Dm7 G Dm7 Em7 Am7 D D/C', 'F#m7 Bsus4']) assert.equal(titleProblem(t), 'chord', t);
  for (const t of ['106', ' 33 ']) assert.equal(titleProblem(t), 'number', t);
  for (const t of ['Ref: Angpusoko', 'REF.', 'Intro: G - Dm7', 'Koro: Kunin at tanggapin']) assert.equal(titleProblem(t), 'cue', t);
  assert.equal(titleProblem(''), 'empty');
  for (const t of ['Amen', 'Ave Maria', 'Be Gentle', 'Dakilang Amen 1, Francisco', 'A Hymn to Don Bosco', 'Gloria', 'Come Holy Spirit']) assert.equal(titleProblem(t), null, t);
});

test('a songbook number set apart by a tab or spaces is split off; a number that belongs to the name stays', () => {
  assert.deepEqual(splitSongbookNumber('ALELUYA\t37'), { title: 'ALELUYA', code: '37' });
  assert.deepEqual(splitSongbookNumber('ALELUYA, LAMDAG KA   195'), { title: 'ALELUYA, LAMDAG KA', code: '195' });
  assert.deepEqual(splitSongbookNumber('SALMO 23\t57'), { title: 'SALMO 23', code: '57' });
  assert.deepEqual(splitSongbookNumber('SALMO 23'), { title: 'SALMO 23', code: '' });
  assert.deepEqual(splitSongbookNumber('AMAHAN NAMO (1)'), { title: 'AMAHAN NAMO (1)', code: '' });
  assert.deepEqual(splitSongbookNumber('106'), { title: '106', code: '' });
});

test('tidyTitle makes quotes plain and drops stray punctuation', () => {
  assert.equal(tidyTitle('AGNUS DEI, (FERNANDEZ)'), 'AGNUS DEI (FERNANDEZ)');
  assert.equal(tidyTitle('\u201CTHIS I BELIEVE (THE CREED)\u201D'), '"THIS I BELIEVE (THE CREED)"');
  assert.equal(tidyTitle('ANG PUSO KO\uFFFDY NAGPUPURI,'), "ANG PUSO KO'Y NAGPUPURI");
  assert.equal(tidyTitle('  LIFE , HOPE  '), 'LIFE, HOPE');
});

test('titles sort without leading quotes and with numbers in order', () => {
  const sorted = ['106', '33', '"This I Believe"', 'Abba'].sort((a, b) => titleSortKey(a).localeCompare(titleSortKey(b), 'en', { sensitivity: 'base', numeric: true }));
  assert.deepEqual(sorted, ['33', '106', 'Abba', '"This I Believe"']);
});

test('the importer never names a song after a chord line, a number or a cue, and keeps the songbook number apart', () => {
  const text = [
    'ALELUYA\t37', '', 'Aleluya, aleluya', 'Purihin ang Diyos', '',
    'Am D G C Am B7 Em', 'Non avro paura sai', 'se tu sei con me', '',
  ].join('\n');
  const { songs } = parseTextSongs(text);
  const aleluya = songs.find((s) => /aleluya/i.test(s.title));
  assert.ok(aleluya, 'the named song is found');
  assert.equal(aleluya.title, 'ALELUYA');
  assert.equal(aleluya.hymnalCode, '37');
  for (const s of songs) assert.equal(titleProblem(s.title), s.title ? null : 'empty', `title ${JSON.stringify(s.title)}`);
});

test('the website copy of the title rules is byte-for-byte the shared one', () => {
  assert.equal(fs.readFileSync(new URL('../web/js/song-title.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('./song-title.js', import.meta.url), 'utf8'));
});
