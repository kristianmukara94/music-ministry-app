export function needsHolyMass(iso: string): boolean;
export function unplannedHolyDays(year: number, month: number, massPlans: readonly { liturgicalDate: string }[], today?: string): string[];
export function simbangGabiDay(iso: string): number | null;
export function isSimbangGabiWindow(iso: string): boolean;
export function simbangTakesNextDay(iso: string, massTime?: string): boolean;
export function simbangNovenaOf(iso: string, massTime?: string): { day: number; anticipated: boolean } | null;
export function timePresetsFor(iso: string): readonly string[];
export function timeExampleFor(iso: string): string;
export function hasPlanTag(name: string, tag: string): boolean;
export function togglePlanTag(name: string, tag: string): string;
export function findUntimedTwin<P extends { name: string; massTime?: string | null; massLanguage?: string | null }>(
  dayPlans: readonly P[] | null | undefined,
  candidate: { name: string; massTime?: string | null; massLanguage?: string | null },
): P | null;
export function reusableSlots(readingsDate: string, gloria?: boolean): string[];
export function lastSundayPlan<P extends { id: number; liturgicalDate: string; language?: string | null; massTime?: string | null; massLanguage?: string | null; filledSlots?: readonly string[] | null }>(
  plans: readonly P[] | null | undefined,
  iso: string,
  schedule?: { massTime?: string | null; massLanguage?: string | null },
  fallback?: string,
  slots?: readonly string[],
): P | null;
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
export function requiredDateOf(liturgicalDate: string, filledSlots?: readonly string[] | null, plan?: { name?: string; massTime?: string }): string;
export function massBadgeLabel(plan: PrepPlan, dayPlans: readonly PrepPlan[], holyMass: (code: string, n?: number) => string): string;
export function duplicateKey(plan: PrepPlan): string;
export function findDuplicatePlans<P extends PrepPlan & { items: readonly { block: string; slot?: string | null; module: string; sourceId: string; display?: unknown }[] }>(
  plans: readonly P[],
  protectedIds?: readonly number[],
): { plan: P; keep: P }[];
