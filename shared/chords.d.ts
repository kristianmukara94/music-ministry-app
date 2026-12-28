import type { Frame } from './live.js';

export const CHORD: RegExp;
export function isChordLine(line: string): boolean;
/** What stands in one chord bracket: a chord, several, "N.C.", or a note to the band ("*Hold"). */
export function isChordToken(inside: string): boolean;
/** The chords of a line such as "Intro: G - Dm7", or null. */
export function labelledChords(line: string): string | null;
export function isDirective(line: string): boolean;
/** A line only for the band: chords, labelled chords or a directive. */
export function isBandLine(line: string): boolean;
export function stripChords(text: string): string;
export function hasChords(text: string): boolean;
/** False for an instrumental slide (nothing but chords and band cues) and for a blank one. */
export function hasSungWords(text: string | null | undefined): boolean;
/** An instrumental slide: something is written on it, and all of it is for the band. */
export function isBandOnly(text: string | null | undefined): boolean;
/** The words the congregation will see, or "♪ G  C" for an instrumental slide. For the operator's cards. */
export function operatorText(text: string | null | undefined): string;
/** `change` made to the words only; chords and band cues stay as written. */
export function mapSungWords(text: string, change: (words: string) => string): string;
export function stripFrameChords<F extends Frame>(frame: F): F;
export const SPLIT_MAX_LINES: number;
export function splitCutStanza(text: string): string[] | null;
