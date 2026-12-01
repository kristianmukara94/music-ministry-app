import type { TextStyle } from '../../shared/text-style';

export type ReadingType = 'First Reading' | 'Responsorial Psalm' | 'Second Reading' | 'Gospel Acclamation' | 'Gospel' | 'Prayer of the Faithful';

export const READING_TYPES: readonly ReadingType[] = ['First Reading', 'Responsorial Psalm', 'Second Reading', 'Gospel Acclamation', 'Gospel', 'Prayer of the Faithful'];

/** The day's response and intentions for the Prayer of the Faithful slot of a Holy Mass plan. Like the psalm, its response is pinned above every slide. */
export const PRAYER_OF_THE_FAITHFUL: ReadingType = 'Prayer of the Faithful';

/** Entered in the Lectionary for Praise & Worship. The Mass planner leaves it out of its library. */
export const GOSPEL_ACCLAMATION: ReadingType = 'Gospel Acclamation';

export interface ReadingRow {
  readingType: ReadingType;
  citation: string;
  congregationResponse: string;
  rawText: string;
  /** How this reading is set on the projector. Null keeps the default look. */
  style: TextStyle | null;
}

export interface LectionaryDay {
  date: string;
  seasonInfo: string;
  readings: ReadingRow[];
}

export interface SaveReadingInput {
  date: string;
  readingType: ReadingType;
  seasonInfo: string;
  citation: string;
  congregationResponse: string;
  rawText: string;
  style?: TextStyle | null;
}

/** What is saved on one date: the day's label, and the slots that have a reading. */
export interface LectionaryOverviewDay {
  date: string;
  seasonInfo: string;
  slots: ReadingType[];
}

/** What is in the library, and the slots saved on each date of the range that was asked for. */
export interface LectionaryOverview {
  readings: number;
  days: number;
  earliest: string | null;
  latest: string | null;
  bySlot: Record<ReadingType, number>;
  range: LectionaryOverviewDay[];
}

export interface LectionaryBackupResult {
  path: string;
  readings: number;
}

export interface LectionaryApi {
  getDay(date: string): Promise<LectionaryDay>;
  saveReading(input: SaveReadingInput): Promise<boolean>;
  /** Fills the day's psalm reference and response where empty. Resolves true when something changed. */
  ensurePsalm(input: { date: string; citation: string; seasonInfo: string }): Promise<boolean>;
  clearReading(date: string, readingType: ReadingType): Promise<boolean>;
  setSeasonInfo(date: string, seasonInfo: string): Promise<number>;
  /** Library totals, and the slots saved on each date from `from` to `to` (at most 400 days). Read only. */
  overview(from: string, to: string): Promise<LectionaryOverview>;
  /** Asks where to save, then writes every reading to a JSON file. Null when cancelled. */
  exportJSON(): Promise<LectionaryBackupResult | null>;
  /** Asks for a backup file and restores it. A file with any bad reading changes nothing. Null when cancelled. */
  importJSON(): Promise<LectionaryBackupResult | null>;
  /**
   * Fills a date from the CBCP's Daily Readings page and saves it. Slots with text are kept unless `overwrite`. Offline, the copy kept from
   * an earlier fetch is used.
   */
  /** Sync CBCP: fetches `from` and the days after it into the Lectionary and the offline cache. */
  syncCbcp(from: string, days?: number): Promise<{ ok: boolean; date: string; message?: string; fromCache?: boolean; saved?: ReadingType[]; kept?: ReadingType[] }[]>;
  /** Automatic CBCP sync: cached days apply with no network, the rest are fetched; never rejects. */
  ensureCbcp(from: string, days?: number): Promise<{ ok: boolean; date: string; message?: string; offline?: boolean; fromCache?: boolean; saved?: ReadingType[]; kept?: ReadingType[] }[]>;
  fetchCbcpDay(date: string, options?: { overwrite?: boolean }): Promise<{ date: string; seasonInfo: string; fromCache: boolean; saved: ReadingType[]; kept: ReadingType[] }>;
}
