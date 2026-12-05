export const SONG_KEYS: readonly string[];
export function cleanChoirSheet(raw: string): string;
export function firstLyricLine(raw: string): string;
export function suggestFromPaste(
  sheet: { title: string; raw: string },
  categoryNames: readonly string[],
): { title: string; language: 'EN' | 'TL' | 'CEB' | null; songCategory: string | null };
