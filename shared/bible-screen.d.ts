import type { ScheduleLike } from './mass-schedule.js';

export interface BiblePlace {
  bookNumber: number;
  chapter: number;
}

export const FIRST_PLACE: Readonly<BiblePlace>;
export const QUICK_PASSAGES: readonly { label: string; book: string; chapter: number }[];
export function parsePlace(saved: string | null | undefined): BiblePlace;
export function filterBooks<B extends { code: string; name: string }>(books: readonly B[], query: string): readonly B[];
export function listedBooks<B extends { code: string; name: string; testament: string }>(books: readonly B[], query: string, testament: string): readonly B[];
export function plansByDate<P extends ScheduleLike & { liturgicalDate: string }>(plans: readonly P[]): P[];
export function defaultPlanId<P extends { id: number; liturgicalDate: string }>(sorted: readonly P[], today: string, activeId?: number | null): number | null;
