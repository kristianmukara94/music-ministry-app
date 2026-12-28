// Tests for section headers in lyrics. Run with: node shared/lyrics-parser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLyrics, sectionHeader, toTaggedLyrics } from './lyrics-parser.js';

test('the word and bracket forms of Verse 1 are all recognised as Verse 1', () => {
  for (const line of ['VERSE 1:', 'Verse 1', 'verse 1.', '[V1]', '[Verse 1]']) {
    const header = sectionHeader(line);
    assert.equal(header?.kind, 'Verse', line);
    assert.equal(Number(header.number), 1, line);
  }
  assert.deepEqual(parseLyrics('VERSE 1:\nA').stanzas.map((s) => s.stanzaType), ['Verse 1']);
  assert.deepEqual(parseLyrics('Verse 1\nA').stanzas.map((s) => s.stanzaType), ['Verse 1']);
  assert.deepEqual(parseLyrics('[V1]\nA').stanzas.map((s) => s.stanzaType), ['Verse 1']);
});

test('CHORUS: and Refrain are both Chorus', () => {
  assert.equal(sectionHeader('CHORUS:')?.kind, 'Chorus');
  assert.equal(sectionHeader('Refrain')?.kind, 'Chorus');
  assert.deepEqual(parseLyrics('Refrain\nLa la').stanzas, [{ stanzaType: 'Chorus', lyricsText: 'La la' }]);
});

test('Bridge, Tag and Outro are headers in both forms', () => {
  assert.equal(sectionHeader('Bridge')?.kind, 'Bridge');
  assert.equal(sectionHeader('[T]')?.kind, 'Tag');
  assert.equal(sectionHeader('OUTRO.')?.kind, 'Outro');
});

test('the short forms are not headers: a lyric line that is only C stays a lyric line', () => {
  assert.equal(sectionHeader('C'), null);
  assert.equal(sectionHeader('V1'), null);
  assert.deepEqual(parseLyrics('C').stanzas, [{ stanzaType: 'Verse 1', lyricsText: 'C' }]);
});

test('an unknown bracket tag is still reported, as before', () => {
  const { errors } = parseLyrics('[X2]\nA');
  assert.deepEqual(errors, ['Unknown tag [X2]. Use [V1], [C], [B], [T], or [O].']);
});

test('Intro, Pre-Chorus, Interlude and Instrumental are sections in brackets, and stay words without them', () => {
  const raw = '[Intro]\nG  C\n\n[Verse 1]\nA\n\n[Pre-Chorus]\nB1\n\n[Pre Chorus 2]\nB2\n\n[Interlude]\nD\n\n[Instrumental]\nE\n\n[Outro]\nEnd';
  const { stanzas, errors } = parseLyrics(raw);
  assert.deepEqual(errors, []);
  assert.deepEqual(stanzas.map((s) => s.stanzaType), ['Intro', 'Verse 1', 'Pre-Chorus', 'Pre-Chorus 2', 'Interlude', 'Instrumental', 'Outro']);
  assert.deepEqual(parseLyrics(toTaggedLyrics(stanzas)).stanzas, stanzas, 'the song form reads its own tags back');
  for (const word of ['Intro', 'Interlude', 'Pre-Chorus']) assert.equal(sectionHeader(word), null, word);
});

test('a lone bracketed chord is a line of the song, except [C] and [B], the tags of a chorus and a bridge', () => {
  for (const chord of ['[G]', '[Am]', '[Dsus4]', '[F#m7]']) assert.equal(sectionHeader(chord), null, chord);
  assert.equal(sectionHeader('[C]')?.kind, 'Chorus');
  assert.equal(sectionHeader('[B]')?.kind, 'Bridge');
  assert.deepEqual(parseLyrics('[V1]\n[G]\nLord').stanzas, [{ stanzaType: 'Verse 1', lyricsText: '[G]\nLord' }]);
});

test('bracket-tag sheets parse as they did', () => {
  const { stanzas } = parseLyrics('[V1]\nA\nB\n\n[C]\nC1\n\n[V2]\nD');
  assert.deepEqual(stanzas, [
    { stanzaType: 'Verse 1', lyricsText: 'A\nB' },
    { stanzaType: 'Chorus', lyricsText: 'C1' },
    { stanzaType: 'Verse 2', lyricsText: 'D' },
  ]);
});

test('a sheet with no headers still splits on blank lines', () => {
  const { stanzas } = parseLyrics('A\nB\n\nC');
  assert.deepEqual(stanzas, [
    { stanzaType: 'Verse 1', lyricsText: 'A\nB' },
    { stanzaType: 'Verse 2', lyricsText: 'C' },
  ]);
});
