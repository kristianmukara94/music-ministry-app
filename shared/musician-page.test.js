// What a musician's device does to a song on its own screen: key, capo, and what it remembers. Run with: node --test shared/musician-page.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chordRows, normalizeChordText } from './chordpro.js';
import { MAX_CAPO, MAX_MOVE, NOT_MOVED, moveOf, playedKeys, playedText, withMove } from './musician-page.js';

const SONG = { id: 1, key: 'G' };
const VERSE = '[G]Amazing [C]grace, how [Em7]sweet\nThat saved a [D/F#]wretch like me';

test('a song moves up and down with the spelling of the key it lands in', () => {
  assert.equal(playedText(VERSE, 'G', { semitones: 2, capo: 0 }), '[A]Amazing [D]grace, how [F#m7]sweet\nThat saved a [E/G#]wretch like me');
  assert.equal(playedText(VERSE, 'G', { semitones: -2, capo: 0 }), '[F]Amazing [Bb]grace, how [Dm7]sweet\nThat saved a [C/E]wretch like me', 'flats in a flat key');
  assert.deepEqual(playedKeys('G', { semitones: 3, capo: 0 }), { sounds: 'Bb', shapes: 'Bb' });
  assert.equal(playedText(VERSE, 'G'), VERSE);
});

test('with a capo the shapes are lower and the song sounds in the same key', () => {
  assert.deepEqual(playedKeys('A', { semitones: 0, capo: 2 }), { sounds: 'A', shapes: 'G' });
  assert.equal(playedText('[A]Praise [E/G#]God', 'A', { semitones: 0, capo: 2 }), '[G]Praise [D/F#]God');
  assert.equal(playedText(VERSE, 'G', { semitones: 2, capo: 2 }), VERSE, 'up two with the capo on two is played as written');
  assert.deepEqual(playedKeys('G', { semitones: 2, capo: 2 }), { sounds: 'A', shapes: 'G' });
});

test('section labels, cues and words are never taken for chords', () => {
  const text = '[Chorus]\n{c: Drums in at A}\nG  D/F#  Em\nA Bb or not: [G]Glory';
  const moved = playedText(text, 'G', { semitones: 2, capo: 0 });
  assert.match(moved, /^\[Chorus\]\n\{c: Drums in at A\}\n/);
  assert.match(moved, /A Bb or not: \[A\]Glory$/);
  assert.match(moved, /E\/G#/);
  assert.equal(playedText('[Intro]', 'G', { semitones: 5, capo: 0 }), '[Intro]');
});

test('twelve steps up in any order of moves come back to the same chords', () => {
  for (const key of ['C', 'G', 'D', 'F', 'Bb', 'Eb', 'Am', 'F#m']) {
    const up = playedText('[C]a [F]b [G/B]c [Am]d', key, { semitones: 7, capo: 0 });
    const rows = chordRows(up)[0].words.flat().map((p) => p.chord).filter(Boolean);
    assert.equal(rows.length, 4, key);
    assert.ok(rows.every((c) => /^[A-G][#b]?m?(\/[A-G][#b]?)?$/.test(c)), `${key}: ${rows}`);
  }
});

test('a song with no key still moves, and shows no key', () => {
  assert.deepEqual(playedKeys('', { semitones: 4, capo: 0 }), { sounds: '', shapes: '' });
  assert.match(playedText('[G]Holy', '', { semitones: 2, capo: 0 }), /^\[A\]Holy$/);
});

test('each song keeps its own move, and one back at its own key is forgotten', () => {
  let moves = withMove({}, SONG, { semitones: 2, at: 1 });
  moves = withMove(moves, { id: 2, key: 'D' }, { capo: 3, at: 2 });
  assert.deepEqual(moveOf(moves, SONG), { semitones: 2, capo: 0 });
  assert.deepEqual(moveOf(moves, { id: 2, key: 'D' }), { semitones: 0, capo: 3 });
  assert.equal(moveOf(moves, { id: 3, key: 'D' }), NOT_MOVED);
  moves = withMove(moves, SONG, { semitones: 0 });
  assert.deepEqual(Object.keys(moves), ['2']);
});

test('a move does not outlive the key it was made from', () => {
  const moves = withMove({}, SONG, { semitones: 2, at: 1 });
  assert.equal(moveOf(moves, { id: 1, key: 'A' }), NOT_MOVED);
});

test('moves stay in range, and junk in the device storage is ignored', () => {
  assert.deepEqual(moveOf(withMove({}, SONG, { semitones: 40, capo: 99, at: 1 }), SONG), { semitones: MAX_MOVE, capo: MAX_CAPO });
  for (const junk of [null, undefined, {}, { 1: null }, { 1: 'x' }, { 1: { key: 'G', semitones: 'abc', capo: NaN } }]) assert.deepEqual({ ...moveOf(junk, SONG) }, { semitones: 0, capo: 0 });
  let many = {};
  for (let id = 1; id <= 260; id += 1) many = withMove(many, { id, key: 'G' }, { semitones: 1, at: id });
  assert.equal(Object.keys(many).length, 200);
  assert.ok(many[260] && !many[1], 'the oldest go first');
});

test('a line cut into words reads the same as before the older-Safari fix', () => {
  // The cut that wordsOfSegments used before, which Safari under 16.4 cannot read.
  const before = (text) => text.split(/(?<=\s)(?=\S)/);
  const now = (text) => text.match(/\S+\s*|^\s+/g) ?? [''];
  const pool = ['a', 'Lord', ' ', '  ', "'Twas", 'grace,', ' ', 'é', '—', '\u00a0'];
  for (let n = 0; n < 5000; n += 1) {
    const text = Array.from({ length: n % 9 }, (_, i) => pool[(n * 7 + i * (3 + (n % 5))) % pool.length]).join('');
    assert.deepEqual(now(text), before(text), JSON.stringify(text));
  }
  assert.equal(normalizeChordText(VERSE), VERSE);
});
