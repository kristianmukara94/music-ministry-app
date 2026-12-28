// Songs read from web pages and pasted sheets. The words used here are in the public domain. Run with: node --test shared/lyrics-extract.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSongTitle, htmlToText, importTitleProblem, isSingable, plainText, readPageTitle, songFromPage, songFromPaste, songHeader, toTaggedSong, ugToChordPro } from './lyrics-extract.js';
import { stripChords } from './chords.js';
import { chordsIn, transposeText } from './chordpro.js';
import { lyricSlides } from './lyric-slides.js';

const parts = (raw) => {
  const { slides, errors } = lyricSlides(raw, { autoSplit: false });
  assert.deepEqual(errors, []);
  return slides.map((s) => s.stanzaType);
};

// ── Genius ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const GENIUS = {
  url: 'https://genius.com/John-newton-amazing-grace-lyrics',
  headings: ['John Newton – Amazing Grace', 'Amazing Grace Lyrics', 'John Newton – Amazing Grace Lyrics | Genius Lyrics'],
  containers: [
    `<div data-lyrics-container="true" class="Lyrics__Container"><div data-exclude-from-selection="true" class="LyricsHeader"><button>12 Contributors</button><div>Translations<ul><li>Español</li></ul></div><h2>Amazing Grace Lyrics</h2></div>[Verse 1: John Newton]<br/>Amazing grace, how sweet the sound<br/><a href="/1"><span>That saved a wretch like me<br/>I once was lost, but now I’m found</span></a><br/>Was blind, but now I s&#1077;e<br/><br/>[Chorus]<br/><i>Praise God &amp; sing</i></div>`,
    `<div data-lyrics-container="true">[Verse 2]<br>’Twas grace that taught my heart to fear<br><div data-exclude-from-selection="true"><div>You might also like</div></div>And grace my fears relieved<br><br>[Chorus]<br><br>[Outro]<br>Amen</div>`,
  ],
};

test('Genius: clean words, title, artist and sections, with the adverts and counts left out', () => {
  const song = songFromPage(GENIUS);
  assert.equal(song.source, 'genius');
  assert.equal(song.title, 'Amazing Grace');
  assert.equal(song.artist, 'John Newton');
  assert.equal(song.hasChords, false);
  assert.equal(song.key, '');
  assert.equal(song.language, 'EN');
  assert.equal(
    song.raw,
    "[Verse 1]\nAmazing grace, how sweet the sound\nThat saved a wretch like me\nI once was lost, but now I'm found\nWas blind, but now I see\n\n[Chorus]\nPraise God & sing\n\n[Verse 2]\n'Twas grace that taught my heart to fear\nAnd grace my fears relieved\n\n[Chorus]\nPraise God & sing\n\n[Outro]\nAmen",
  );
  assert.doesNotMatch(song.raw, /Contributors|Translations|You might also like|Embed/);
  assert.deepEqual(parts(song.raw), ['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Outro']);
});

test('Genius: a title that starts with a cue word is still a title, and an instrumental page has no song', () => {
  assert.equal(songFromPage({ ...GENIUS, headings: ['Someone – Bridge Over the River'] }).title, 'Bridge Over the River');
  assert.equal(songFromPage({ url: GENIUS.url, headings: ['X – Y'], containers: ['<div>[Instrumental]</div>'] }), null);
  assert.equal(songFromPage({ url: GENIUS.url, headings: [] }), null);
});

test('HTML becomes text: breaks, blocks, entities, no scripts', () => {
  assert.equal(htmlToText('<p>One&nbsp;two</p><p>Three<br>Fo<b>ur</b></p><script>alert("<p>x</p>")</script><!-- no --><div aria-hidden="true">icon</div>&#8217;Tis &ntilde;'), "One two\nThree\nFour\n'Tis ñ");
  assert.equal(htmlToText('<div data-exclude-from-selection="true"><div><div>a</div></div>b</div>kept'), 'kept');
  assert.equal(htmlToText('&#0;&#xD800;a &unknown; b'), 'a &unknown; b');
});

// The page as it is once it has loaded (seen on the live site, December 2026): no JSON, the chart in a <pre> with a pop-up's X in it.
const LOADED_UG = {
  url: 'https://tabs.ultimate-guitar.com/tab/misc-praise-songs/amazing-grace-chords-66733',
  headings: ['Amazing Grace Chords ', 'Misc Praise Songs - Amazing Grace (Chords)', 'AMAZING GRACE CHORDS by Misc Praise Songs /John Newton @ Ultimate-Guitar.Com'],
  store: '',
  facts: 'Tuning: E A D G B EKey: DCapo: No capo',
  pre: ['[Verse 1]\r\n     F            Bb/F        F\r\nAmazing Grace, how sweet the sound,\r\n                         C7\r\nthat saved a wretch like me.\r\n     F      F7         Bb        F\r\nI once was lost, but now am found,\r\n     Dm         C7    F\r\nwas blind, but now I see.\r\nX'],
};

test('Ultimate Guitar, loaded: the chart on the page, the artist from its title, and its key only when the chords are in it', () => {
  const song = songFromPage(LOADED_UG);
  assert.deepEqual([song.source, song.title, song.artist, song.key, song.capo], ['ultimate-guitar', 'Amazing Grace', 'John Newton', 'F', 0]);
  assert.match(song.raw, /^\[Verse 1\]\nAmazi\[F\]ng Grace, how \[Bb\/F\]sweet the s\[F\]ound,\n/);
  assert.doesNotMatch(song.raw, /X/);
  const named = songFromPage({ ...LOADED_UG, facts: 'Tuning: E A D G B EKey: BbCapo: 3rd fret' });
  assert.equal(named.capo, 3);
  assert.equal(songFromPage({ ...LOADED_UG, facts: 'Tuning: E A D G B EKey: Bb' }).key, 'Bb', 'most of these chords are in B flat too');
});

// ── Ultimate Guitar ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const ug = (content, extra = {}) => ({
  url: 'https://tabs.ultimate-guitar.com/tab/misc-praise-songs/amazing-grace-chords-1',
  headings: ['Amazing Grace Chords by Misc Praise Songs', 'AMAZING GRACE CHORDS by Misc Praise Songs @ Ultimate-Guitar.Com'],
  store: JSON.stringify({ store: { page: { data: { tab: { song_name: 'Amazing Grace', artist_name: 'Misc Praise Songs', tonality_name: 'G', ...extra.tab }, tab_view: { wiki_tab: { content }, meta: extra.meta ?? [] } } } } }),
});
/** A chord line with each chord over the first letter of a word (or part of one) in `words`; `null` puts it past the end. */
const above = (words, chords) =>
  chords.reduce((line, [chord, over]) => {
    const at = over === null ? Math.max(line.shown, words.length) + 1 : words.indexOf(over);
    return { shown: at + chord.length, text: `${line.text}${' '.repeat(at - line.shown)}[ch]${chord}[/ch]` };
  }, { shown: 0, text: '' }).text;
const LINE1 = 'Amazing grace, how sweet the sound';
const LINE2 = 'That saved a wretch like me';
const LINE3 = 'I once was lost, but now I’m found';
const CHART = [
  '[Intro]',
  '[ch]G[/ch]  [ch]C[/ch]  [ch]G[/ch]  [ch]D/F#[/ch]  x2',
  '',
  '[Verse 1]',
  `[tab]${above(LINE1, [['G', 'Amazing'], ['C', 'zing'], ['G', 'sound']])}`,
  `${LINE1}[/tab]`,
  '',
  `[tab]${above(LINE2, [['Em', 'saved'], ['D/F#', 'wretch'], ['Dsus4', null], ['D7', null]])}`,
  `${LINE2}[/tab]`,
  `[tab]${above(LINE3, [['G', 'found']])}`,
  `${LINE3}[/tab]`,
  '',
  '[Instrumental]',
  '[ch]G[/ch] [ch]Bbmaj7[/ch] [ch]Am7[/ch]',
  '',
  '[Chorus]',
  '[ch]G*[/ch]',
  'Praise God',
].join('\r\n');

test('Ultimate Guitar: chords go inline at their syllable, with slash chords, sections and the repeat mark kept for the band', () => {
  const song = songFromPage(ug(CHART));
  assert.equal(song.source, 'ultimate-guitar');
  assert.deepEqual([song.title, song.artist, song.key, song.hasChords], ['Amazing Grace', '', 'G', true]);
  assert.equal(
    song.raw,
    "[Intro]\nG  C  G  D/F#\n{c: x2}\n\n[Verse 1]\n[G]Ama[C]zing grace, how sweet the [G]sound\n\nThat [Em]saved a [D/F#]wretch like me [Dsus4] [D7]\nI once was lost, but now I'm [G]found\n\n[Instrumental]\nG  Bbmaj7  Am7\n\n[Chorus]\n[G]Praise God",
  );
  assert.deepEqual(parts(song.raw), ['Intro', 'Verse 1', 'Verse 1', 'Instrumental', 'Chorus']);
});

test('Ultimate Guitar: without its chords the song is exactly its words', () => {
  const words = stripChords(songFromPage(ug(CHART)).raw.replace(/^\[(?:Verse 1|Chorus|Intro|Instrumental)\]$/gm, ''));
  assert.equal(words, "Amazing grace, how sweet the sound\n\nThat saved a wretch like me\nI once was lost, but now I'm found\n\nPraise God");
});

test('Ultimate Guitar: a Unicode apostrophe takes one column, as it does on the page', () => {
  // The chord stands over the "f" of "found", after a curly apostrophe.
  const line = 'now I’m found';
  assert.equal(ugToChordPro(`${' '.repeat(line.indexOf('found'))}[ch]C[/ch]\n${line}`), "now I'm [C]found");
});

test('Ultimate Guitar: a chord the app does not know is kept for the band and never becomes a word', () => {
  const words = 'Praise Him now';
  const out = ugToChordPro(`${above(words, [['Hm', 'Praise'], ['G**', 'Him'], ['Weird9000', 'now']])}\n${words}`);
  assert.equal(out, '[Bm]Praise [G]Him [*Weird9000]now');
  assert.equal(stripChords(out), 'Praise Him now');
});

test('Ultimate Guitar: with a capo the key is the one the shapes are in, and the band is told the fret', () => {
  const song = songFromPage(ug(CHART.replace(' x2', ''), { tab: { tonality_name: 'A' }, meta: { capo: 2, tonality: 'A' } }));
  assert.equal(song.key, 'G');
  assert.equal(song.capo, 2);
  assert.match(song.raw, /^\[Intro\]\n\{c: Capo 2\}\nG {2}C/);
});

test('Ultimate Guitar: guitar staff lines and notes above the chart are left out', () => {
  const song = songFromPage(ug('Capo: none\nTuning: E A D G B E\nStrumming pattern\n\n[Verse]\ne|---0---2---|\nB|--1--3-----|\n[ch]G[/ch]\nPraise God\nAll creatures'));
  assert.equal(song.raw, '[Verse 1]\n[G]Praise God\nAll creatures');
});

test('Ultimate Guitar: a page whose data moved is read from its <pre>', () => {
  const song = songFromPage({ url: 'https://tabs.ultimate-guitar.com/tab/1', headings: ['Amazing Grace Chords by John Newton'], store: '{broken', pre: ['G        C\nAmazing grace, how sweet\n      D\nthe sound'] });
  assert.deepEqual([song.title, song.artist], ['Amazing Grace', 'John Newton']);
  assert.equal(song.raw, '[G]Amazing g[C]race, how sweet\nthe so[D]und');
});

test('an imported chart moves to another key with its sections in place', () => {
  const { raw } = songFromPage(ug(CHART));
  const up = transposeText(raw, 2, { fromKey: 'G', tagged: true });
  assert.deepEqual(chordsIn(up, { tagged: true }), ['A', 'D', 'A', 'E/G#', 'A', 'D', 'A', 'F#m', 'E/G#', 'Esus4', 'E7', 'A', 'A', 'Cmaj7', 'Bm7', 'A']);
  assert.deepEqual(parts(up), parts(raw));
  assert.equal(stripChords(up.replace(/^\[.*\]$/gm, '')), stripChords(raw.replace(/^\[.*\]$/gm, '')));
});

// ── Any other page, a selection, a paste ─────────────────────────────────────────────────────────────────────────────────────────────

const HYMN = 'Amazing grace, how sweet the sound\nThat saved a wretch like me\nI once was lost, but now am found\nWas blind, but now I see';
const HYMN2 = "'Twas grace that taught my heart to fear\nAnd grace my fears relieved\nHow precious did that grace appear\nThe hour I first believed";

test('another page: the block that reads like lyrics is chosen over the menu and the article', () => {
  const song = songFromPage({
    url: 'https://hymns.example.org/amazing-grace',
    headings: ['Amazing Grace Lyrics - John Newton', 'Amazing Grace | Hymns'],
    blocks: [
      { text: Array.from({ length: 40 }, (_, i) => `Menu item ${i}`).join('\n'), links: 40 },
      { text: `Home\nAbout\n${HYMN}\n\n${HYMN2}\nShare`, links: 3 },
      { text: `${HYMN}\n\n${HYMN2}`, links: 0, hint: true },
      { text: Array.from({ length: 8 }, () => 'This hymn was written in Olney in the winter of 1772 and first printed in a book of hymns seven years later, as the story goes.').join('\n'), links: 0 },
    ],
  });
  assert.equal(song.raw, `${HYMN}\n\n${HYMN2}`);
  assert.equal(song.title, 'Amazing Grace');
  assert.equal(song.source, 'page');
  assert.deepEqual(parts(song.raw), ['Verse 1', 'Verse 2']);
});

test('text selected on the page wins over everything else on it', () => {
  const song = songFromPage({ ...GENIUS, selection: HYMN });
  assert.equal(song.source, 'selection');
  assert.equal(song.raw, HYMN);
  assert.equal(song.title, 'Amazing Grace');
  assert.equal(songFromPage({ ...GENIUS, selection: 'one line' }).source, 'genius', 'a stray word selected is no song');
});

test('a page with no lyrics gives nothing, whatever it holds', () => {
  // A hymn site: bare verse numbers, and the book the words are from under the last verse. Neither is sung.
  const hymnal = songFromPage({ url: 'https://hymnary.org/text/amazing_grace', headings: ['Amazing grace! (how sweet the sound)'], blocks: [{ text: `1 ${HYMN}\n\n2 ${HYMN2}\n\nAncient & Modern, 2013`, links: 0 }] });
  assert.equal(hymnal.raw, `[Verse 1]\n${HYMN}\n\n[Verse 2]\n${HYMN2}`);
  assert.equal(songFromPage({ url: 'https://x.org/a', headings: ['A'], blocks: [{ text: 'Short', links: 0 }] }), null);
  for (const page of [null, 'x', {}, { url: 5, blocks: 'no', containers: 3 }, { url: 'https://x.org/a', blocks: [null, { text: 7 }] }]) assert.equal(songFromPage(page), null);
});

test('pasted: a chart with its title on top, plain verses, numbered verses, ChordPro', () => {
  const chart = songFromPaste(`Amazing Grace\t106\n\nVerse 1:\nG         C\n${HYMN}\n\nCHORUS\nD\nPraise God`);
  assert.deepEqual([chart.title, chart.code, chart.hasChords], ['Amazing Grace', '106', true]);
  assert.deepEqual(parts(chart.raw), ['Verse 1', 'Chorus']);
  assert.match(chart.raw, /^\[Verse 1\]\n\[G\]Amazing gr\[C\]ace, how/);

  assert.equal(songFromPaste(`${HYMN}\n\n${HYMN2}`).raw, `${HYMN}\n\n${HYMN2}`);
  assert.equal(songFromPaste(`${HYMN}\n\n${HYMN2}`).title, 'Amazing grace, how sweet the sound', 'with no title, the first line, as hymns are named');

  const numbered = songFromPaste(`1. ${HYMN}\n\n2. ${HYMN2}`);
  assert.equal(numbered.raw, `[Verse 1]\n${HYMN}\n\n[Verse 2]\n${HYMN2}`);
  assert.equal(songFromPaste(`1 ${HYMN}\n\n2 ${HYMN2}`).raw, numbered.raw, 'as hymn sites print them, with no dot');
  // Numbers that do not count the verses are words of the song.
  assert.match(songFromPaste(`${HYMN}\n\n7 days a week I sing\nAnd praise You\n\n24 hours of every day\nMy God`).raw, /7 days a week[\s\S]*24 hours of/);

  const chordPro = songFromPaste('{title: Amazing Grace}\n{artist: John Newton}\n{key: G}\n{c: Verse 1}\n[G]Amazing [C]grace\n{soc}\n[D]Praise God\n{eoc}\n[G]Amen');
  assert.deepEqual([chordPro.title, chordPro.artist, chordPro.key], ['Amazing Grace', 'John Newton', 'G']);
  assert.equal(chordPro.raw, '[Verse 1]\n[G]Amazing [C]grace\n\n[Chorus]\n[D]Praise God\n\n[Verse 2]\n[G]Amen');
  assert.equal(songFromPaste('  \n '), null);
  assert.equal(songFromPaste('[Intro]\nG C D'), null, 'chords alone are no song');
});

test('a chart with no marks names its chord-only parts, so none of them becomes a verse', () => {
  assert.equal(toTaggedSong('G  C\n\nAmazing grace\n\nEm  D\n\nHow sweet\n\nG'), '[Intro]\nG  C\n\n[Verse 1]\nAmazing grace\n\n[Instrumental]\nEm  D\n\n[Verse 2]\nHow sweet\n\n[Outro]\nG');
  assert.equal(toTaggedSong('Intro: G - Dm7\nAmazing grace'), '[Intro]\nG - Dm7\n\n[Verse 1]\nAmazing grace');
});

test('Tagalog and Cebuano sheets: Koro, Berso, Tulay', () => {
  const song = songFromPaste('Purihin ang Diyos\n\nBerso 1\nPurihin ang Diyos ng lahat ng bansa\n\nKoro:\nAng kanyang pag-ibig ay walang hanggan\n\nTulay\nAleluya\n\n(Koro)');
  assert.equal(song.title, 'Purihin ang Diyos');
  assert.equal(song.language, 'TL');
  assert.deepEqual(parts(song.raw), ['Verse 1', 'Chorus', 'Bridge', 'Chorus']);
});

test('section marks in every shape the sites use', () => {
  const type = (line) => songHeader(line)?.type;
  for (const [line, want] of [
    ['[Verse 1]', 'Verse'], ['[Verse 2: Choir & Band]', 'Verse'], ['Verse II', undefined], ['[Verse II]', 'Verse'], ['[Pre-Chorus]', 'Pre-Chorus'], ['Pre Chorus', 'Pre-Chorus'], ['[Post-Chorus]', 'Tag'], ['[Hook]', 'Chorus'],
    ['[Refrain]', 'Refrain'], ['[Guitar Solo]', 'Instrumental'], ['[Instrumental Break]', 'Instrumental'], ['CHORUS:', 'Chorus'], ['[V1]', 'Verse'], ['[C]', 'Chorus'], ['[Chorus x2]', 'Chorus'], ['[Produced by Someone]', null],
    ['[G]', undefined], ['[Am7]', undefined], ['Break', undefined], ['(softly)', undefined], ['Amen', undefined], ['Bridge over water', undefined],
  ]) assert.equal(type(line), want, line);
  assert.equal(songHeader('[Verse II]').number, 2);
  assert.equal(songHeader('[Chorus 2x]').times, 2);
});

// ── Titles ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('numbers, chords and cues are never titles; names that only begin like a cue are', () => {
  for (const [title, problem] of [['', 'empty'], ['106', 'number'], ['Am D G C', 'chord'], ['A', 'chord'], ['Ref: Salamat', 'cue'], ['Intro: G - Dm7', 'cue'], ['Chorus 2', 'cue'], ['Refrain', 'cue'], ['Coda.', 'cue']]) assert.equal(importTitleProblem(title), problem, title);
  for (const title of ['Bridge Over the River', 'End of the Road', 'Intro to Praise', 'Psalm 23', 'Amazing Grace', 'Verse of the Day']) assert.equal(importTitleProblem(title), null, title);
});

test('a song book number after a tab or a wide gap becomes the code; a number in the name stays', () => {
  assert.deepEqual(cleanSongTitle('ALELUYA\t37'), { title: 'ALELUYA', code: '37' });
  assert.deepEqual(cleanSongTitle('Amazing Grace     106 '), { title: 'Amazing Grace', code: '106' });
  assert.deepEqual(cleanSongTitle('Psalm 23'), { title: 'Psalm 23', code: '' });
  assert.deepEqual(cleanSongTitle('  “It’s You,” '), { title: `"It's You,"`, code: '' });
  const bad = songFromPaste(`[V1]\n${HYMN}`);
  assert.equal(bad.title, 'Amazing grace, how sweet the sound');
  assert.equal(songFromPage({ url: 'https://x.org/1', headings: ['106'], blocks: [{ text: `${HYMN}\n${HYMN2}`, links: 0 }] }).title, 'Amazing grace, how sweet the sound');
});

test('page headings as title and artist', () => {
  const read = (h, o) => Object.values(readPageTitle(h, o));
  assert.deepEqual(read('Amazing Grace Lyrics by John Newton'), ['Amazing Grace', 'John Newton']);
  assert.deepEqual(read('John Newton - Amazing Grace Lyrics | SomeSite'), ['Amazing Grace', 'John Newton']);
  assert.deepEqual(read('John Newton – Amazing Grace', { artistFirst: true }), ['Amazing Grace', 'John Newton']);
  assert.deepEqual(read('Step by Step Lyrics'), ['Step by Step', '']);
  assert.deepEqual(read('AMAZING GRACE CHORDS by Misc @ Ultimate-Guitar.Com'), ['AMAZING GRACE', 'Misc']);
  assert.deepEqual(read('Amazing Grace - Hymnary.org'), ['Amazing Grace', '']);
  assert.deepEqual(read('Tab'), ['Tab', '']);
});

test('page text is made plain one character for one', () => {
  assert.equal(plainText('I’m\u2005“h\u0435re”\u200b'), 'I\'m "here"');
  assert.equal(plainText('Loo\u0301b'), 'Loób');
  assert.equal(plainText(undefined), '');
});

test('a song needs one slide to sing', () => {
  assert.equal(isSingable([{ lyricsText: 'G C' }]), false);
  assert.equal(isSingable([{ lyricsText: 'G C' }, { lyricsText: '[G]Lord' }]), true);
  assert.equal(isSingable(null), false);
});
