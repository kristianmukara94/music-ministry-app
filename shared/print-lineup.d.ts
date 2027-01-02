import type { ChordSong } from './lineup-chords.js';
import type { TextCase } from './text-fit.js';

export { songKeyLabel } from './lineup-chords.js';

export type PrintLayout = 'double' | 'single';
export const PRINT_LAYOUTS: readonly PrintLayout[];
export const DEFAULT_PRINT_LAYOUT: PrintLayout;
export function printLayoutOf(value: unknown): PrintLayout;
export function copiesFor(layout: unknown): 1 | 2;

export type PaperSize = 'A4' | 'Letter' | 'Legal';
export const PAPER_SIZES: readonly PaperSize[];
export const DEFAULT_PAPER_SIZE: PaperSize;
export const PAPER_MM: Readonly<Record<PaperSize, { width: number; height: number }>>;
export function paperSizeOf(value: unknown): PaperSize;

export type ColorMode = 'color' | 'bw';
export const COLOR_MODES: readonly ColorMode[];
export const DEFAULT_COLOR_MODE: ColorMode;
export function colorModeOf(value: unknown): ColorMode;

export interface PrintItem {
  kind: 'song' | 'prayer' | 'reading' | 'other';
  title: string;
  /** Songs only: the saved key, or the likely one of a song with chords and no key. */
  key: string | null;
  /** Songs only, and only when the song has intro chords: "G – D – Em – C". */
  intro?: string;
}

export interface PrintEntry {
  /** The slot's place in the Holy Mass, or the card's number in the Lineup ("01"). Empty for an additional Holy Mass item. */
  number: string;
  /** The slot's or the card's name. */
  name: string;
  /** The icon the row prints with. */
  kind: PrintItem['kind'];
  /** The card's runtime in minutes (Praise & Worship), or null. */
  minutes: number | null;
  /** A song or prayer slot with nothing chosen yet: it prints a line to write one in by hand. */
  writeIn?: boolean;
  items: PrintItem[];
}

export interface PrintSection {
  heading: string;
  minutes: number | null;
  entries: PrintEntry[];
}

export interface PrintLineup {
  type: 'mass' | 'pw' | 'setlist';
  title: string;
  subtitle: string;
  /** The whole lineup's runtime in minutes, or null when it has none. */
  minutes: number | null;
  sections: PrintSection[];
}

export function massPrintLineup(
  items: readonly { block: string; module: string; sourceId: string; label: string; slot?: string | null }[],
  options?: { title?: string; subtitle?: string; lang?: string; songOf?: (item: { module: string; sourceId: string }) => ChordSong | null | undefined },
): PrintLineup;

export function pwPrintLineup(
  session: { groups?: { key: string; name: string }[]; segments: { group: string; name: string; content: unknown }[] } | null | undefined,
  options?: {
    title?: string;
    subtitle?: string;
    hymns?: Readonly<Record<number, ({ title: string } & ChordSong) | undefined>>;
    noteTitle?: (id: number) => string | null | undefined;
    labels?: { pictures?: string; prayer?: string };
  },
): PrintLineup;

export function setlistPrintLineup(
  entries: readonly { hymnId: number; title: string; musicalKey?: string | null; deleted?: boolean | number }[],
  options?: {
    title?: string;
    subtitle?: string;
    songs?: Readonly<Record<number, ({ title: string } & ChordSong) | undefined>>;
    /** How far the setlist's key stepper has moved a song, in semitones. */
    semitonesOf?: (hymnId: number) => number;
  },
): PrintLineup;

export function casePrintLineup(lineup: PrintLineup, mode: TextCase | string): PrintLineup;
