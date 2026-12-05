// Helpers for the Add / Edit Song form: the key list, cleaning a pasted choir sheet, and what a pasted song suggests for the
// empty fields. Pure: no Electron or DOM imports.
import { stripChords } from './chords.js';
import { categoryForPart, detectLanguage, detectMassPart } from './hymnal-cleanup.js';
import { sectionHeader } from './lyrics-parser.js';
import { cleanLyricText } from './lyrics-import.js';

/** The keys the form offers: relative major and minor pairs, the common ones first. */
export const SONG_KEYS = ['C', 'Am', 'G', 'Em', 'D', 'Bm', 'A', 'F#m', 'E', 'C#m', 'F', 'Dm', 'Bb', 'Gm', 'Eb', 'Cm', 'B', 'G#m', 'F#', 'Ebm', 'C#', 'Bbm', 'Db', 'Fm', 'Gb', 'Ab'];

// A hyphen that splits one word into sung syllables: spaced ("A - men") or repeated ("a---men"). A single unspaced hyphen
// ("pag-ibig", "kaloy-i") is part of the word, and en and em dashes are punctuation; both stay.
const SYLLABLE_BREAK = /(?<=\p{L})(?:[ \t]*-{2,}[ \t]*|[ \t]+-[ \t]+)(?=\p{L})/gu;
// A held last syllable: "men---".
const HELD_NOTE = /(?<=\p{L})[ \t]*-{2,}(?=[\s,.;:!?]|$)/gu;

/** Pasted choir-sheet text without chords and syllable hyphens. Section tags such as [C] and [B] are kept, though they look like chords. */
export function cleanChoirSheet(raw) {
  const out = [];
  for (const line of String(raw ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    // An unknown tag such as [G] or [Am] is a chord.
    if (sectionHeader(line)?.kind) {
      out.push(line);
      continue;
    }
    // Chords go first, so a chord line such as "G - D - Em" is not joined into one "word".
    const words = stripChords(line);
    if (line.trim() && !words.trim()) continue;
    out.push(words.replace(SYLLABLE_BREAK, '').replace(HELD_NOTE, ''));
  }
  return cleanLyricText(out.join('\n'));
}

const MAX_SUGGESTED_TITLE = 120;

/** The first line that is sung: not a section tag, not chords. '' when there is none that fits a title. */
export function firstLyricLine(raw) {
  for (const line of String(raw ?? '').split(/\r?\n/)) {
    if (sectionHeader(line) || /^\s*\[[^\]]*\]\s*$/.test(line)) continue;
    const words = stripChords(line).trim().replace(/[\s,.;:]+$/, '');
    if (words) return words.length <= MAX_SUGGESTED_TITLE ? words : '';
  }
  return '';
}

/**
 * What a pasted song sheet ({ title, raw }, from splitSongSheet) suggests: its title, its language when the words clearly say
 * so, and a song category from the operator's list when it sings a part of the Holy Mass. Each is '' or null when unsure.
 */
export function suggestFromPaste(sheet, categoryNames) {
  const title = sheet?.title || firstLyricLine(sheet?.raw);
  const text = sheet?.raw ?? '';
  return {
    title,
    language: detectLanguage(`${title}\n${text}`),
    songCategory: categoryForPart(detectMassPart({ title, text }), categoryNames),
  };
}
