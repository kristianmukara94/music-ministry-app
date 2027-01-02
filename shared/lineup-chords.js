// A song's key and intro chords for a musician's handout: "Key: G · Intro: G – D – Em – C". One helper, read by every Print Lineup (Holy Mass,
// Praise & Worship and setlists) and by the Musicians View's song list. Pure, and laptop only: nothing here is sent to the website.
import { CHORD, isBandOnly, isChordLine, isDirective, labelledChords } from './chords.js';
import { bandCueOf, chordsIn, detectKey, transposeChord } from './chordpro.js';
import { transposeKey } from './setlist-tools.js';

/** Key values that mean "no key was set": printed as nothing at all, never as an empty badge or a dash. */
const NO_KEY = new Set(['', 'none', 'n/a', 'na', '-', '--', '—', '–', 'null', 'undefined']);

/**
 * A song's musical key as it should print, or null when no key was set: null, undefined, an empty string, "None", "-", "N/A" and the like
 * all print nothing.
 */
export function songKeyLabel(key) {
  if (key == null) return null;
  const text = String(key).trim();
  return NO_KEY.has(text.toLowerCase()) ? null : text;
}

/** The most chords an intro prints. A longer one ends in "…", so one song never takes over the sheet. */
export const MAX_INTRO_CHORDS = 16;
const JOIN = ' – ';

// Between two chords: spaces, bars, dashes, brackets, and a comma that is not inside a chord's own brackets, as in A7(#9,b13).
const BETWEEN = /(?:[\s|\-–—[\]]|,(?![^\s()]*\)))+/;
// What may stand among chords without ending the run: a repeat mark, "no chord", beat marks.
const MARK = /^(?:\(?(?:x\d+|\d+x)\)?|N\.?C\.?|[/%:‖.]+)$/i;

/**
 * The chords a line starts with. Words after them ("slowly, piano only") are notes and are left out, but then it takes two chords to be a run
 * of chords: "A cappella" and "Am I" are words.
 */
function chordRun(line) {
  const found = [];
  for (const token of String(line ?? '').split(BETWEEN).filter(Boolean)) {
    const bare = token.replace(/^\((.+)\)$/, '$1');
    if (CHORD.test(token)) found.push(token);
    else if (CHORD.test(bare)) found.push(bare);
    else if (!MARK.test(token)) return found.length > 1 ? found : [];
  }
  return found;
}

/** The chords of one line of an intro, however it is written: a chord line, a labelled one, bracketed chords, or a note to the band. */
function lineChords(line) {
  if (isDirective(line)) return chordRun(bandCueOf(line));
  const marked = chordsIn(line);
  return marked.length || labelledChords(line) !== null ? marked : chordRun(line);
}

const linesOf = (stanza) => String(stanza?.lyricsText ?? '').split(/\r?\n/);
const INTRO_LINE = /^\s*\[?\s*intro\b\.?\s*\d*\s*\]?\s*[:\-–—]?\s*(.*)$/i;

/** The chords of an "Intro: G D Em C" line or {c: Intro G D} cue, with the chord lines that carry it on. Empty when there is none. */
function labelledIntro(stanza) {
  const lines = linesOf(stanza);
  for (const [i, line] of lines.entries()) {
    const label = INTRO_LINE.exec(isDirective(line) ? bandCueOf(line) : line);
    if (!label) continue;
    const found = chordRun(label[1]);
    if (label[1].trim() && found.length === 0) continue;
    // A chord line straight above words belongs to those words, and not to the intro.
    for (let j = i + 1; j < lines.length && isChordLine(lines[j]) && (!lines[j + 1]?.trim() || isChordLine(lines[j + 1])); j += 1) found.push(...chordRun(lines[j]));
    if (found.length) return found;
  }
  return [];
}

/** The chords a song opens with, before anyone sings: from its Intro part, else an "Intro:" line, else an instrumental slide in front. */
function introChords(stanzas) {
  for (const stanza of stanzas) {
    if (!/^intro\b/i.test(String(stanza?.stanzaType ?? '').trim())) continue;
    const found = linesOf(stanza).flatMap(lineChords);
    if (found.length) return found;
  }
  for (const stanza of stanzas) {
    const found = labelledIntro(stanza);
    if (found.length) return found;
  }
  const first = stanzas[0];
  return first && isBandOnly(first.lyricsText) && !/^(?:outro|ending)\b/i.test(String(first.stanzaType ?? '')) ? linesOf(first).flatMap(lineChords) : [];
}

/**
 * A song's `{ key, intro }` for a handout, either of them null when the song does not have it, or null when it has neither, so its row prints
 * with nothing added. The key is the saved one, or the likely one of a song that has chords and no key. `semitones` moves both, as the key
 * stepper of a setlist does; the saved song is not changed.
 */
export function extractLineupChordInfo(song, { semitones = 0 } = {}) {
  const stanzas = Array.isArray(song?.stanzas) ? song.stanzas : [];
  const step = Math.trunc(Number(semitones) || 0);
  const home = songKeyLabel(song?.musicalKey ?? song?.key) ?? (detectKey(stanzas.flatMap((s) => chordsIn(s?.lyricsText ?? ''))) || null);
  const chords = introChords(stanzas).map((chord) => transposeChord(chord, step, home ?? ''));
  const key = home && (transposeKey(home, step) ?? home);
  const intro = chords.length ? chords.slice(0, MAX_INTRO_CHORDS).join(JOIN) + (chords.length > MAX_INTRO_CHORDS ? ' …' : '') : null;
  return key || intro ? { key, intro } : null;
}
