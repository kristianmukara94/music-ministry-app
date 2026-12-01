import type { CardBackground } from './card-background.js';

export type ReadingDisplayMode = 'reference' | 'response' | 'fullText';

export interface VerseRange {
  start: number;
  end: number;
}

/** How a Holy Mass reading slot is shown. Absent on a plan saved before this, which reads as `{ displayMode: 'reference' }`. */
export interface ReadingDisplay {
  displayMode: ReadingDisplayMode;
  verseRange?: VerseRange;
  /** What is drawn behind the slot's card or verse slides. Absent: the plan's own background. */
  cardBackground?: CardBackground;
}

export interface VerseBounds {
  min: number;
  max: number;
}

export interface ReadingUnit {
  n: number;
  lines: string[];
}

export interface ParsedReading {
  kind: 'verse' | 'part';
  before: string[];
  units: ReadingUnit[];
  after: string[];
}

export interface RangePreset {
  id: string;
  label: string;
  range: VerseRange | null;
}

export type ReadingView =
  | { mode: 'reference'; reference: string }
  | { mode: 'response'; reference: string; response: string }
  | { mode: 'fullText'; text: string; reference: string; range: VerseRange | null };

export const DISPLAY_READING_TYPES: readonly string[];
export const DISPLAY_MODES: readonly ReadingDisplayMode[];
export const DEFAULT_READING_DISPLAY: Readonly<ReadingDisplay>;
export const RESPONSE_READING_TYPES: readonly string[];
export function defaultDisplayMode(readingType: string): 'reference' | 'response';
export function defaultReadingDisplay(readingType: string): ReadingDisplay;
export function stripResponseMark(text: unknown): string;
export function psalmResponseOf(input?: { response?: string; rawText?: string }): string;
export function responseCardText(reference: string, response: string): string;
export const MAX_VERSE: number;

export function takesDisplay(readingType: string): boolean;
export function normalizeVerseRange(range: unknown): VerseRange | null;
export function normalizeReadingDisplay(value: unknown, readingType?: string): ReadingDisplay;
export function sameReadingDisplay(a: unknown, b: unknown): boolean;
export function isDefaultReadingDisplay(value: unknown): boolean;

export function displayToJson(value: unknown): string | null;
export function displayFromJson(text: unknown): ReadingDisplay;
export function displayWireFields(value: unknown, readingType?: string): { displayMode: ReadingDisplayMode; verseRange?: VerseRange; cardBackground?: CardBackground };
export function displayFromWire(item: unknown): ReadingDisplay;

export function readingUnits(rawText: string): ParsedReading;
export function unitBounds(parsed: ParsedReading | null | undefined): VerseBounds | null;
export function clampVerseRange(range: unknown, bounds: VerseBounds | null): VerseRange | null;
export function rangeText(range: VerseRange): string;
export function rangePresets(bounds: VerseBounds | null): RangePreset[];
export function sliceReadingText(rawText: string, range: unknown): string;
export function rangeReference(citation: string, range: unknown, kind?: 'verse' | 'part'): string;
export function citationVerseBounds(citation: string): VerseBounds | null;
export function readingView(input: { readingType: string; citation: string; rawText: string; display?: unknown; response?: string }): ReadingView;

/** The full names of the 73 books of the Catholic Bible. */
export const CATHOLIC_BOOKS: readonly string[];
export function bookNameOf(text: unknown): string | null;
/** A reference as it is shown, its book named in full. Anything else comes back unchanged. */
export function expandReference(citation: unknown): string;
export function isScriptureReference(line: unknown): boolean;
