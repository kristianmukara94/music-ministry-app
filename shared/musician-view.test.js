// What the laptop sends the Musicians View: the access code, the live song with its chords, what comes next, and the song list. The live state is
// built with the app's own reducer. Run with: node --test shared/musician-view.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initialLiveState, liveReducer } from './live.js';
import { setlistStanzaFrame } from './lyrics-live.js';
import { lyricsStanzaFrame, songTitleFrame } from './stage-plan-row.js';
import { slidesFor } from './pw.js';
import { stripFrameChords } from './chords.js';
import { snapshotForRole } from './remote-view.js';
import { MUSICIAN_PORT, musicianCode, musicianSnapshot, musicianSong, newMusicianCode, sanitizeMusicianView, songsOpenTo, validateMusicianPatch } from './musician-view.js';

const stanza = (id, stanzaType, lyricsText) => ({ id, stanzaType, lyricsText });
const GRACE = {
  id: 1,
  title: 'Amazing Grace',
  composer: 'John Newton',
  musicalKey: 'G',
  stanzas: [
    stanza(10, 'Intro', '{c: Piano only}\nG  C  G'),
    stanza(11, 'Verse 1', '[G]Amazing [C]grace, how [G]sweet the sound\nThat saved a [D/F#]wretch like me'),
    stanza(12, 'Chorus', 'Praise [C]God, praise [G]God'),
    stanza(13, 'Instrumental', 'G  D/F#  Em  C'),
    stanza(14, 'Verse 2', "'Twas [G]grace that taught my heart to fear"),
  ],
};
const PLAIN = { id: 2, title: 'Holy, Holy, Holy', composer: '', musicalKey: '', stanzas: [stanza(20, 'Verse 1', 'Holy, holy, holy! Lord God Almighty')] };
const KEYED = { id: 3, title: 'Abide with Me', composer: '', musicalKey: 'Eb', stanzas: [stanza(30, 'Verse 1', 'Abide with me; fast falls the eventide')] };
const HYMNS = [GRACE, PLAIN, KEYED];

const library = (over = {}) => ({
  song: (id) => HYMNS.find((h) => h.id === id) ?? null,
  plan: () => ({ name: 'Sunday 8 AM', language: 'en' }),
  session: () => null,
  setlists: () => [],
  rev: () => 4,
  ...over,
});

const queue = [
  { id: 'a', label: 'Amazing Grace', block: 'intro', module: 'lyrics', sourceId: '1', slot: null },
  { id: 'b', label: 'For Ana Santos, private intention', block: 'word', module: 'notes', sourceId: '77' },
  { id: 'c', label: 'Abide with Me', block: 'end', module: 'lyrics', sourceId: '3', slot: null },
  { id: 'd', label: 'A song that is gone', block: 'end', module: 'lyrics', sourceId: '99', slot: null },
];

const show = (state, frame) => liveReducer(state, { type: 'projector/show', source: 'MASS_QUEUE', frame });
function massState(frame) {
  let state = { ...initialLiveState(), queue, queuePlanId: 5, queueCursor: 0 };
  state = liveReducer(state, { type: 'output/set', output: 'projector', on: true });
  return frame ? show(state, frame) : state;
}

test('an access code is 8 unmistakable characters, and is read however it is typed', () => {
  let n = 0;
  const code = newMusicianCode((max) => (n += 7) % max);
  assert.match(code, /^[A-HJKMNP-Z2-9]{8}$/);
  assert.equal(musicianCode(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `), code);
  for (const bad of [null, undefined, '', 'ABCD', 'ABCDEFGHJ', 'ABCDEFG0', 'ABCDEFGI', {}, 12345678]) assert.equal(musicianCode(bad), null, String(bad));
});

test('the settings start off with no code, and a bad saved value falls back', () => {
  assert.deepEqual(sanitizeMusicianView(undefined), { enabled: false, port: MUSICIAN_PORT, token: null });
  assert.deepEqual(sanitizeMusicianView({ enabled: 'yes', port: 80, token: 'short' }), { enabled: false, port: MUSICIAN_PORT, token: null });
  assert.deepEqual(sanitizeMusicianView({ enabled: true, port: 9100, token: 'ABCDEFGH' }), { enabled: true, port: 9100, token: 'ABCDEFGH' });
});

test('the page needs a port of its own', () => {
  const viewers = { primary: { port: 8787 }, secondary: { port: 8788 } };
  assert.throws(() => validateMusicianPatch({ port: 8787 }, viewers), /its own port/);
  assert.throws(() => validateMusicianPatch({ port: 8788 }, viewers), /its own port/);
  assert.throws(() => validateMusicianPatch({ port: 80 }, viewers), /number from/);
  assert.throws(() => validateMusicianPatch({ enabled: 1 }, viewers));
  assert.throws(() => validateMusicianPatch(null, viewers));
  validateMusicianPatch({ enabled: true }, viewers);
  validateMusicianPatch({ port: 8789 }, viewers);
});

test('the live verse comes with its chords, the intro the projector skipped, and what follows', () => {
  const snap = musicianSnapshot(massState(lyricsStanzaFrame(GRACE, 1)), library());
  assert.equal(snap.status, 'song');
  assert.equal(snap.onAir, true);
  assert.deepEqual(snap.song, { id: 1, title: 'Amazing Grace', key: 'G', chords: true });
  assert.equal(snap.now.label, 'Verse 1');
  assert.match(snap.now.text, /\[D\/F#\]wretch/);
  assert.deepEqual(snap.lead, [{ label: 'Intro', text: '{c: Piano only}\nG  C  G' }], 'the band sees the intro, with its cue');
  assert.deepEqual(snap.ahead.map((s) => s.label), ['Chorus']);
  assert.equal(snap.rev, 4);
});

test('an instrumental between two sections is shown before the next sung one', () => {
  const snap = musicianSnapshot(massState(lyricsStanzaFrame(GRACE, 2)), library());
  assert.deepEqual(snap.ahead.map((s) => s.label), ['Instrumental', 'Verse 2']);
  assert.deepEqual(snap.lead, []);
  const last = musicianSnapshot(massState(lyricsStanzaFrame(GRACE, 4)), library());
  assert.deepEqual(last.lead.map((s) => s.label), ['Instrumental']);
  assert.deepEqual(last.ahead, []);
  assert.equal(last.nextSong.title, 'Abide with Me', 'the next song of the plan, past the reading between them');
});

test('on the title card of a song the whole opening is still ahead', () => {
  const snap = musicianSnapshot(massState(songTitleFrame(GRACE, 'Entrance')), library());
  assert.equal(snap.status, 'song');
  assert.equal(snap.now, null);
  assert.deepEqual(snap.ahead.map((s) => s.label), ['Intro', 'Verse 1']);
});

test('blackout keeps the band in place; a projector that is off is said so', () => {
  let state = massState(lyricsStanzaFrame(GRACE, 2));
  state = liveReducer(state, { type: 'projector/blackout' });
  const dark = musicianSnapshot(state, library());
  assert.deepEqual([dark.status, dark.dark, dark.now.label], ['song', true, 'Chorus']);
  const off = show({ ...initialLiveState(), queue, queuePlanId: 5, queueCursor: 0 }, lyricsStanzaFrame(GRACE, 2));
  const practice = musicianSnapshot(off, library());
  assert.deepEqual([practice.status, practice.onAir], ['song', false]);
});

test('a song with no chords comes as clean words, with its key when one is saved', () => {
  const bare = musicianSnapshot(massState(lyricsStanzaFrame(PLAIN, 0)), library());
  assert.deepEqual(bare.song, { id: 2, title: 'Holy, Holy, Holy', key: '', chords: false });
  const keyed = musicianSnapshot(massState(lyricsStanzaFrame(KEYED, 0)), library());
  assert.deepEqual(keyed.song, { id: 3, title: 'Abide with Me', key: 'Eb', chords: false });
});

test('a reading, a prayer or an announcement is only "other": none of its words or titles are sent', () => {
  for (const frame of [
    { kind: 'text', title: 'For Ana Santos', text: 'private intention for the sick', bg: null },
    { kind: 'psalm', title: 'Psalm 23', response: 'The Lord is my shepherd.', pages: ['One.'], index: 0 },
    { kind: 'welcome' },
  ]) {
    const snap = musicianSnapshot(massState(frame), library());
    assert.deepEqual([snap.status, snap.song, snap.now], ['other', null, null], frame.kind);
    assert.doesNotMatch(JSON.stringify(snap), /Ana Santos|private intention|shepherd/, frame.kind);
  }
  assert.equal(musicianSnapshot(massState(), library()).status, 'idle');
});

test('the song list is the songs of the plan, in order, without the ones that are gone', () => {
  const snap = musicianSnapshot(massState(lyricsStanzaFrame(GRACE, 1)), library());
  assert.deepEqual(snap.lists.map((l) => [l.kind, l.name, l.songs.map((s) => s.title)]), [['mass', 'Sunday 8 AM', ['Amazing Grace', 'Abide with Me']]]);
  assert.deepEqual([...songsOpenTo(snap)].sort(), [1, 3]);
});

const SEGMENTS = [
  { key: 'worship', name: 'Worship', type: 'song', group: 'worship', minutes: 5, arrangement: { 1: ['11', '12', '14', '12'] }, cues: { lowerThird: false, titleFirst: false, fadeOut: false }, content: { kind: 'song', hymnIds: [1, 2], maxSongs: 6, category: null } },
  { key: 'word', name: 'Word', type: 'scripture', group: 'word', minutes: 5, arrangement: {}, cues: { lowerThird: false, titleFirst: false, fadeOut: false }, content: { kind: 'scripture' } },
  { key: 'closing', name: 'Closing', type: 'song', group: 'closing', minutes: 5, arrangement: {}, cues: { lowerThird: false, titleFirst: false, fadeOut: false }, content: { kind: 'song', hymnIds: [3], maxSongs: 6, category: null } },
];
const pwLibrary = library({ session: () => ({ name: 'Friday Praise', segments: SEGMENTS }) });
/** The live state with slide `index` of the lineup card `key` on screen, as the Praise & Worship console sends it. */
function pwState(key, index) {
  const segment = SEGMENTS.find((s) => s.key === key);
  const slides = slidesFor(segment, { hymns: segment.content.hymnIds.map((id) => HYMNS.find((h) => h.id === id)) });
  let state = liveReducer(initialLiveState(), { type: 'output/set', output: 'projector', on: true });
  state = liveReducer(state, { type: 'pw/load', sessionId: 9 });
  state = liveReducer(state, { type: 'pw/cursor', segmentKey: key, slide: index, now: 1 });
  return { slides, state: show(state, { kind: 'pw', slide: slides[index], segmentName: segment.name, type: 'song', index, total: slides.length }) };
}

test('a chorus that is repeated in a lineup is followed from its own place, not from the first one', () => {
  const { slides } = pwState('worship', 0);
  const grace = slides.map((s, i) => [s.label, i]).filter(([, i]) => slides[i].hymnId === 1);
  assert.deepEqual(grace.map(([label]) => label), ['Verse 1', 'Chorus', 'Verse 2', 'Chorus']);
  const first = musicianSnapshot(pwState('worship', grace[1][1]).state, pwLibrary);
  assert.deepEqual([first.now.label, first.ahead.map((s) => s.label)], ['Chorus', ['Verse 2']]);
  const second = musicianSnapshot(pwState('worship', grace[3][1]).state, pwLibrary);
  assert.deepEqual([second.now.label, second.ahead], ['Chorus', []]);
  assert.equal(second.nextSong.title, 'Holy, Holy, Holy', 'the next song on the same card');
});

test('the last song of a card is followed by the first of the next card with songs', () => {
  const { slides } = pwState('worship', 0);
  const snap = musicianSnapshot(pwState('worship', slides.findIndex((s) => s.hymnId === 2)).state, pwLibrary);
  assert.equal(snap.song.title, 'Holy, Holy, Holy');
  assert.equal(snap.nextSong.title, 'Abide with Me');
  assert.deepEqual(snap.lists.map((l) => [l.kind, l.songs.map((s) => [s.title, s.part])]), [
    ['pw', [['Amazing Grace', 'Worship'], ['Holy, Holy, Holy', 'Worship'], ['Abide with Me', 'Closing']]],
  ]);
});

test('a song sent from a setlist is followed by the next one in it', () => {
  const setlists = () => [{ id: 7, name: 'Practice', date: '2027-01-02', entries: [{ hymnId: 2 }, { hymnId: 1, deleted: true }, { hymnId: 3 }] }];
  const state = show(liveReducer(initialLiveState(), { type: 'output/set', output: 'projector', on: true }), setlistStanzaFrame(PLAIN, 0, { id: 7, index: 0, count: 3 }));
  const snap = musicianSnapshot(state, library({ setlists }));
  assert.equal(snap.nextSong.title, 'Abide with Me');
  assert.deepEqual(snap.lists.map((l) => [l.kind, l.name, l.songs.length]), [['setlist', 'Practice', 2]]);
});

test('a whole song has every section, with the place the live slide names', () => {
  const song = musicianSong(GRACE);
  assert.deepEqual(song.sections.map((s) => [s.label, s.position]), [['Intro', 0], ['Verse 1', 1], ['Chorus', 2], ['Instrumental', 3], ['Verse 2', 4]]);
  assert.equal(song.key, 'G');
  assert.equal(musicianSong({ ...GRACE, deletedAt: '2027-01-01' }), null);
  assert.equal(musicianSong(null), null);
});

test('the same live slide gives the projector and the operator phones no chord at all', () => {
  const state = massState(lyricsStanzaFrame(GRACE, 1));
  assert.match(JSON.stringify(musicianSnapshot(state, library())), /D\/F#/);
  assert.doesNotMatch(JSON.stringify(stripFrameChords(state.projector.live)), /D\/F#|Piano only|\[G\]/);
  for (const role of ['primary', 'secondary']) assert.doesNotMatch(JSON.stringify(snapshotForRole(role, state)), /\[G\]|\{c:|D\/F#|Piano only/, role);
});

test('chords never go through the cloud sync: it knows nothing of the Musicians View', () => {
  for (const file of ['../electron/song-sync.js', '../electron/plan-sync.js']) {
    assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), 'utf8'), /musician/i, file);
  }
});
