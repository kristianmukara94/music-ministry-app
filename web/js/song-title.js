// What a song title is, and is not. A song book's text gives the importer lines like "Am  D  G  C", "106" or "Ref: ..." that look like a short
// title but are a chord line, a page number or a cue, and a title typed in a contents list often ends in the song's page number after a tab
// ("ALELUYA<tab>37"). Pure, shared by the bulk importer and the website's Songs page (web/js/song-title.js is a byte copy, kept equal by a test).

const CHORD = /^[A-G][#b]?(?:m|M|maj|min|dim|aug|sus)?\d{0,2}(?:\/[A-G][#b]?)?$/;
/** Cue words a song book puts before a line, so the line is a section of the song and not its name. */
const CUE = /^\s*(?:ref|refrain|intro|koro|coro|end|ending|verse|coda|bridge|interlude|outro|chorus)\b\.?\s*\d?\s*[:.]?/i;

/** True when every word of the line is a chord (Am, F#m7, D/F#, ...) or a bar mark between chords. */
export function isChordLine(text) {
  const words = String(text ?? '').replace(/[()|,\-–—]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => CHORD.test(w));
}

/** True when the text is only a number: a page or song number, never a name. */
export const isNumberOnly = (text) => /^\s*\d+\s*$/.test(String(text ?? ''));

/**
 * Why a title is not a real title: 'empty', 'number' (106), 'chord' (A, Am D G C), 'cue' (Ref: ..., Intro: G - Dm7), or null when it can be one.
 * A lone chord letter such as "A" counts as a chord, since a one-letter song title is far more likely a stray chord than a song.
 */
export function titleProblem(title) {
  const t = String(title ?? '').trim();
  if (!t) return 'empty';
  if (isNumberOnly(t)) return 'number';
  if (isChordLine(t)) return 'chord';
  if (CUE.test(t)) return 'cue';
  return null;
}

/**
 * A title split from the song book number typed after it. Only a number set apart by a tab or two or more spaces is taken as the number
 * ("ALELUYA   37"), because "PSALM 23" or "AMAHAN NAMO (1)" has a number that belongs to the name. { title, code }; code is '' for none.
 */
export function splitSongbookNumber(raw) {
  const s = String(raw ?? '');
  const m = /(?:\t|\s{2,})(\d{1,3})\s*$/.exec(s);
  return m && m.index > 0 ? { title: s.slice(0, m.index), code: m[1] } : { title: s, code: '' };
}

/** A title tidied: broken or curly quotes made plain, spaces closed, no stray comma, colon or dash at the ends, and "NAME, (WHO)" read as "NAME (WHO)". */
export function tidyTitle(raw) {
  return String(raw ?? '')
    .replace(/\uFFFD([^\uFFFD]+)\uFFFD/g, '"$1"')
    .replace(/[\u2018\u2019\uFFFD]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/,\s*\(/g, ' (')
    .replace(/\s+,/g, ',')
    .replace(/^[\s,;:\-–—]+|[\s,;:\-–—]+$/g, '')
    .trim();
}

/** The key a title sorts by: no leading punctuation or quotes, so '"This I Believe"' files under T. Compare with numeric: true so 33 comes before 106. */
export const titleSortKey = (title) => String(title ?? '').replace(/^[^\p{L}\p{N}]+/u, '');
