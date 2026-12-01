import { bridge } from '../live/bridge';
import { GOSPEL_ACCLAMATION } from '../../shared/pw.js';
import { PSALM } from '../../shared/daily-readings.js';
import type { ReadingRow } from '../lectionary/types';

/**
 * The readings a Holy Mass slot can take for `date`: those saved with their text, and the psalm with only its reference or response (its
 * short card needs no more). The Gospel Acclamation is for Praise & Worship, so it is not listed.
 */
export async function dayReadingsFor(date: string): Promise<ReadingRow[]> {
  const day = await bridge.lectionary.getDay(date);
  return day.readings.filter(
    (r) =>
      r.readingType !== GOSPEL_ACCLAMATION &&
      (r.readingType === PSALM ? [r.rawText, r.citation, r.congregationResponse] : [r.rawText]).some((value) => value?.trim()),
  );
}
