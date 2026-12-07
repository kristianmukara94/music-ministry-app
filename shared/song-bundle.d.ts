export const SONG_BUNDLE_FORMAT: 'apccmma-songs';
export const SONG_BUNDLE_VERSION: 1;
export const IMPORT_MODES: readonly ['upsert', 'addOnly'];

/** 'upsert': add new songs and update existing ones. 'addOnly': add new songs and leave existing ones as they are. */
export type SongImportMode = 'upsert' | 'addOnly';

export function normalizeTitle(title: unknown): string;
export function songBundleName(now?: Date): string;
