/** A song as the Import drawer opens with it. Nothing is saved until the operator presses Save. */
export interface ImportedSong {
  source: 'genius' | 'ultimate-guitar' | 'page' | 'selection' | 'paste';
  title: string;
  artist: string;
  /** The song book number typed after the title, or ''. */
  code: string;
  /** Tagged lyrics with inline chords. */
  raw: string;
  hasChords: boolean;
  /** The likely key, or '' when there are no chords to tell it by. */
  key: string;
  capo: number;
  /** Null when the words do not clearly say. */
  language: 'EN' | 'TL' | 'CEB' | null;
}
/** What the browser script copies out of a page. All of it is untrusted text. */
export interface PageCopy {
  url: string;
  headings?: string[];
  artist?: string;
  selection?: string;
  containers?: string[];
  store?: string;
  facts?: string;
  pre?: string[];
  blocks?: { text: string; links?: number; hint?: boolean }[];
}
export type TitleProblem = 'empty' | 'number' | 'chord' | 'cue';

export const MAX_PAGE_TEXT: number;
export function plainText(value: unknown): string;
export function htmlToText(html: string): string;
export function songHeader(line: string): { type: string | null; number: number; times: number } | null;
export function toTaggedSong(text: string): string;
export function importTitleProblem(title: string): TitleProblem | null;
export function cleanSongTitle(raw: string): { title: string; code: string };
export function readPageTitle(heading: string, options?: { artistFirst?: boolean }): { title: string; artist: string };
export function parseGenius(page: { containers?: unknown; heading?: string; artist?: string }): { title: string; artist: string; text: string };
export function ugToChordPro(content: string): string;
export function parseUltimateGuitar(page: { store?: string; pre?: unknown; heading?: string; headings?: string[]; facts?: string }): { title: string; artist: string; text: string; key: string; capo: number };
export function parsePage(page: { blocks?: unknown; headings?: unknown }): { title: string; artist: string; text: string };
export function songFromParts(parts: { title: string; artist?: string; text: string; key?: string; capo?: number }, source: ImportedSong['source']): ImportedSong | null;
export function songFromPage(page: PageCopy | null | undefined): ImportedSong | null;
export function songFromPaste(text: string): ImportedSong | null;
export function isSingable(slides: { lyricsText: string }[] | null | undefined): boolean;
