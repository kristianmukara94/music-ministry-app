// Finding the response for a Responsorial Psalm in the parish's own Lectionary. No response texts ship with the app, so the only ones it can
// offer are those saved before: the same psalm comes round again, on this date's liturgical day in a later year or on another day.
//
// Pure, so it runs in the main process and under node:test. Run with: node --test shared/psalm-lookup.test.js
import { parseLectionaryCitation } from './lectionary-citation.js';
import { expandReference } from './reading-display.js';
import { dateOfIso, dayCodeOf } from './liturgical-day.js';

/** One key for the ways of writing a citation: "Ps 1:1–4" and "Psalm 1:1-4" are the same psalm. '' for none. */
export function psalmKeyOf(citation) {
  const full = expandReference(citation);
  const parsed = parseLectionaryCitation(full);
  if (parsed) return JSON.stringify([parsed.code, parsed.passages]);
  return full.replace(/[–—]/g, '-').replace(/\s+/g, '').toLowerCase();
}

const same = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The response to offer for `citation` on `date`, from `rows` ({ date, citation, response }, the latest saved first): the one saved for the
 * same psalm on the same liturgical day, otherwise the one every other date with this psalm agrees on. '' when there is none, or when they
 * differ, since a psalm's response changes with the day and a wrong one is worse than none.
 */
export function pickPsalmResponse(rows, { date, citation }) {
  const key = psalmKeyOf(citation);
  if (!key) return '';
  const matches = rows.filter((row) => row.date !== date && String(row.response ?? '').trim() && psalmKeyOf(row.citation) === key);
  const code = dayCodeOf(dateOfIso(date));
  const sameDay = matches.find((row) => dayCodeOf(dateOfIso(row.date)) === code);
  if (sameDay) return sameDay.response;
  return new Set(matches.map((row) => same(row.response))).size === 1 ? matches[0].response : '';
}
