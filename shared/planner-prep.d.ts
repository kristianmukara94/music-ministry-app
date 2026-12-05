export function needsHolyMass(iso: string): boolean;
export function unplannedHolyDays(year: number, month: number, massPlans: readonly { liturgicalDate: string }[], today?: string): string[];
export function simbangGabiDay(iso: string): number | null;
export function vigilOf(iso: string): 'christmas' | 'saturday' | null;
export interface PrepPlan {
  id: number;
  name: string;
  liturgicalDate: string;
  language?: string;
  massTime?: string | null;
  massLanguage?: string | null;
}
export function nextDayOf(iso: string): string;
export function readingsDateOf(liturgicalDate: string, items: readonly { module: string; sourceId: string }[]): string;
export function requiredDateOf(liturgicalDate: string, filledSlots?: readonly string[] | null): string;
export function massBadgeLabel(plan: PrepPlan, dayPlans: readonly PrepPlan[], holyMass: (code: string, n?: number) => string): string;
export function duplicateKey(plan: PrepPlan): string;
export function findDuplicatePlans<P extends PrepPlan & { items: readonly { block: string; slot?: string | null; module: string; sourceId: string; display?: unknown }[] }>(
  plans: readonly P[],
  protectedIds?: readonly number[],
): { plan: P; keep: P }[];
