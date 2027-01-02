// The key and intro chords on a printed lineup (shared/lineup-chords.js), and how the handout prints them. Synthetic songs only.
// Run with: node --test shared/lineup-chords.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAX_INTRO_CHORDS, extractLineupChordInfo } from './lineup-chords.js';
import { massPrintLineup, pwPrintLineup, setlistPrintLineup } from './print-lineup.js';
import { checkPrintJob, fitDensity, lineupDocument } from './print-lineup-html.js';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const song = (musicalKey, ...stanzas) => ({ musicalKey, stanzas: stanzas.map(([stanzaType, lyricsText]) => ({ stanzaType, lyricsText })) });
const VERSE = ['Verse 1', '[G]Sample words to [D]sing\n[Em]Sample words a[C]gain'];
const introOf = (...args) => extractLineupChordInfo(song(...args))?.intro ?? null;

test('an [Intro] slide of ChordPro chords: the brackets go and the separators are evened out', () => {
  assert.deepEqual(extractLineupChordInfo(song('G', ['Intro', '[G] [D] [Em] [C]'], VERSE)), { key: 'G', intro: 'G – D – Em – C' });
  assert.equal(introOf('G', ['Intro', 'G  D  Em  C'], VERSE), 'G – D – Em – C');
  assert.equal(introOf('G', ['Intro', '| G | D/F# | Em7 - C |'], VERSE), 'G – D/F# – Em7 – C');
  assert.equal(introOf('G', ['Intro', '{c: Softly, piano only}\n[G] [D]'], VERSE), 'G – D', 'a note to the band is no chord');
  assert.equal(introOf('G', ['Intro', '[G]Ooh [D]ooh [C]ooh'], VERSE), 'G – D – C', 'chords over hummed words count');
});

test('an "Intro:" line or band cue inside another slide', () => {
  assert.equal(introOf('G', ['Verse 1', 'Intro: G D Em C\n[G]Sample words']), 'G – D – Em – C');
  assert.equal(introOf('G', ['Verse 1', '{c: Intro: G - D - Em - C}\n[G]Sample words']), 'G – D – Em – C');
  assert.equal(introOf('G', ['Verse 1', 'Intro - [G] [D]\n[G]Sample words']), 'G – D');
  assert.equal(introOf('G', ['Verse 1', 'Intro: G D Em C (x2) slowly\nSample words']), 'G – D – Em – C', 'repeat marks and notes are trimmed');
});

test('an intro over several lines is one run of chords', () => {
  assert.equal(introOf('G', ['Intro', 'G  D  Em  C\nG  D  C'], VERSE), 'G – D – Em – C – G – D – C');
  assert.equal(introOf('G', ['Verse 1', 'Intro: G D Em C\n       G D C\n\n[G]Sample words']), 'G – D – Em – C – G – D – C');
  assert.equal(introOf('G', ['Verse 1', 'Intro: G D\nEm      C\nSample words']), 'G – D', 'chords straight above words belong to the words');
});

test('a leading instrumental slide is the intro; one later in the song is not', () => {
  assert.equal(introOf('G', ['Instrumental', 'G  C  D'], VERSE), 'G – C – D');
  assert.equal(introOf('G', VERSE, ['Instrumental', 'G  C  D']), null);
  assert.equal(introOf('G', ['Outro', 'G  C  D'], VERSE), null);
});

test('words are never taken for chords', () => {
  for (const line of ['Intro: A cappella', 'Intro: Am I alone', 'Intro', 'Intro: drums only', 'Introibo ad altare Dei', 'Introduction']) {
    assert.equal(introOf('G', ['Verse 1', `${line}\nSample words`]), null, line);
  }
  assert.equal(introOf('G', ['Intro', 'Sample spoken welcome'], ['Verse 1', 'Sample words']), null);
});

test('a song with no chords and no key gives null, so nothing is printed for it', () => {
  assert.equal(extractLineupChordInfo(song('', ['Verse 1', 'Sample words'])), null);
  assert.equal(extractLineupChordInfo(song('None', ['Verse 1', 'Sample words'])), null);
  for (const nothing of [null, undefined, {}, { stanzas: null }, song(null)]) assert.equal(extractLineupChordInfo(nothing), null);
});

test('a song with only a key, and one with only an intro', () => {
  assert.deepEqual(extractLineupChordInfo(song('Bb', ['Verse 1', 'Sample words'])), { key: 'Bb', intro: null });
  // One chord is too little to say what key the song is in.
  assert.deepEqual(extractLineupChordInfo(song('', ['Intro', 'G'], ['Verse 1', 'Sample words'])), { key: null, intro: 'G' });
});

test('a song with chords and no saved key prints the likely one', () => {
  assert.deepEqual(extractLineupChordInfo(song('', ['Intro', 'G  D  Em  C'], VERSE)), { key: 'G', intro: 'G – D – Em – C' });
  assert.equal(extractLineupChordInfo(song('A', ['Intro', 'G  D  Em  C'], VERSE)).key, 'A', 'the saved key always wins');
});

test('a transposed song prints its new key and intro, spelled as that key writes them', () => {
  const g = song('G', ['Intro', 'G  D/F#  Em  C'], VERSE);
  assert.deepEqual(extractLineupChordInfo(g, { semitones: 2 }), { key: 'A', intro: 'A – E/G# – F#m – D' });
  assert.deepEqual(extractLineupChordInfo(g, { semitones: -2 }), { key: 'F', intro: 'F – C/E – Dm – Bb' });
  assert.deepEqual(extractLineupChordInfo(g, { semitones: 0 }), { key: 'G', intro: 'G – D/F# – Em – C' });
  assert.equal(g.stanzas[0].lyricsText, 'G  D/F#  Em  C', 'the song itself is not changed');
});

test('a very long intro is cut short with an ellipsis', () => {
  const { intro } = extractLineupChordInfo(song('G', ['Intro', Array.from({ length: 10 }, () => 'G  D  Em  C').join('\n')], VERSE));
  assert.equal(intro.split(' – ').length, MAX_INTRO_CHORDS);
  assert.match(intro, / …$/);
});

// ── On paper ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const SONGS = {
  1: { id: 1, title: 'Sample Both', ...song('G', ['Intro', 'G  D  Em  C'], VERSE) },
  2: { id: 2, title: 'Sample Key Only', ...song('F#m', ['Verse 1', 'Sample words']) },
  3: { id: 3, title: 'Sample Plain', ...song('', ['Verse 1', 'Sample words']) },
  4: { id: 4, title: 'Sample Intro Only', ...song('', ['Intro', 'D/F#'], ['Verse 1', 'Sample words']) },
};
const mass = massPrintLineup(
  [
    { block: 'introductory', module: 'lyrics', sourceId: '1', label: 'Sample Both', slot: 'entrance' },
    { block: 'introductory', module: 'lyrics', sourceId: '3', label: 'Sample Plain', slot: 'kyrie' },
  ],
  { title: 'Sample Plan', songOf: (row) => SONGS[row.sourceId] },
);
const pw = pwPrintLineup(
  { groups: [{ key: 'a', name: 'Sample Group' }], segments: [{ name: 'Sample Card', group: 'a', minutes: 5, content: { kind: 'song', hymnIds: [1, 2, 3], more: [] } }] },
  { title: 'Sample Session', hymns: SONGS },
);
const entries = [1, 2, 3, 4].map((hymnId) => ({ hymnId, title: SONGS[hymnId].title }));
const setlist = (options) => setlistPrintLineup(entries, { title: 'Sample Setlist', subtitle: 'Sample Day', songs: SONGS, ...options });

/** What a reader sees under a song's title, as plain text. Null when nothing is printed there. */
const lineUnder = (html, title) => {
  const at = html.indexOf(`>${title}</span>`);
  assert.ok(at > 0, `${title} is printed`);
  const rest = html.slice(at + title.length + 8);
  const m = /^<span class="chords" data-song-chords>([^]*?)<\/span>(?=<\/div>)/.exec(rest);
  return m ? m[1].replace(/<[^>]+>/g, '') : null;
};

test('toggle on: the same line under the title in all three printouts, with no dangling separator', () => {
  for (const [name, lineup] of Object.entries({ mass, pw, setlist: setlist() })) {
    const html = lineupDocument(lineup, { layout: 'single', showChords: true });
    assert.equal(lineUnder(html, 'Sample Both'), 'Key: G·Intro: G – D – Em – C', name);
    assert.equal(lineUnder(html, 'Sample Plain'), null, `${name}: a song with no chords and no key prints its title alone`);
    assert.doesNotMatch(html.slice(html.indexOf('<body')), /Key: *<\/|Key: —|Intro: *<\//, `${name}: never an empty placeholder`);
    assert.equal(html, lineupDocument(lineup, { layout: 'single' }), `${name}: on is the default`);
  }
  const html = lineupDocument(setlist(), { layout: 'single' });
  assert.equal(lineUnder(html, 'Sample Key Only'), 'Key: F#m');
  assert.equal(lineUnder(html, 'Sample Intro Only'), 'Intro: D/F#');
  assert.equal((html.match(/class="dot"/g) ?? []).length, 1, 'only the song with both has a separator');
});

test('toggle off: no key and no intro anywhere, and every title still prints', () => {
  for (const lineup of [mass, pw, setlist()]) {
    const body = lineupDocument(lineup, { showChords: false }).split('<body')[1];
    assert.doesNotMatch(body, /data-song-chords|Key:|Intro:/);
    assert.match(body, /Sample Both/);
  }
});

test('the line prints black on white, wraps between chords only, and its row stays on one page', () => {
  for (const colorMode of ['color', 'bw']) {
    const html = lineupDocument(setlist(), { colorMode });
    assert.match(html, /\.chords \{ font-size: [\d.]+pt; line-height: 1\.25; color: #000000; text-transform: none;/, colorMode);
    assert.match(html, /\.chords \.c, \.chords \.k \{ white-space: nowrap; \}/);
    assert.match(html, /\.row \{[^}]*break-inside: avoid;/);
  }
  assert.match(lineupDocument(setlist(), {}), /<span class="c">D\/F#<\/span>/, 'each chord is one unbreakable piece');
  for (const mode of ['uppercase', 'lowercase']) assert.match(lineupDocument(setlist({ semitonesOf: () => -4 }), { mode }), /<strong>Eb<\/strong>/, `${mode}: a flat stays a flat`);
});

test('a setlist prints in the key its stepper shows, numbered as the setlist, without deleted songs', () => {
  const out = setlist({ semitonesOf: (id) => (id === 1 ? 2 : 0) });
  assert.equal(out.type, 'setlist');
  assert.deepEqual(out.sections[0].entries[0].items, [{ kind: 'song', title: 'Sample Both', key: 'A', intro: 'A – E – F#m – D' }]);
  const withDeleted = setlistPrintLineup([{ hymnId: 1, title: 'Sample Both', deleted: true }, ...entries.slice(1)], { songs: SONGS });
  assert.deepEqual(withDeleted.sections[0].entries.map((e) => e.number), ['02', '03', '04']);
  assert.deepEqual(setlistPrintLineup([], {}).sections, []);
  assert.deepEqual(setlistPrintLineup([{ hymnId: 9, title: 'Sample Loading', musicalKey: 'D' }], {}).sections[0].entries[0].items[0].key, 'D', 'the key prints before the song is read');
  assert.match(lineupDocument(setlist(), {}), /<span class="badge">Setlist<\/span>/);
});

test('the intro survives the trip to the main process, and only a song has one', () => {
  const job = checkPrintJob({ lineup: setlist(), showChords: true });
  assert.deepEqual(job.lineup, setlist());
  const odd = checkPrintJob({ lineup: { sections: [{ entries: [{ items: [{ kind: 'prayer', title: 'x', intro: 'G' }, { kind: 'song', title: 'y', intro: 'C'.repeat(900) }] }] }] } });
  const [prayer, long] = odd.lineup.sections[0].entries[0].items;
  assert.equal('intro' in prayer, false);
  assert.equal(long.intro.length, 300);
});

test('the sheet is sized for the added line', () => {
  const songs = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i + 1, { id: i + 1, title: `Sample ${i + 1}`, ...song('G', ['Intro', 'G  D  Em  C'], VERSE) }]));
  const long = setlistPrintLineup(Object.values(songs).map((s) => ({ hymnId: s.id, title: s.title })), { songs });
  const order = ['roomy', 'normal', 'compact', 'dense', 'tight'];
  assert.ok(order.indexOf(fitDensity(long, 'single')) > order.indexOf(fitDensity(long, 'single', 'A4', { showChords: false })));
});

test('the dialog has the checkbox, on by default and remembered', () => {
  const dialog = read('src/planner/PrintLineup.tsx');
  assert.match(dialog, /const CHORDS_KEY = 'apcc\.printLineupChords';/);
  assert.match(dialog, /readStored\(CHORDS_KEY, \(value\) => value !== 'off', true\)/, 'on until it is turned off');
  assert.match(dialog, /writeStored\(CHORDS_KEY, on \? 'on' : 'off'\);/);
  assert.match(dialog, /type="checkbox" checked=\{showChords\}/);
  assert.match(dialog, /\(\{ lineup, layout, mode, lang, church, paper, colorMode, showChords \}\)/, 'print and PDF get the same choice as the preview');
});
