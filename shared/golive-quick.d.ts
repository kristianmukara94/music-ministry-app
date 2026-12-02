import type { Frame, LiveAction, LiveState } from './live.js';
import type { PwSegment } from './pw.js';

export type ResponseLang = 'en' | 'tl' | 'ceb';
export type ResponseId = 'spirit' | 'thanks' | 'gospel' | 'amen';

export const RESPONSE_LANGS: readonly ResponseLang[];
export const RESPONSE_IDS: readonly ResponseId[];
export const QUICK_RESPONSES: Readonly<Record<ResponseLang, Readonly<Record<ResponseId, string>>>>;
export const RESPONSE_KEY_PREFIX: string;

export function responseLangOf(massLanguage: string | null | undefined, uiLang: string | null | undefined): ResponseLang;
export function quickResponses(lang: string): { id: ResponseId; text: string }[];
export function responseFrame(lang: string, id: string): Extract<Frame, { kind: 'text' }> | null;
export function responseShowAction(lang: string, id: string): LiveAction | null;
export function responseOnAir(frame: Frame | null | undefined): { lang: ResponseLang; id: ResponseId } | null;

export function noSongAssignment(segment: PwSegment | null | undefined, hymnId: number): Pick<PwSegment, 'type' | 'content' | 'arrangement'> | null;

export type AutoAdvanceSeconds = 0 | 8 | 12 | 15;
export const AUTO_ADVANCE_INTERVALS: readonly AutoAdvanceSeconds[];
export interface AutoAdvanceState {
  seconds: AutoAdvanceSeconds;
  running: boolean;
  scope: string | null;
  dueAt: number | null;
}
export const AUTO_ADVANCE_OFF: AutoAdvanceState;
export type AutoAdvanceAction =
  | { type: 'set'; seconds: number; scope: string | null }
  | { type: 'advanced' }
  | { type: 'manual' }
  | { type: 'pause' }
  | { type: 'scope'; scope: string | null }
  | { type: 'resume'; scope?: string | null }
  | { type: 'off' };
export function autoAdvanceReducer(state: AutoAdvanceState | null | undefined, action: AutoAdvanceAction, now: number): AutoAdvanceState;
export function autoAdvanceDue(state: AutoAdvanceState | null | undefined, now: number): boolean;
export function autoAdvanceRemaining(state: AutoAdvanceState | null | undefined, now: number): number | null;
export function autoAdvanceNext(index: number, count: number): number | null;

export const TIMER_WARN_SHARE: number;
export const TIMER_WARN_MIN_MS: number;
export type TimerTone = 'normal' | 'warn' | 'over';
export function timerTone(elapsedMs: number, plannedMs: number | null | undefined): TimerTone;

export function leaveGuardNeeded(input: { view: string; next: string; state: LiveState | null | undefined }): boolean;
