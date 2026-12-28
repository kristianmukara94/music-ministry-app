export interface LyricSource {
  id: 'google' | 'genius' | 'ultimate-guitar';
  label: string;
  home: string;
  search: string;
  extra: string;
}
export type LyricSourceId = LyricSource['id'];
export const LYRIC_SOURCES: readonly LyricSource[];
export const DEFAULT_SOURCE: LyricSourceId;
export const MAX_ADDRESS: number;
export function searchUrl(query: string, sourceId?: string): string;
export function isLocalHost(hostname: string): boolean;
export function isWebUrl(value: unknown): boolean;
export function addressToUrl(input: string, sourceId?: string): { url: string; error?: undefined } | { url?: undefined; error: 'blocked' | 'empty' };
export function siteOf(value: string): 'genius' | 'ultimate-guitar' | 'page';
export function isSearchPage(value: string): boolean;
