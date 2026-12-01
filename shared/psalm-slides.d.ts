import type { Frame } from './live';
import type { TextStyle } from './text-style';
import type { ResolvedCardBackdrop } from './card-background';

export type RefrainMode = 'header' | 'separate';

export const REFRAIN_MODES: readonly RefrainMode[];
export function normalizeRefrainMode(mode: unknown): RefrainMode;
export function refrainLine(response: string | null | undefined): string;
export function psalmSlides(pages: string[], response: string, mode: RefrainMode): { refrain: boolean; page: number; text: string }[];
export function psalmSlideTexts(pages: string[], response: string, mode: RefrainMode): string[];
export function responseFrame(input: {
  key?: string;
  title: string;
  response: string;
  pages: string[];
  index?: number;
  style?: TextStyle | null;
  cardBackdrops?: (ResolvedCardBackdrop | null)[];
  mode?: RefrainMode;
}): Extract<Frame, { kind: 'psalm' } | { kind: 'deck' }>;
