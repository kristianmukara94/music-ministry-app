import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanChoirSheet, firstLyricLine, SONG_KEYS, suggestFromPaste } from './song-form.js';
import { lyricSlides, slidesToSaved, slidesToText } from './lyric-slides.js';
import { parseLyrics } from './lyrics-parser.js';

test('syllable hyphens are joined and hyphenated words are left alone', () => {
  assert.equal(cleanChoirSheet('A - men'), 'Amen');
  assert.equal(cleanChoirSheet('a---men'), 'amen');
  assert.equal(cleanChoirSheet('Al - le - lu - ia, a - men---'), 'Alleluia, amen');
  assert.equal(cleanChoirSheet('Pag-ibig mo, kaloy-i kami'), 'Pag-ibig mo, kaloy-i kami');
  assert.equal(cleanChoirSheet('Holy — holy'), 'Holy — holy');
});

test('chord lines and inline chords go, section tags stay', () => {
  assert.equal(cleanChoirSheet('[C]\nG - D - Em\nSing [G]to the Lord\n\n[B]\nAm F\nRise up'), '[C]\nSing to the Lord\n\n[B]\nRise up');
  assert.equal(cleanChoirSheet('[G]\nSing\n[Am]\nPraise'), 'Sing\nPraise');
});

test('Refrain and Response parts are saved and read back as themselves', () => {
  const { slides, errors } = lyricSlides('[Refrain]\nSing\n\n[Response]\nAmen');
  assert.deepEqual(errors, []);
  assert.deepEqual(slides.map((s) => s.stanzaType), ['Refrain', 'Response']);
  for (const text of [slidesToText(slides), slidesToSaved(slides)]) {
    const back = parseLyrics(text);
    assert.deepEqual(back.errors, []);
    assert.deepEqual(back.stanzas.map((s) => s.stanzaType), ['Refrain', 'Response']);
  }
});

test('a pasted song suggests a title, language and Mass category', () => {
  assert.equal(firstLyricLine('[V1]\nG D\nLord, have mercy,\nChrist'), 'Lord, have mercy');
  assert.deepEqual(suggestFromPaste({ title: '', raw: '[V1]\nLord have mercy on us\nYou are the Lord of all' }, ['Kyrie']), {
    title: 'Lord have mercy on us',
    language: 'EN',
    songCategory: 'Kyrie',
  });
  assert.deepEqual(suggestFromPaste({ title: 'La la', raw: 'La la' }, ['Kyrie']), { title: 'La la', language: null, songCategory: null });
});

test('every requested key is offered once, in order', () => {
  assert.deepEqual(SONG_KEYS.slice(0, 16), ['C', 'Am', 'G', 'Em', 'D', 'Bm', 'A', 'F#m', 'E', 'C#m', 'F', 'Dm', 'Bb', 'Gm', 'Eb', 'Cm']);
  assert.equal(new Set(SONG_KEYS).size, 26);
});
