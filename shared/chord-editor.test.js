// The Chord Editor's working copy: transposing, editing, band slides, and what goes back to the library.
// Run with: node --test shared/chord-editor.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addBandSlide, canRemoveSlide, capoKey, capoView, chordsChanged, chordsToSave, editSlide, highlightPieces, openChords, removeBandSlide, setSongKey, transposeSong } from './chord-editor.js';

const SONG = {
  musicalKey: 'C',
  stanzas: [
    { id: 1, stanzaType: 'Intro', lyricsText: '{c: Band only build-up. Drums in the 2nd time.}\nC  G  Am7' },
    { id: 2, stanzaType: 'Verse 1', lyricsText: '[C]Amazing [C/E]grace how [F]sweet the [C]sound\nThat saved a [Gsus4]wretch like [G]me' },
    { id: 3, stanzaType: 'Verse 2', lyricsText: 'Through many dangers' },
  ],
};

test('a song opens slide by slide, with the band cue apart from the chords', () => {
  const s = openChords(SONG);
  assert.deepEqual(s.slides.map((x) => [x.key, x.stanzaType, x.text, x.cue, x.sung]), [
    ['s1', 'Intro', 'C  G  Am7', 'Band only build-up. Drums in the 2nd time.', false],
    ['s2', 'Verse 1', SONG.stanzas[1].lyricsText, '', true],
    ['s3', 'Verse 2', 'Through many dangers', '', true],
  ]);
  assert.equal(s.musicalKey, 'C');
  assert.deepEqual(chordsToSave(s).stanzas.map((x) => x.lyricsText), SONG.stanzas.map((x) => x.lyricsText), 'untouched slides go back as stored');
  assert.equal(chordsChanged(s, SONG), false);
});

test('a song with chords and no key opens on the likely one, which is not yet a change', () => {
  const song = { ...SONG, musicalKey: '' };
  const s = openChords(song);
  assert.equal(s.musicalKey, 'C');
  assert.equal(chordsChanged(s, song), false);
  assert.equal(openChords({ musicalKey: '', stanzas: [{ id: 1, stanzaType: 'Verse', lyricsText: 'no chords' }] }).musicalKey, '');
});

test('transpose moves every slide and the key, slash chords and all; words and cues stay', () => {
  const up = transposeSong(transposeSong(openChords(SONG), 1), 1);
  assert.equal(up.musicalKey, 'D');
  assert.equal(up.semitones, 2);
  assert.equal(up.slides[0].text, 'D  A  Bm7');
  assert.equal(up.slides[0].cue, 'Band only build-up. Drums in the 2nd time.');
  assert.equal(up.slides[1].text, '[D]Amazing [D/F#]grace how [G]sweet the [D]sound\nThat saved a [Asus4]wretch like [A]me');
  assert.equal(up.slides[2].text, 'Through many dangers');
  const flat = transposeSong(openChords(SONG), 1);
  assert.equal(flat.musicalKey, 'Db');
  assert.match(flat.slides[1].text, /\[Db\]Amazing \[Db\/F\]grace how \[Gb\]sweet/);
});

test('up and back down is the song as it was, also after a full octave', () => {
  let s = openChords(SONG);
  for (let i = 0; i < 5; i += 1) s = transposeSong(s, 1);
  for (let i = 0; i < 5; i += 1) s = transposeSong(s, -1);
  assert.deepEqual(chordsToSave(s), chordsToSave(openChords(SONG)));
  for (let i = 0; i < 12; i += 1) s = transposeSong(s, 1);
  assert.deepEqual(chordsToSave(s), chordsToSave(openChords(SONG)));
  assert.equal(Object.is(s.semitones, 0), true);
});

test('an edit after a transpose is kept, and the next move starts from it', () => {
  let s = transposeSong(openChords(SONG), 2);
  s = editSlide(s, 's3', { text: '[G]Through many [D]dangers' });
  assert.equal(s.semitones, 0);
  s = transposeSong(s, -2);
  assert.equal(s.musicalKey, 'C');
  assert.equal(s.slides[2].text, '[F]Through many [C]dangers');
  assert.equal(s.slides[0].text, 'C  G  Am7');
  // A cue is not a chord, so typing one leaves the transpose where it is.
  const cue = editSlide(transposeSong(openChords(SONG), 2), 's3', { cue: 'Softly' });
  assert.equal(cue.semitones, 2);
  assert.equal(chordsToSave(cue).stanzas[2].lyricsText, '{c: Softly}\nThrough many dangers');
});

test('naming the key moves nothing', () => {
  const s = setSongKey(openChords(SONG), 'G');
  assert.equal(s.musicalKey, 'G');
  assert.equal(s.slides[1].text, SONG.stanzas[1].lyricsText);
  assert.equal(chordsChanged(s, SONG), true);
});

test('a slide for the band goes where it belongs, and only such a slide can be taken out', () => {
  let { state, key } = addBandSlide(openChords(SONG), 'Instrumental', 's2');
  assert.deepEqual(state.slides.map((s) => s.stanzaType), ['Intro', 'Verse 1', 'Instrumental', 'Verse 2']);
  state = editSlide(state, key, { text: 'C G D', cue: 'Guitar solo' });
  assert.deepEqual(chordsToSave(state).stanzas[2], { id: null, stanzaType: 'Instrumental', lyricsText: '{c: Guitar solo}\nC G D' });
  assert.equal(transposeSong(state, 2).slides[2].text, 'D A E');
  assert.deepEqual(addBandSlide(state, 'Outro').state.slides.at(-1).stanzaType, 'Outro');
  assert.deepEqual(addBandSlide(state, 'Intro', 's3').state.slides[0].stanzaType, 'Intro');
  assert.equal(canRemoveSlide(state.slides[1]), false);
  assert.equal(removeBandSlide(state, 's2').slides.length, 4);
  assert.deepEqual(removeBandSlide(state, key).slides.map((s) => s.stanzaType), ['Intro', 'Verse 1', 'Verse 2']);
  // A slide whose words were cleared here is still not one for the band.
  assert.equal(canRemoveSlide(editSlide(state, 's2', { text: '' }).slides[1]), false);
});

test('the capo view shows the shapes to play and leaves the song alone', () => {
  assert.equal(capoView('[D]Amazing [A/C#]grace', 2, 'D'), '[C]Amazing [G/B]grace');
  assert.equal(capoKey(2, 'D'), 'C');
  assert.equal(capoView('[D]Amazing', 0, 'D'), '[D]Amazing');
  assert.equal(capoKey(2, ''), '');
});

test('the coloured layer is the text, letter for letter', () => {
  const raw = '[Verse 1]\n[C]Amazing [D/F#]grace [sic]\n{c: Softly}\nIntro: G - Dm7\nC  G\n\nplain  ';
  const pieces = highlightPieces(raw, { tagged: true });
  assert.equal(pieces.map((p) => p.text).join(''), raw);
  assert.deepEqual(pieces.filter((p) => p.kind === 'tag').map((p) => p.text), ['[Verse 1]']);
  assert.deepEqual(pieces.filter((p) => p.kind === 'cue').map((p) => p.text), ['{c: Softly}']);
  const chords = pieces.filter((p) => p.kind === 'chord').map((p) => p.text);
  assert.deepEqual(chords.filter((c) => c !== '-'), ['[C]', '[D/F#]', 'G', 'Dm7', 'C', 'G']);
  // [C] alone is a chorus tag in a song's tagged words, and a chord on a slide of the editor.
  assert.equal(highlightPieces('[C]', { tagged: true })[0].kind, 'tag');
  assert.equal(highlightPieces('[C]')[0].kind, 'chord');
});
