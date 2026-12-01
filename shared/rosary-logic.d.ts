export const MYSTERY_BY_WEEKDAY: readonly string[];
export const STEPS_PER_DECADE: number;
export const DECADES: number;
export const INTRO_BEADS: number;
export const DECADE_BEADS: number;
export const TOTAL_POSITIONS: number;

export type StepKind = 'announce' | 'creed' | 'our_father' | 'hail_mary' | 'glory_be' | 'fatima' | 'hail_holy_queen' | 'concluding' | 'litany_loreto' | 'st_michael';

export interface RosaryStep {
  section: 'intro' | 'decade' | 'closing';
  decade: number | null;
  kind: StepKind;
  bead: number | null;
}

/** The optional prayers in the deck. Any left out take their default. */
export interface SequenceOptions {
  fatima: boolean;
  litany: boolean;
  stMichael: boolean;
}

export const SEQUENCE_DEFAULTS: Readonly<SequenceOptions>;

export function mysteryTypeFor(date: Date): string;
export function playableOptions<T extends Partial<SequenceOptions>>(
  options: T,
  prayers: readonly { key: string; textEn: string; textTl: string; textCeb: string }[],
  lang: string,
): T & SequenceOptions;
export function stepsPerDecade(options?: Partial<SequenceOptions>): number;
export function closingPrayers(options?: Partial<SequenceOptions>): ('hail_holy_queen' | 'concluding' | 'litany_loreto' | 'st_michael')[];
export function totalPositions(options?: Partial<SequenceOptions>): number;
export function stepAt(position: number, options?: Partial<SequenceOptions>): RosaryStep;
export function rosarySequence(options?: Partial<SequenceOptions>): RosaryStep[];
export function positionOfIntro(): number;
export function positionOfDecade(decade: number, options?: Partial<SequenceOptions>): number;
export function positionOfClosing(kind: 'hail_holy_queen' | 'concluding' | 'litany_loreto' | 'st_michael', options?: Partial<SequenceOptions>): number;
export interface RosaryPlace {
  position: number;
  chunk: number;
}
export function advance(place: RosaryPlace, delta: 1 | -1, total: number, partsAt: (position: number) => number): RosaryPlace | null;
export function remapPosition(position: number, from?: Partial<SequenceOptions>, to?: Partial<SequenceOptions>): number;
export function decadeTracker(decade: number, options?: Partial<SequenceOptions>): { position: number; kind: StepKind; label: string }[];
export function beadPosition(step: RosaryStep, n: number, options?: Partial<SequenceOptions>): number;
