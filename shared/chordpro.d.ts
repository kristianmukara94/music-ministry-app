export interface ChordPiece {
  /** The chord above the first letter, or null. "*Hold" is a note to the band, shown without its star. */
  chord: string | null;
  text: string;
}
export type ChordRow =
  | { kind: 'lyric'; words: ChordPiece[][] }
  | { kind: 'chords'; chords: string[] }
  | { kind: 'cue'; text: string };

export const MAX_CUE: number;
export function transposeChord(chord: string, semitones: number, fromKey?: string): string;
export function transposeText(text: string, semitones: number, options?: { fromKey?: string; tagged?: boolean }): string;
export function chordsIn(text: string, options?: { tagged?: boolean }): string[];
/** The likely key of a run of chords, or '' when there are too few to say. */
export function detectKey(chords: string[] | string): string;
export function keyFit(chords: string[] | string, key: string): number;
export function semitonesBetween(fromKey: string, toKey: string): number;
export function mergeChordLine(chordLine: string, lyricLine: string): string;
/** A line of words with chords put in at their columns, left to right. */
export function placeChords(chords: { at: number; chord: string }[], lyricLine: string): string;
export function chordSheetToChordPro(text: string): string;
export function bandCueOf(text: string): string;
export function withoutBandCue(text: string): string;
export function withBandCue(text: string, cue: string): string;
export function normalizeChordText(text: string): string;
/** Tagged lyrics without chords and band cues; a section with nothing left to sing goes. */
export function withoutChords(raw: string): string;
export function chordSegments(line: string): ChordPiece[];
export function chordRows(text: string): ChordRow[];
/** Slides of plain words with the chords of `text` put back, or null when they are not the same words. */
export function rechordPages(text: string, pages: string[]): string[] | null;
