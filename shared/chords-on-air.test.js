// Chords, instrumental slides and band cues on air: the congregation's screens never show one, and stepping through a song never stops on a
// slide that is only for the band. Run with: node --test shared/chords-on-air.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slidesFor } from './pw.js';
import { stripFrameChords } from './chords.js';
import { firstSungStanza, goLiveNowActions, nextSungStanza, sectionChip } from './lyrics-live.js';
import { followStanza, lyricsFrameAfterEdit } from './live-song.js';
import { lyricsStanzaFrame } from './stage-plan-row.js';
import { lyricBottomOf } from './lyric-area.js';
import { balanceLines, toTitleCase, toUpperWords } from './stage-cue.js';
import { lyricSlides, slidesToSaved, splitStanza } from './lyric-slides.js';
import { parseLyrics } from './lyrics-parser.js';
import { initialLiveState } from './live.js';
import { remoteViewSnapshot } from './remote-view.js';

const stanza = (id, stanzaType, lyricsText) => ({ id, stanzaType, lyricsText });
const plainSong = { id: 1, title: 'Amazing Grace', stanzas: [stanza(1, 'Verse 1', 'Amazing grace, how sweet the sound\nThat saved a wretch like me'), stanza(2, 'Verse 2', "'Twas grace that taught my heart to fear")] };
const chordSong = {
  id: 1,
  title: 'Amazing Grace',
  stanzas: [
    stanza(10, 'Intro', '{c: Piano only}\nG  C  G'),
    stanza(1, 'Verse 1', 'G\n[G]Amazing [C]grace, how [G]sweet the sound\nThat saved a [D/F#]wretch like me'),
    stanza(11, 'Instrumental', '{c: Band only build-up. Drums in the 2nd time.}\nG  D/F#  Em  C'),
    stanza(2, 'Verse 2', "'Twas [G]grace that taught my heart to fear"),
  ],
};
const songCard = { key: 'worship', name: 'Worship', type: 'song', group: 'worship', minutes: 5, arrangement: {}, cues: { lowerThird: false, titleFirst: false, fadeOut: false }, content: { kind: 'song', hymnIds: [1], maxSongs: 6, category: null } };
const CHORD_ON_SCREEN = /\[|\]|\{|\}|\bD\/F#|\bEm\b|Band only|Piano only/;

test('no frame of a song with chords shows the congregation a chord, a band cue or an instrumental line', () => {
  chordSong.stanzas.forEach((s, i) => {
    const shown = stripFrameChords(lyricsStanzaFrame(chordSong, i));
    assert.doesNotMatch(shown.text, CHORD_ON_SCREEN, s.stanzaType);
  });
  assert.equal(stripFrameChords(lyricsStanzaFrame(chordSong, 0)).text, '', 'an intro picked on purpose is an empty slide');
  assert.equal(stripFrameChords(lyricsStanzaFrame(chordSong, 1)).text, plainSong.stanzas[0].lyricsText);
});

test('the phones get no chords; the Stage Mirror gets them when asked', () => {
  const base = initialLiveState();
  const state = { ...base, outputs: { ...base.outputs, projector: true }, projector: { ...base.projector, live: lyricsStanzaFrame(chordSong, 1) } };
  assert.deepEqual(remoteViewSnapshot(state).lines, plainSong.stanzas[0].lyricsText.split('\n'));
  assert.match(remoteViewSnapshot(state, 0, { chords: true }).lines.join('\n'), /\[D\/F#\]wretch/);
});

test('a Praise & Worship card plays the same slides with chords as without: no instrumental slide, the same cuts and places', () => {
  const plain = slidesFor(songCard, { hymns: [plainSong] });
  const chorded = slidesFor(songCard, { hymns: [chordSong] });
  assert.equal(plain.length, 2);
  assert.deepEqual(chorded.map((s) => [s.label, s.top, s.centred]), plain.map((s) => [s.label, s.top, s.centred]));
  assert.deepEqual(chorded.map((slide) => stripFrameChords({ kind: 'pw', slide }).slide.text), plain.map((s) => s.text));
  assert.match(chorded[0].text, /\[C\]grace/, 'the slide keeps its chords for the Stage Mirror');
  assert.deepEqual(chorded.map((s) => s.position), [1, 3], 'a slide still knows its stanza');
  // The lower third measures the words the congregation sees.
  assert.equal(lyricBottomOf({ kind: 'pw', slide: chorded[0] }), lyricBottomOf({ kind: 'pw', slide: plain[0] }));
});

test('a long verse with chords is cut where it would be without them', () => {
  const words = Array.from({ length: 14 }, (_, i) => `Line number ${i + 1} of a very long verse to sing`);
  const plain = { ...plainSong, stanzas: [stanza(1, 'Verse 1', words.join('\n'))] };
  const chorded = { ...plainSong, stanzas: [stanza(1, 'Verse 1', words.map((w) => `G        C\n${w}`).join('\n'))] };
  const a = slidesFor(songCard, { hymns: [plain] });
  const b = slidesFor(songCard, { hymns: [chorded] });
  assert.ok(a.length > 1);
  assert.deepEqual(b.map((slide) => stripFrameChords({ kind: 'pw', slide }).slide.text), a.map((s) => s.text));
});

test('GO LIVE NOW opens on the first sung slide, and stepping passes over the instrumental ones', () => {
  assert.equal(firstSungStanza(chordSong.stanzas), 1);
  assert.equal(goLiveNowActions({ hymn: chordSong })[0].frame.label, 'Verse 1');
  assert.equal(goLiveNowActions({ hymn: { ...chordSong, stanzas: [chordSong.stanzas[0]] } }), null, 'a song with nothing to sing blanks no screen');
  assert.equal(nextSungStanza(chordSong.stanzas, 1, 1), 3);
  assert.equal(nextSungStanza(chordSong.stanzas, 3, -1), 1);
  assert.equal(nextSungStanza(chordSong.stanzas, 1, -1), 1, 'nothing to sing before it');
  assert.equal(nextSungStanza(chordSong.stanzas, 3, 1), 3);
  assert.equal(nextSungStanza(chordSong.stanzas, -1, 1), 1);
});

test('chips name the new sections', () => {
  assert.deepEqual(sectionChip('Intro'), { label: 'IN', kind: 'Band' });
  assert.deepEqual(sectionChip('Instrumental 2'), { label: 'INST2', kind: 'Band' });
  assert.deepEqual(sectionChip('Interlude'), { label: 'INT', kind: 'Band' });
  assert.deepEqual(sectionChip('Pre-Chorus'), { label: 'PC', kind: 'Pre-Chorus' });
});

test('slides added for the band while a song is live leave the same words on screen', () => {
  const live = lyricsStanzaFrame(plainSong, 1);
  const { frame, moved } = lyricsFrameAfterEdit(live, chordSong);
  assert.equal(frame.label, 'Verse 2');
  assert.equal(frame.song.position, 3);
  assert.equal(moved, false);
  // And when they are taken out again.
  const back = lyricsFrameAfterEdit(lyricsStanzaFrame(chordSong, 3), plainSong);
  assert.deepEqual([back.frame.label, back.frame.song.position], ['Verse 2', 1]);
  // A stanza split in two keeps the place, as before: the first half.
  const split = { ...plainSong, stanzas: [stanza(1, 'Verse 1', 'Amazing grace, how sweet the sound'), stanza(3, 'Verse 1', 'That saved a wretch like me'), plainSong.stanzas[1]] };
  assert.equal(followStanza({ position: 0, count: 2, label: 'Verse 1', text: plainSong.stanzas[0].lyricsText }, split.stanzas).position, 0);
});

test("the slide editor's tools keep the chords chords", () => {
  const text = 'Bb  F/A\n[Bb]amazing [F/A]grace how sweet the sound';
  for (const next of [toUpperWords(text), toTitleCase(text), balanceLines(text, 2), balanceLines('Bb      F/A\namazing grace how sweet the sound', 3)]) {
    assert.doesNotMatch(stripFrameChords({ kind: 'lyrics', text: next }).text, /\[|Bb|BB|F\/A/, next);
    assert.match(stripFrameChords({ kind: 'lyrics', text: next }).text.replace(/\s+/g, ' '), /^amazing grace how sweet the sound$/i);
  }
  assert.equal(balanceLines('Sample\nSlide\nLine Two', 2), 'Sample Slide\nLine Two');
});

test('the song form cuts a verse by its words: chords take no lines, and stay with the words below them', () => {
  const lines = ['G', 'one', 'C', 'two', 'three', 'four', 'D', 'five', 'six', 'G'];
  assert.deepEqual(splitStanza(lines), [['G', 'one', 'C', 'two', 'three'], ['four', 'D', 'five', 'six', 'G']]);
  assert.deepEqual(splitStanza(['one', 'two', 'three', 'four'].flatMap((w) => ['G  C  D  Em', w])).length, 1);
  const wide = `[G]${'word [C]'.repeat(8)}end`;
  assert.equal(splitStanza([wide, wide, wide, wide]).length, 1, 'chord names do not make a line longer');
  const { slides, errors } = lyricSlides('[Intro]\nG  C\n\n[V1]\n[G]Lord\n\n[Instrumental]\n{c: Drums}\nG');
  assert.deepEqual(errors, []);
  assert.deepEqual(parseLyrics(slidesToSaved(slides)).stanzas.map((s) => [s.stanzaType, s.lyricsText]), [['Intro', 'G  C'], ['Verse 1', '[G]Lord'], ['Instrumental', '{c: Drums}\nG']]);
});
