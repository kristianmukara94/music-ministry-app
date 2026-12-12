export const VERSES_REASONS: Readonly<{ notInTranslation: 'NOT_IN_TRANSLATION'; notCached: 'NOT_CACHED'; failed: 'FAILED' }>;
export type VersesFailure = { ok: false; reason: 'NOT_IN_TRANSLATION' | 'NOT_CACHED' | 'FAILED'; message: string };
export type VersesSuccess<V> = { ok: true; verses: V[] };
export function cleanIpcMessage(err: unknown): string;
export function versesFailure(err: unknown): VersesFailure;
export function versesSuccess<V>(verses: V[]): VersesSuccess<V>;
