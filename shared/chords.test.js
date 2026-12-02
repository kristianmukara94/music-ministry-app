// Chords left out of the congregation's slides, and the quick split of a stanza that is cut off. Run with: node --test shared/chords.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hasChords, isChordLine, splitCutStanza, stripChords, stripFrameChords } from './chords.js';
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
