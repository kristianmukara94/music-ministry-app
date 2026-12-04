export type CountdownFrame = Extract<import('./live.js').Frame, { kind: 'countdown' }>;

export const COUNTDOWN_PRESET_MINUTES: readonly number[];
export const COUNTDOWN_DEFAULT_MINUTES: number;
export const COUNTDOWN_DEFAULT_TITLE: string;
export const COUNTDOWN_TITLE_MAX: number;
export function countdownTitle(title: string | null | undefined): string;
export function countdownFrame(options: { title?: string; minutes: number; now?: number }): CountdownFrame;
export function countdownLeftMs(frame: CountdownFrame, now: number): number;
export function countdownClock(frame: CountdownFrame, now: number): string;
export function countdownEndLabel(frame: CountdownFrame): string;
