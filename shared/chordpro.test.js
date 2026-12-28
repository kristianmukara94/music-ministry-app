// ChordPro: moving chords to another key, charts to inline chords, the band's cues, and the lead sheet's layout.
// Run with: node --test shared/chordpro.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bandCueOf, chordRows, chordSheetToChordPro, chordsIn, detectKey, keyFit, mergeChordLine, normalizeChordText, rechordPages, semitonesBetween, transposeChord,
  transposeText, withBandCue, withoutBandCue, withoutChords,
} from './chordpro.js';
import { hasSungWords, stripChords } from './chords.js';

test('a chord moves to another key: C up two is D', () => {
  const up = (chord, n, key) => transposeChord(chord, n, key);
  assert.equal(up('C', 2, 'C'), 'D');
  assert.equal(up('D/F#', 2, 'D'), 'E/G#');
  assert.equal(up('Bbmaj7', 2, 'F'), 'Cmaj7');
  assert.equal(up('Bbmaj7', -1, 'Bb'), 'Amaj7');
  assert.equal(up('Gsus4', 5, 'G'), 'Csus4');
  assert.equal(up('Am7', 1, 'G'), 'Bbm7');
  assert.equal(up('F#m7b5', 1, 'E'), 'Gm7b5');
  assert.equal(up('C6/9', 2, 'C'), 'D6/9');
  assert.equal(up('Am7(b5)', 2, 'C'), 'Bm7(b5)');
  assert.equal(up('C', 0, 'C'), 'C');
  assert.equal(up('C', 12, 'C'), 'C');
  assert.equal(up('Lord', 2, 'C'), 'Lord');
});

test('sharps or flats follow the key the song lands in', () => {
  // G up one is Ab: a flat key. G down one is F#: a sharp key.
  assert.deepEqual(['G', 'C', 'D', 'Em'].map((c) => transposeChord(c, 1, 'G')), ['Ab', 'Db', 'Eb', 'Fm']);
  assert.deepEqual(['G', 'C', 'D', 'Em'].map((c) => transposeChord(c, -1, 'G')), ['F#', 'B', 'C#', 'D#m']);
  // A chord from outside the key keeps its place in it: the flat seventh of C becomes the flat seventh of A.
  assert.equal(transposeChord('Bb', -3, 'C'), 'G');
  assert.equal(transposeChord('Eb', 4, 'C'), 'G');
  assert.equal(transposeChord('F#dim', 2, 'C'), 'G#dim');
  // With no key given, a flat stays a flat and the rest are sharps.
  assert.equal(transposeChord('Bb', 3), 'Db');
  assert.equal(transposeChord('C', 1), 'C#');
});

test('twelve steps, or a move there and back, give the song as it was', () => {
  const song = 'G  D/F#  Em7\n[G]Amazing [C/G]grace how [G]sweet the [Dsus4]sound';
  let text = song;
  let key = 'G';
  for (const [n, next] of [[5, 'C'], [-2, 'Bb'], [-3, 'G']]) {
    text = transposeText(text, n, { fromKey: key });
    key = next;
  }
  assert.deepEqual(chordsIn(text), chordsIn(song));
  assert.equal(stripChords(text), stripChords(song));
});

test('a whole song moves; section tags, words, repeat marks and band cues stay', () => {
  const raw = '[Intro]\n| C  G/B | Am  F | (x2)\n\n[C]\n[C]Praise Him, [G/B]praise [Am7]Him\n\n[Instrumental]\nC  G  D\n\n[B]\n{c: Band only build-up. Drums in the 2nd time.}\nA mighty [Fsus2]fortress [x2]\n[N.C.]Amen';
  assert.equal(
    transposeText(raw, 2, { fromKey: 'C', tagged: true }),
    '[Intro]\n| D  A/C# | Bm G | (x2)\n\n[C]\n[D]Praise Him, [A/C#]praise [Bm7]Him\n\n[Instrumental]\nD  A  E\n\n[B]\n{c: Band only build-up. Drums in the 2nd time.}\nA mighty [Gsus2]fortress [x2]\n[N.C.]Amen',
  );
  assert.equal(transposeText('[Chorus]\n[Bridge 2]', 3, { tagged: true }), '[Chorus]\n[Bridge 2]');
  assert.equal(transposeText('Intro: G - Dm7', 2, { fromKey: 'G' }), 'Intro: A - Em7');
});

test('in tagged lyrics a lone bracketed chord never turns into a section tag', () => {
  assert.equal(transposeText('[V1]\n[Bb]\nLord', 2, { fromKey: 'Bb', tagged: true }), '[V1]\nC\nLord');
});

test('chords above the words keep their columns when a name gets longer', () => {
  const moved = transposeText('G         C         D\nAmazing grace how sweet', 1, { fromKey: 'G' });
  assert.equal(moved, 'Ab        Db        Eb\nAmazing grace how sweet');
  assert.equal(transposeText('G C D', 1, { fromKey: 'G' }), 'Ab Db Eb');
});

test('the key is read from the chords', () => {
  assert.equal(detectKey(['G', 'C', 'G', 'D', 'G']), 'G');
  assert.equal(detectKey(['C', 'F', 'C', 'G', 'Am', 'F', 'G', 'C']), 'C');
  assert.equal(detectKey(['Am', 'F', 'C', 'G', 'Am', 'E7', 'Am']), 'Am');
  assert.equal(detectKey(['Em', 'C', 'G', 'D/F#', 'Em']), 'Em');
  assert.equal(detectKey(['Bb', 'Eb', 'Bb', 'F7', 'Gm', 'Eb', 'F', 'Bb']), 'Bb');
  assert.equal(detectKey(['D', 'A/C#', 'Bm7', 'G', 'A', 'D']), 'D');
  // It starts in F, and goes up to G and then to A for the last verses.
  const verse = (n) => ['F', 'Bb', 'F', 'C7', 'F', 'F7', 'Bb', 'F', 'Dm', 'C7', 'F'].map((c) => transposeChord(c, n));
  assert.equal(detectKey([...verse(0), ...verse(0), ...verse(2), ...verse(2), ...verse(4)]), 'F');
  assert.equal(detectKey(['G']), '');
  assert.equal(detectKey([]), '');
  assert.equal(keyFit(['G', 'C', 'D', 'Em'], 'G'), 1);
  assert.equal(keyFit(['Am', 'E7', 'F', 'B'], 'Am'), 0.75);
  assert.equal(keyFit(['F', 'Bb', 'C7', 'Dm'], 'D'), 0);
  assert.deepEqual([keyFit(['G'], ''), keyFit([], 'G')], [0, 0]);
  assert.equal(detectKey('[G]Amazing [C]grace how [G]sweet the [D]sound [G]'), 'G');
});

test('the way between two keys is the short one', () => {
  assert.equal(semitonesBetween('C', 'D'), 2);
  assert.equal(semitonesBetween('D', 'C'), -2);
  assert.equal(semitonesBetween('C', 'F#'), 6);
  assert.equal(semitonesBetween('C', 'G'), -5);
  assert.equal(semitonesBetween('', 'G'), 0);
});

test('a chord line above the words goes in at its own columns', () => {
  assert.equal(mergeChordLine('G       C          G', 'Amazing grace, how sweet'), '[G]Amazing [C]grace, how [G]sweet');
  assert.equal(mergeChordLine('   C', 'Hallelujah'), 'Hal[C]lelujah');
  assert.equal(mergeChordLine('G      D/F#    Em  C', 'the sound'), '[G]the sou[D/F#]nd [Em] [C]');
  assert.equal(mergeChordLine('        G', '    that saved'), 'that [G]saved');
  assert.equal(mergeChordLine('', 'Lord'), 'Lord');
  assert.equal(mergeChordLine('G    (x2)', 'Lord, Lord'), '[G]Lord, [*x2]Lord');
});

test('tabs and accents do not move a chord off its syllable', () => {
  assert.equal(mergeChordLine('\tG', 'Purihin ang Diyos'), 'Purihin [G]ang Diyos');
  // "ó" written as two characters takes one column.
  assert.equal(mergeChordLine('     G', 'Loób ko'.normalize('NFD')), 'Loób [G]ko');
  assert.equal(mergeChordLine('          C', 'It’s your breath'), 'It’s your [C]breath');
});

test('a chart becomes inline chords; an intro stays a chord line; tags and blank lines stay', () => {
  const chart = '[Intro]\nG  C  G\n\n[Verse 1]\nG         C\nAmazing grace\n\nD\nhow sweet\n[Chorus]\n[C] [G]\nEm\nC\nPraise';
  assert.equal(chordSheetToChordPro(chart), '[Intro]\nG  C  G\n\n[Verse 1]\n[G]Amazing gr[C]ace\n\n[D]how sweet\n[Chorus]\nC  G\nEm\n[C]Praise');
  const inline = '[V1]\n[G]Amazing [C]grace';
  assert.equal(chordSheetToChordPro(inline), inline);
});

test('stripping a chart gives exactly the words that were under it', () => {
  const words = 'Amazing grace, how sweet the sound\nThat saved a wretch like me';
  const chart = 'G              C          G\nAmazing grace, how sweet the sound\n          Em           D\nThat saved a wretch like me';
  assert.equal(stripChords(chordSheetToChordPro(chart)), words);
});

test("a band cue is set, read, replaced and taken away, and never reaches the congregation's words", () => {
  const text = 'C  G  D';
  const cued = withBandCue(text, 'Band only build-up. Drums in the 2nd time.');
  assert.equal(cued, '{c: Band only build-up. Drums in the 2nd time.}\nC  G  D');
  assert.equal(bandCueOf(cued), 'Band only build-up. Drums in the 2nd time.');
  assert.equal(withoutBandCue(cued), text);
  assert.equal(withBandCue(cued, ''), text);
  assert.equal(bandCueOf(withBandCue(cued, 'Soft {pads}\nonly')), 'Soft pads only');
  assert.equal(stripChords(cued), '');
  assert.equal(hasSungWords(cued), false);
  assert.equal(withBandCue('', 'Drums'), '{c: Drums}');
});

test('a slide is saved with plain chord lines and no blank lines', () => {
  assert.equal(normalizeChordText('[C] [G/B] [Am]\n\nLord  \n[B]\n'), 'C  G/B  Am\nLord\nB');
  assert.equal(normalizeChordText('[C]Lord'), '[C]Lord');
});

test('removing the chords drops instrumental sections and keeps every word', () => {
  assert.equal(withoutChords('[Intro]\nG  C\n\n[V1]\n[G]Amazing [C]grace\n\nD\nHow sweet\n\n[Instrumental]\n{c: Drums in}\nG'), '[V1]\nAmazing grace\n\nHow sweet');
  assert.equal(withoutChords('G\nLord'), 'Lord');
});

test('the lead sheet has each chord above its own syllable, before and after a move', () => {
  const rows = chordRows('{c: Softly}\nG  C\n[G]Amaz[C/G]ing grace\n      D\nhow   sweet');
  assert.deepEqual(rows, [
    { kind: 'cue', text: 'Softly' },
    { kind: 'chords', chords: ['G', 'C'] },
    { kind: 'lyric', words: [[{ chord: 'G', text: 'Amaz' }, { chord: 'C/G', text: 'ing ' }], [{ chord: null, text: 'grace' }]] },
    { kind: 'lyric', words: [[{ chord: null, text: 'how   ' }], [{ chord: 'D', text: 'sweet' }]] },
  ]);
  const shape = (text) => chordRows(text).filter((r) => r.kind === 'lyric').map((r) => r.words.map((w) => w.map((p) => [Boolean(p.chord), p.text])));
  const song = '[G]Amaz[C/G]ing [D]grace';
  assert.deepEqual(shape(transposeText(song, 3, { fromKey: 'G' })), shape(song));
});

test("a slide cut of the plain words gets its chords back, or nothing when the words differ", () => {
  const text = 'G  C\n[G]Amazing grace\nhow [D]sweet\nC\nthe sound\nG';
  assert.deepEqual(rechordPages(text, ['Amazing grace', 'how sweet\nthe sound']), ['G  C\n[G]Amazing grace', 'how [D]sweet\nC\nthe sound\nG']);
  assert.equal(rechordPages(text, ['Amazing grace', 'how bitter']), null);
  assert.equal(rechordPages(text, ['Amazing grace']), null);
});
