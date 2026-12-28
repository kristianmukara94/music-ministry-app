// Chords left out of the congregation's slides, and the quick split of a stanza that is cut off. Run with: node --test shared/chords.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CHORD, hasChords, hasSungWords, isBandLine, isBandOnly, isChordLine, mapSungWords, operatorText, splitCutStanza, stripChords, stripFrameChords } from './chords.js';
import { remoteViewSnapshot } from './remote-view.js';
import { initialLiveState } from './live.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8');
const numbered = (n) => Array.from({ length: n }, (_, i) => `Line ${i + 1}`);

test('chord-only lines are recognised', () => {
  for (const line of ['Bb F', 'Gm C C7', 'Am D G C', '  F#m7 | Bbmaj7  ', 'C/E - G (x2)', 'N.C.', '(G) D', '[G] [C]']) assert.equal(isChordLine(line), true, line);
});

test('lyric lines are never chord lines, even when they start with "A", "I" or a chord-like word', () => {
  for (const line of ['A mighty fortress', 'I will sing', 'Am I worthy', 'Be still', 'Amen', 'I', 'Ama namin', 'Dad', '', 'x2', '[x2]', 'BE STILL AND KNOW']) {
    assert.equal(isChordLine(line), false, line);
  }
  const text = 'A new day\nI am here\n\nAmen';
  assert.equal(stripChords(text), text);
  assert.equal(hasChords(text), false);
});

test('chord lines and bracketed chords come out; other brackets and the words stay', () => {
  assert.equal(stripChords('Bb F\nAmazing grace\nGm C C7\nHow sweet the sound'), 'Amazing grace\nHow sweet the sound');
  assert.equal(stripChords('[G] Amaz[F#m7]ing [C/E] grace'), 'Amazing grace');
  assert.equal(stripChords('Sing [x2] to the Lord'), 'Sing [x2] to the Lord');
  assert.equal(stripChords('[G] [C]\nLord'), 'Lord');
  assert.equal(stripChords('Am D G C'), '');
});

test('every way a chord is written is known, and words that start like one are not chords', () => {
  for (const chord of ['C', 'F#m7b5', 'Am7(b5)', 'C6/9', 'Cmaj7#11', 'E7#9', 'Bdim7', 'B°7', 'Am(maj7)', 'Gsus4', 'G7sus4', 'C2', 'D/F#', 'Csus2/E', 'Bbmaj7', 'Cadd9', 'Em7add11', 'A7(#9,b13)', 'Eno3', 'C♯m', 'CΔ7']) assert.ok(CHORD.test(chord), chord);
  for (const word of ['Dad', 'Add', 'Be', 'Amen', 'Ama', 'Bed', 'Face', 'Gabi', 'Ako', 'Ang', 'Dios', 'Emma', 'Go', 'Cebu', 'Eden', 'C/']) assert.equal(CHORD.test(word), false, word);
});

test('nothing written for the band reaches the congregation: annotations, no-chord marks, cues, labelled chords', () => {
  assert.equal(stripChords('[N.C.]Oh [*Rit]Lord [A7(#9,b13)]come [G D]now'), 'Oh Lord come now');
  assert.equal(stripChords('{c: Band only build-up. Drums in the 2nd time.}\nC  G  D\nIntro: G - Dm7\nG / / / | D %\n{key: G}\nLord'), 'Lord');
  for (const line of ['Bridge: over water', 'Tag: Amen', '{Koro}', 'A - men', 'Intro']) {
    assert.equal(isBandLine(line), false, line);
    assert.equal(stripChords(line), line);
  }
});

test('an instrumental slide has nothing to sing; its card says so', () => {
  assert.equal(isBandOnly('{c: Drums in}\n[C]  G'), true);
  assert.equal(isBandOnly('[C]Lord'), false);
  assert.equal(isBandOnly('  '), false);
  assert.equal(hasSungWords('C  G'), false);
  assert.equal(operatorText('{c: Drums in}\n[C] G'), '♪ Drums in · C  G');
  assert.equal(operatorText('[C]Lord\nG'), 'Lord');
  assert.equal(operatorText(undefined), '');
});

test('capitals never reach a chord, where they would make it a word on the screen', () => {
  const upper = (text) => mapSungWords(text, (words) => words.toUpperCase());
  assert.equal(upper('Bb  Asus4\n[Bb]Amaz[Asus4]ing grace\n{c: Drums in}'), 'Bb  Asus4\n[Bb]AMAZ[Asus4]ING GRACE\n{c: Drums in}');
  assert.equal(mapSungWords('[G]straße', (w) => w.toUpperCase()), '[G]straße', 'a line that changes length keeps its chords in place');
});

test('a frame is stripped for song words only, and is the same object with no chords', () => {
  assert.equal(stripFrameChords({ kind: 'lyrics', text: 'G D\nLord' }).text, 'Lord');
  assert.equal(stripFrameChords({ kind: 'pw', slide: { kind: 'lyrics', text: '[G]Lord' } }).slide.text, 'Lord');
  for (const frame of [{ kind: 'lyrics', text: 'Lord' }, { kind: 'text', text: 'G D' }, { kind: 'pw', slide: { kind: 'prayer', text: 'G D' } }]) {
    assert.equal(stripFrameChords(frame), frame);
  }
});

test('the phones get the words without chords; the Stage feed gets them when asked', () => {
  const base = initialLiveState();
  const state = { ...base, outputs: { ...base.outputs, projector: true }, projector: { ...base.projector, live: { kind: 'lyrics', title: 'Song', label: 'Verse 1', text: 'G D\nLord' } } };
  assert.deepEqual(remoteViewSnapshot(state).lines, ['Lord']);
  assert.deepEqual(remoteViewSnapshot(state, Date.now(), { chords: true }).lines, ['G D', 'Lord']);
  assert.match(read('src/output/CastStageView.tsx'), /chords: state\.settings\.stageChords === true/);
  // Chords come out before the text case, which would turn a word such as "am" into a chord.
  const view = read('src/output/ProjectorView.tsx');
  assert.match(view, /const given = useMemo\(\(\) => stripFrameChords\(raw\), \[raw\]\);/);
  assert.ok(view.indexOf('stripFrameChords(raw)') < view.indexOf('applyFrameTextCase(given, textCase)'));
});

test('an oversized stanza is cut into even stanzas of up to six lines, losing no words', () => {
  const sizes = (n) => splitCutStanza(numbered(n).join('\n')).map((p) => p.split('\n').length);
  assert.deepEqual(sizes(8), [4, 4]);
  assert.deepEqual(sizes(12), [6, 6]);
  assert.deepEqual(sizes(7).sort(), [3, 4]);
  assert.deepEqual(sizes(2), [1, 1]);
  for (const size of sizes(23)) assert.ok(size >= 4 && size <= 6);
  assert.deepEqual(splitCutStanza(numbered(23).join('\n')).join('\n').split('\n'), numbered(23));
  assert.equal(splitCutStanza('One line'), null);
  assert.equal(splitCutStanza('G D\nOne line'), null);
});

test('a blank line is where it breaks, and a chord line stays with the lyric line below it', () => {
  assert.deepEqual(splitCutStanza('a1\nb2\nc3\n\nd4\ne5\nf6\ng7\nh8'), ['a1\nb2\nc3', 'd4\ne5\nf6\ng7\nh8']);
  assert.deepEqual(splitCutStanza('C\none\nG\ntwo\nAm\nthree\nF\nfour\nG7'), ['C\none\nG\ntwo', 'Am\nthree\nF\nfour\nG7']);
});
