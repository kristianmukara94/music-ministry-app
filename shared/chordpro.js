// Chords written into a song's words the ChordPro way: "[C]Amazing [F]grace". Moves them to another key, finds the key, turns a chart with the
// chords above the words into inline chords, and lays the chords out above the syllables for the Chord Editor and the Stage Mirror.
//
// A song keeps its chords inside its own words (hymn_stanzas.lyrics_text); shared/chords.js leaves them out of everything the congregation
// sees. Only the laptop has them: the website is sent song titles and never words or chords. Pure: no Electron or browser imports.
import { CHORD, hasChords, hasSungWords, isBandLine, isChordLine, isChordToken, isDirective, labelledChords, stripChords } from './chords.js';
import { sectionHeader } from './lyrics-parser.js';
import { parseKey, transposeKey } from './setlist-tools.js';

const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTERS = 'CDEFGAB';
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
// The keys written with flats, by the pitch of their major key: F, Bb, Eb, Ab, Db. (F# is written with sharps, as the song form offers it.)
const FLAT_MAJORS = new Set([5, 10, 3, 8, 1]);
const MAJOR_STEPS = new Set([0, 2, 4, 5, 7, 9, 11]);
const mod12 = (n) => ((n % 12) + 12) % 12;
const lines = (text) => String(text ?? '').replace(/\r\n?/g, '\n').split('\n');

/** A note's pitch, 0 for C. The note is a letter with an optional #, b, ♯ or ♭. */
function pitchOf(note) {
  const accidental = /[#♯]/.test(note[1] ?? '') ? 1 : /[b♭]/.test(note[1] ?? '') ? -1 : 0;
  return mod12(PITCH[note[0]] + accidental);
}

/**
 * How notes are written after a move of `semitones` from `fromKey`: a note of the new key as that key writes it, and any other note as far
 * from the new key's note as it was from the old one (Bb in C becomes C in D, F# in C becomes G# in D). With no key, a flat stays a flat.
 */
function speller(fromKey, semitones) {
  const from = parseKey(fromKey);
  const toName = from ? transposeKey(fromKey, semitones) : null;
  const to = toName ? parseKey(toName) : null;
  if (!from || !to) return (note) => (/[b♭]/.test(note[1] ?? '') ? FLAT : SHARP)[mod12(pitchOf(note) + semitones)];
  const major = to.minor ? mod12(to.pitch + 3) : to.pitch;
  const table = FLAT_MAJORS.has(major) ? FLAT : SHARP;
  const letterShift = LETTERS.indexOf(toName[0]) - LETTERS.indexOf(String(fromKey).trim()[0].toUpperCase());
  return (note) => {
    const pitch = mod12(pitchOf(note) + semitones);
    if (MAJOR_STEPS.has(mod12(pitch - major))) return table[pitch];
    const letter = LETTERS[(((LETTERS.indexOf(note[0]) + letterShift) % 7) + 7) % 7];
    const off = mod12(pitch - PITCH[letter] + 6) - 6;
    const name = off === 0 ? letter : off === 1 ? `${letter}#` : off === -1 ? `${letter}b` : null;
    // B#, E#, Cb and Fb are right on paper and wrong on a music stand.
    return !name || ['B#', 'E#', 'Cb', 'Fb'].includes(name) ? table[pitch] : name;
  };
}

const respell = (chord, spell) => {
  const m = CHORD.exec(chord);
  if (!m) return chord;
  return `${spell(m[1])}${m[2] ?? ''}${m[3] ? `/${spell(m[3])}` : ''}`;
};

/** One chord moved by `semitones`: transposeChord('D/F#', 2) is 'E/G#'. `fromKey` is the song's key now, which decides sharps or flats. */
export function transposeChord(chord, semitones, fromKey = '') {
  const text = String(chord ?? '');
  const step = Math.trunc(Number(semitones) || 0);
  return mod12(step) === 0 ? text : respell(text, speller(fromKey, step));
}

const WORD = /[^\s|,\-–[\]()]+(?:\([^)\s]*\))?|\([^)\s]*\)/g;

/** Every chord in a run of chords ("G - D/F# (x2)") changed by `change`; the marks between them stay. */
const mapChords = (run, change) =>
  run.replace(WORD, (token) => {
    if (CHORD.test(token)) return change(token);
    const bare = /^\((.+)\)$/.exec(token);
    return bare && CHORD.test(bare[1]) ? `(${change(bare[1])})` : token;
  });

/** A chord line with its chords changed, each kept in its own column where there is room, so it still stands above the same syllable. */
function mapChordLine(line, change) {
  let out = '';
  let from = 0;
  for (const m of line.matchAll(WORD)) {
    const gap = line.slice(from, m.index);
    const spaces = /[ \t]*$/.exec(gap)[0].length;
    out += gap.slice(0, gap.length - spaces);
    if (spaces) out += ' '.repeat(Math.max(out ? 1 : 0, m.index - out.length));
    out += mapChords(m[0], change);
    from = m.index + m[0].length;
  }
  return out + line.slice(from);
}

/** The words with every chord changed. `tagged` leaves section tags ([C], [B], [Chorus]) alone, as in the lyrics box. */
function mapTextChords(text, change, { tagged = false } = {}) {
  return lines(text)
    .map((line) => {
      if (tagged && sectionHeader(line)?.kind) return line;
      if (isDirective(line)) return line;
      if (labelledChords(line) !== null) {
        const at = line.search(/[:\-–]/) + 1;
        return line.slice(0, at) + mapChordLine(line.slice(at), change);
      }
      // In tagged lyrics a lone [Bb] moved up would become [C], the tag of a chorus, so it is written without its brackets.
      if (isChordLine(line)) return mapChordLine(tagged ? bareChordLine(line) : line, change);
      return line.replace(/\[([^\][\n]*)\]/g, (whole, inside) => (isChordToken(inside) && !inside.trim().startsWith('*') ? `[${mapChords(inside, change)}]` : whole));
    })
    .join('\n');
}

/**
 * The words with every chord moved by `semitones`: bracketed chords, chord lines, and slash chords' bass notes. The words, the section tags
 * (with `tagged`) and the band's cues are not touched. `fromKey` is the song's key now.
 */
export function transposeText(text, semitones, { fromKey = '', tagged = false } = {}) {
  const step = Math.trunc(Number(semitones) || 0);
  if (mod12(step) === 0) return String(text ?? '');
  const spell = speller(fromKey, step);
  return mapTextChords(text, (chord) => respell(chord, spell), { tagged });
}

/** Every chord of a text, in order. */
export function chordsIn(text, { tagged = false } = {}) {
  const found = [];
  mapTextChords(text, (chord) => {
    found.push(chord);
    return chord;
  }, { tagged });
  return found;
}

// The triads of a major key by step: which are minor, and which are major.
const DIATONIC = { 0: 'M', 2: 'm', 4: 'm', 5: 'M', 7: 'M', 9: 'm', 11: 'd' };

/** Each chord as its root's pitch and whether it is major, minor or diminished. Names that are no chord are left out. */
const triads = (chords) =>
  (Array.isArray(chords) ? chords : chordsIn(chords)).flatMap((chord) => {
    const m = CHORD.exec(String(chord));
    if (!m) return [];
    const quality = /^(?:dim|°|º|ø)/.test(m[2] ?? '') || /^m7?[b♭]5/.test(m[2] ?? '') ? 'd' : /^m(?!aj)/.test(m[2] ?? '') || /^min/.test(m[2] ?? '') ? 'm' : 'M';
    return [{ pitch: pitchOf(m[1]), quality }];
  });

/** How many of the chords belong to a key, from 0 (none) to 1 (all). 0 when the key cannot be read. */
export function keyFit(chords, key) {
  const list = triads(chords);
  const home = parseKey(key);
  if (!home || !list.length) return 0;
  const tonic = home.minor ? home.pitch + 3 : home.pitch;
  // In a minor key the chord a fifth up is usually major.
  const inKey = (c) => DIATONIC[mod12(c.pitch - tonic)] === c.quality || (home.minor && c.quality === 'M' && c.pitch === mod12(home.pitch + 7));
  return list.filter(inKey).length / list.length;
}

/** A song in one key keeps to it with most of its chords. Under this, it changes key, and its first chords say what it starts in. */
const ONE_KEY = 0.75;
const OPENING_CHORDS = 12;

/**
 * The key a run of chords is most likely in ("G", "Em"), or '' with fewer than two different chords. The chords that belong to a key count
 * for it; the first and the last chord, which are usually the home chord, count more. Song sheets rarely say their key, so this is a start
 * for the Key box and not a fact.
 */
export function detectKey(chords) {
  const list = triads(chords);
  if (new Set(list.map((c) => `${c.pitch}${c.quality}`)).size < 2) return '';
  let best = null;
  for (let tonic = 0; tonic < 12; tonic += 1) {
    let fit = 0;
    for (const c of list) {
      const kind = DIATONIC[mod12(c.pitch - tonic)];
      fit += kind === c.quality ? 1 : kind ? -0.25 : -1;
    }
    for (const minor of [false, true]) {
      const home = minor ? mod12(tonic + 9) : tonic;
      const isHome = (c) => c.pitch === home && c.quality === (minor ? 'm' : 'M');
      // In a minor key the chord a fifth up is usually major, which the major key beside it does not have.
      const lift = minor ? list.filter((c) => c.pitch === mod12(home + 7) && c.quality === 'M').length * 0.75 : 0;
      const score = fit + lift + list.filter(isHome).length * 0.3 + (isHome(list[0]) ? 1.5 : 0) + (isHome(list.at(-1)) ? 1.5 : 0);
      if (!best || score > best.score + 1e-9) best = { score, home, minor };
    }
  }
  // Spelled by the one table of keys the app has.
  const key = transposeKey(best.minor ? 'Cm' : 'C', best.home || 12);
  const all = Array.isArray(chords) ? chords : chordsIn(chords);
  return all.length > OPENING_CHORDS && keyFit(all, key) < ONE_KEY ? detectKey(all.slice(0, OPENING_CHORDS)) || key : key;
}

/** How many semitones up from one key to another, the short way round (-5 to 6). 0 when either cannot be read. */
export function semitonesBetween(fromKey, toKey) {
  const from = parseKey(fromKey);
  const to = parseKey(toKey);
  if (!from || !to) return 0;
  const up = mod12(to.pitch - from.pitch);
  return up > 6 ? up - 12 : up;
}

// ── A chord chart to inline chords ───────────────────────────────────────────────────────────────────────────────────────────────────

const TAB = 8;
/** Tabs as the spaces they stand for, so a column on the chord line is the same column on the words. */
function withoutTabs(line) {
  if (!line.includes('\t')) return line;
  let out = '';
  for (const ch of line) out += ch === '\t' ? ' '.repeat(TAB - (out.length % TAB)) : ch;
  return out;
}

/** The chords of a chord line with the column each starts at. Repeat marks come as notes to the band; bars and dashes are dropped. */
function chordColumns(line) {
  const out = [];
  for (const m of line.matchAll(WORD)) {
    const token = m[0];
    const bare = token.replace(/^\((.+)\)$/, '$1');
    if (CHORD.test(token)) out.push({ at: m.index, chord: token });
    else if (CHORD.test(bare)) out.push({ at: m.index, chord: bare });
    else if (/^N\.?C\.?$/i.test(token)) out.push({ at: m.index, chord: 'N.C.' });
    else if (/^(?:x\d+|\d+x)$/i.test(bare)) out.push({ at: m.index, chord: `*${bare}` });
  }
  return out;
}

/**
 * A chord line and the words under it as one line of ChordPro: each chord goes into the words at its own column, so it stays on its
 * syllable. A chord over the space before a word moves to that word. Chords past the end of the words follow them, a space apart.
 */
export const mergeChordLine = (chordLine, lyricLine) => placeChords(chordColumns(withoutTabs(String(chordLine ?? ''))), lyricLine);

/** A line of words with chords put in at their columns: `[{ at, chord }]`, left to right. */
export function placeChords(chords, lyricLine) {
  const words = withoutTabs(String(lyricLine ?? '').normalize('NFC')).replace(/\s+$/, '');
  if (chords.length === 0) return words;
  const start = words.search(/\S/);
  const spots = chords.map(({ at, chord }) => {
    let col = Math.max(at, Math.max(0, start));
    if (col < words.length && /\s/.test(words[col]) && col + 1 < words.length && /\S/.test(words[col + 1])) col += 1;
    return { col, chord };
  });
  let out = '';
  let from = 0;
  for (const { col, chord } of spots) {
    if (col >= words.length) {
      out += words.slice(from);
      from = words.length;
      out += `${/\s$/.test(out) || !out ? '' : ' '}[${chord}]`;
      continue;
    }
    // Two chords that land on one word keep their order.
    const to = Math.max(col, from);
    out += `${words.slice(from, to)}[${chord}]`;
    from = to;
  }
  return (out + words.slice(from)).replace(/^\s+/, '');
}

/** A line of nothing but bracketed chords ("[C] [G]") as plain chords ("C  G"). In brackets, a lone [C] or [B] would read as a section tag. */
function bareChordLine(line) {
  if (!isChordLine(line) || !/[[\]]/.test(line)) return line;
  return line.replace(/\]\s*\[/g, '  ').replace(/[[\]]/g, '').trim();
}

/**
 * A chart with the chords above the words as inline ChordPro. A chord line goes into the words under it; one with no words under it (an
 * intro, a turnaround) stays a line of chords. Section tags, blank lines, and words that already have their chords inline are kept.
 */
export function chordSheetToChordPro(text) {
  const source = lines(text);
  const out = [];
  for (let i = 0; i < source.length; i += 1) {
    const line = source[i];
    if (sectionHeader(line)?.kind || !isChordLine(line)) {
      out.push(line);
      continue;
    }
    const next = source[i + 1];
    const words = next?.trim() && !sectionHeader(next)?.kind && !isBandLine(next) && !hasChords(next) ? next : null;
    if (words === null) {
      out.push(bareChordLine(line));
      continue;
    }
    out.push(mergeChordLine(line, words));
    i += 1;
  }
  return out.join('\n');
}

// ── Saving a slide's words ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const CUE = /^\s*\{\s*(?:c|comment(?:_italic|_box)?|ci|cb)\s*:\s*(.*?)\s*\}\s*$/i;
export const MAX_CUE = 200;

/** The band cue of a slide: the words of its {c: …} lines, joined. '' for none. */
export const bandCueOf = (text) =>
  lines(text)
    .map((line) => CUE.exec(line)?.[1] ?? '')
    .filter(Boolean)
    .join(' ');

/** A slide's words without its band cue lines. */
export const withoutBandCue = (text) =>
  lines(text)
    .filter((line) => !CUE.test(line))
    .join('\n');

/** A slide's words with `cue` as its band cue, kept as one ChordPro comment line above them. A blank cue takes it away. */
export function withBandCue(text, cue) {
  const note = String(cue ?? '').replace(/[{}\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_CUE).trim();
  const body = withoutBandCue(text);
  return note ? [`{c: ${note}}`, ...(body.trim() ? [body] : [])].join('\n') : body;
}

/**
 * A slide's words as they are saved from the Chord Editor: lines of bracketed chords as plain chord lines, and no blank lines (a blank line
 * would start another slide when the song is next opened in the song form).
 */
export const normalizeChordText = (text) =>
  lines(text)
    .map((line) => bareChordLine(line.replace(/[ \t]+$/, '')))
    .filter((line) => line.trim())
    .join('\n');

/**
 * Tagged lyrics without their chords and band cues, for "Remove chords". A section left with nothing to sing goes too, tag and all, so no
 * empty slide is left behind.
 */
export function withoutChords(raw) {
  const parts = [[]];
  for (const line of lines(raw)) {
    if (sectionHeader(line)?.kind) parts.push([line]);
    else parts.at(-1).push(line);
  }
  return parts
    .flatMap((part, i) => {
      const [tag, body] = i === 0 ? [null, part] : [part[0], part.slice(1)];
      const had = body.some((line) => line.trim());
      const words = stripChords(body.join('\n')).trim();
      if (!words) return had || !tag ? [] : [tag];
      return [tag ? `${tag}\n${words}` : words];
    })
    .join('\n\n');
}

// ── Laying chords out above the words ────────────────────────────────────────────────────────────────────────────────────────────────

/** A line of ChordPro as pieces, each a chord (or null) and the words sung from it to the next one. */
export function chordSegments(line) {
  const text = String(line ?? '');
  const out = [];
  let chord = null;
  let from = 0;
  for (const m of text.matchAll(/\[([^\][\n]*)\]/g)) {
    if (!isChordToken(m[1])) continue;
    const words = text.slice(from, m.index);
    if (chord !== null || words) out.push({ chord, text: words });
    chord = m[1].trim();
    from = m.index + m[0].length;
  }
  const rest = text.slice(from);
  if (chord !== null || rest) out.push({ chord, text: rest });
  return out;
}

/** Pieces as whole words, so a line wraps between words and never between a chord and its syllable. */
function wordsOfSegments(segments) {
  const words = [[]];
  for (const { chord, text } of segments) {
    let first = true;
    // Each word with the space after it. No lookbehind: the Musicians View runs this on tablets whose Safari (before 16.4) cannot read one.
    for (const part of text.match(/\S+\s*|^\s+/g) ?? ['']) {
      words.at(-1).push({ chord: first ? chord : null, text: part });
      first = false;
      if (/\s$/.test(part)) words.push([]);
    }
  }
  return words.filter((word) => word.length);
}

/**
 * A slide's words laid out for a music stand, one row per line:
 *  - `{ kind: 'lyric', words }`: the words, each a list of pieces `{ chord, text }` with the chord that stands above its first letter;
 *  - `{ kind: 'chords', chords }`: a line of chords with nothing to sing, as the tokens to show in order;
 *  - `{ kind: 'cue', text }`: a note to the band.
 * Chords typed on their own line above the words are moved into them first, so both ways of writing a song look the same.
 */
export function chordRows(text) {
  const rows = [];
  for (const line of lines(chordSheetToChordPro(text))) {
    if (!line.trim()) continue;
    if (isDirective(line)) {
      const cue = CUE.exec(line)?.[1];
      if (cue) rows.push({ kind: 'cue', text: cue });
      continue;
    }
    if (labelledChords(line) !== null || isChordLine(line)) {
      rows.push({ kind: 'chords', chords: line.replace(/\]\s*\[/g, '  ').replace(/[[\]]/g, '').trim().split(/\s+/) });
      continue;
    }
    rows.push({ kind: 'lyric', words: wordsOfSegments(chordSegments(line)) });
  }
  return rows;
}

// ── Keeping chords when only the slides' cuts are known ──────────────────────────────────────────────────────────────────────────────

const plain = (text) => stripChords(text).replace(/\s+/g, ' ').trim();

/**
 * `pages` (the sung words of one stanza, cut into slides) with the chords of `text` put back: each page takes the lines of `text` whose words
 * it holds, with the band's lines above them. Null when the pages are not those words in that order, so the caller keeps the plain pages.
 */
export function rechordPages(text, pages) {
  const source = lines(text);
  const out = [];
  let at = 0;
  for (const page of pages ?? []) {
    const want = String(page ?? '').split('\n').filter((line) => line.trim());
    const took = [];
    for (const line of want) {
      while (at < source.length && !hasSungWords(source[at])) {
        if (source[at].trim()) took.push(source[at]);
        at += 1;
      }
      if (at >= source.length || plain(source[at]) !== plain(line)) return null;
      took.push(source[at]);
      at += 1;
    }
    out.push(took);
  }
  const rest = source.slice(at);
  if (rest.some((line) => hasSungWords(line)) || out.length === 0) return null;
  out.at(-1).push(...rest.filter((line) => line.trim()));
  return out.map((took) => took.join('\n'));
}
