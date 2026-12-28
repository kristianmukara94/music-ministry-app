export type CleanupLanguage = 'EN' | 'TL' | 'CEB';

export interface CleanupSong {
  id: number;
  title: string;
  composer?: string;
  language: CleanupLanguage;
  categories?: string[];
  stanzaCount?: number;
  /** How many setlist and plan rows play the song. */
  useCount?: number;
  /** Every stanza's words. */
  text?: string;
}

export type JunkReason = 'number' | 'chords';

/** A title as it is compared: letter case, accents and punctuation aside. */
export function plainKey(title: string): string;
export function junkReason(title: string): JunkReason | null;
export function findJunk<S extends CleanupSong>(songs: S[]): { song: S; reason: JunkReason }[];
export function findDuplicates<S extends CleanupSong>(songs: S[]): { key: string; songs: S[]; sameWords: boolean }[];
export function detectLanguage(text: string): CleanupLanguage | null;
export const MASS_PART_RULES: { part: string; categories: string[]; title: string[]; lyrics: string[] }[];
export function detectMassPart(song: { title?: string; text?: string }): string | null;
export function categoryForPart(part: string | null, categoryNames: string[]): string | null;
export function suggestTags<S extends CleanupSong>(
  songs: S[],
  categoryNames: string[],
): { song: S; language: CleanupLanguage | null; songCategory: string | null; unfiled: boolean }[];
export function setlistQueueRows(
  entries: { hymnId: number; title: string; category: string; deleted?: boolean }[],
  planItems?: { module: string; sourceId: string }[],
): {
  rows: { block: 'introductory' | 'word' | 'eucharist' | 'communion' | 'concluding'; module: 'lyrics'; sourceId: string; label: string }[];
  skipped: number;
};
