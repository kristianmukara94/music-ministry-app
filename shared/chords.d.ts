import type { Frame } from './live.js';

export const CHORD: RegExp;
export function isChordLine(line: string): boolean;
export function stripChords(text: string): string;
export function hasChords(text: string): boolean;
export function stripFrameChords<F extends Frame>(frame: F): F;
export const SPLIT_MAX_LINES: number;
export function splitCutStanza(text: string): string[] | null;
