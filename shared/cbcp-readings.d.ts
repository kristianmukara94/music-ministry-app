export function cbcpSyncDates(from: string, days?: number): string[];
export function cbcpAutoOutcome(results: { ok: boolean; saved?: string[]; fromCache?: boolean }[] | null | undefined): { changed: boolean; badge: 'live' | 'cached' | 'fallback' | null };
export function cbcpSourceBadge(outcome: { fromCache?: boolean; failed?: boolean } | null | undefined): 'live' | 'cached' | 'fallback' | null;
