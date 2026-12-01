// The text of a reading drafted from the offline Bible: clean prose with no verse numbers, and the Gospel Acclamation framed by its
// acclamation. Only for text being drafted: what the operator saved or typed is never passed through here to be rewritten.
//
// Pure, so it runs in the renderer and under node:test. Run with: node --test shared/bible-draft.test.js
import { GOSPEL, hasResponse } from './daily-readings.js';
import { LECT_LANGS, lectT } from './lectionary-i18n.js';
import { dateOfIso } from './liturgical-day.js';
import { seasonOf } from './liturgical-season.js';

const ACCLAMATION = 'Gospel Acclamation';
const ACCLAMATION_KEYS = ['acclamationAlleluia', 'acclamationLent'];

/** Text without the verse number that starts a line ("12 Word", "12a Word"). Numbers inside a line stay. */
export const stripVerseNumbers = (text) => String(text ?? '').replace(/^[ \t]*\d{1,3}[a-z]?[ \t ]+(?=\S)/gm, '');

/** The acclamation sung around the Gospel verse on `date` ("YYYY-MM-DD"). The Alleluia is not sung in Lent, Holy Week included. */
export function acclamationFor(date, language = 'en') {
  const season = date ? seasonOf(dateOfIso(date)) : null;
  return lectT(language, season === 'lent' || season === 'holy-week' ? 'acclamationLent' : 'acclamationAlleluia');
}

const endingKey = (readingType) =>
  readingType === GOSPEL ? 'endingGospel' : readingType === 'First Reading' || readingType === 'Second Reading' ? 'endingWord' : null;

/**
 * The draft for a reading from its `passages` (arrays of { text } verses), one verse to a line. A psalm is sung by stanza, so a blank line
 * parts its passages. A spoken reading closes with its ending, and the Gospel Acclamation has its acclamation before and after the verse.
 */
export function bibleDraftText(passages, readingType, { language = 'en', date } = {}) {
  const stanzas = hasResponse(readingType);
  const body = passages.map((verses) => verses.map((v) => String(v.text).trim()).join('\n')).join(stanzas ? '\n\n' : '\n');
  if (readingType === ACCLAMATION) {
    const frame = acclamationFor(date, language);
    return [frame, body, frame].join('\n');
  }
  const ending = endingKey(readingType);
  // No blank line before the ending. Without verse numbers, readingUnits (reading-display.js) cuts at blank lines, and a verse range saved
  // on a plan would then select the ending alone. As one block, any range shows the whole reading.
  return ending ? `${body}\n${lectT(language, ending)}` : body;
}

/**
 * A draft's words alone, to tell whether saved text is still what the Bible gave: without verse numbers or acclamation lines, so a draft
 * saved with numbers or without its framing still counts.
 */
export function comparableDraft(text) {
  const frames = new Set(LECT_LANGS.flatMap((lang) => ACCLAMATION_KEYS.map((key) => lectT(lang, key))));
  return stripVerseNumbers(text)
    .split('\n')
    .filter((line) => !frames.has(line.trim()))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
