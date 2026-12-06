// Two rules of the Liturgical Plan editor. Pure. Run with: node --test shared/plan-editor-rules.test.js
import { acclamationFor } from './bible-draft.js';
import { detectLanguage } from './hymnal-cleanup.js';
import { LECT_LANGS, lectT } from './lectionary-i18n.js';
import { calendarDayOf } from './liturgical-calendar.js';

const PENITENTIAL = ['advent', 'lent', 'holy-week'];

/**
 * Whether the Gloria is left out of a Holy Mass: any Advent or Lent day (`readingsDate`: the day it celebrates) that is not a solemnity or
 * feast. Holy Thursday sings it, and so does Simbang Gabi / Misa de Gallo, which is known by the plan's name.
 */
export function gloriaOmitted(readingsDate, planName = '') {
  if (!readingsDate || /simbang gabi|misa de gallo/i.test(String(planName))) return false;
  const { season, rank, code } = calendarDayOf(readingsDate);
  return PENITENTIAL.includes(season) && rank !== 'solemnity' && rank !== 'feast' && code !== 'holy-thu';
}

/**
 * What the Gospel Acclamation card shows from the day's Lectionary entry: the acclamation sung on `date` (no Alleluia in Lent) and the
 * verse, without the acclamation lines saved around it. Null when no verse text is saved.
 */
export function gospelAcclamationOf(rawText, date, language = 'en') {
  const frames = new Set(LECT_LANGS.flatMap((lang) => [lectT(lang, 'acclamationAlleluia'), lectT(lang, 'acclamationLent')]));
  const verse = String(rawText ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    // The refrain lines: framing from a Bible draft, "R. ..." from the CBCP, or a bare "Alleluia, alleluia."
    .filter((line) => line && !frames.has(line) && !/^(R\.|℟)/i.test(line) && !/^((alleluia|aleluya)[\s,.!]*)+$/i.test(line))
    .map((line) => line.replace(/^(V\.|℣)\s*/i, ''))
    .join(' ');
  return verse ? { response: acclamationFor(date, language), verse } : null;
}

/**
 * Whether a saved acclamation can be shown in a plan of `language` ('en', 'tl' or 'ceb'). The record does not say its language, so it is
 * told from the verse's words, then from the acclamation lines saved around it. Text that gives no sign either way is shown.
 */
export function acclamationMatches(rawText, language) {
  const verse = gospelAcclamationOf(rawText, '2000-01-01')?.verse ?? '';
  const detected = detectLanguage(verse)?.toLowerCase();
  if (detected) return detected === language;
  const lines = String(rawText ?? '').split(/\r?\n/).map((line) => line.trim().replace(/^(R\.|℟\.?)\s*/i, ''));
  const lent = LECT_LANGS.find((lang) => lines.includes(lectT(lang, 'acclamationLent')));
  if (lent) return lent === language;
  // "ang", "sa", "mga" are Tagalog and Cebuano alike, and "Aleluya" is their spelling: neither belongs in an English plan.
  const filipino = (verse.match(/(?<![\p{L}-])(ang|sa|mga)(?![\p{L}-])/giu) ?? []).length >= 2 || lines.some((line) => /^aleluya\b/i.test(line));
  return !(filipino && language === 'en');
}
