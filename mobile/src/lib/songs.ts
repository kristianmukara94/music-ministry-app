// The Songs library's rules. Title rules come straight from shared/song-title.js (the file the laptop importer and the website use), the
// songbook badge and the search/filter rules from web/js/song-list.js, and the category names from shared lineup-templates (via the web
// copy), so a song reads, sorts and filters the same on the phone, the website and the laptop.
import { titleProblem, titleSortKey } from '@apccmma/shared/song-title.js';
import { filterSongs, hymnalBadge } from '@apccmma/web/song-list.js';
import { PICKER_CATEGORIES } from './lineup';
import type { WireSong } from './api/types';
import type { LanguageCode } from '@/theme/tokens';

export const LANGUAGE_CODES: Record<string, LanguageCode> = { English: 'EN', Tagalog: 'TL', Cebuano: 'CEB' };
const LANGUAGE_NAMES: Record<LanguageCode, string> = { EN: 'English', TL: 'Tagalog', CEB: 'Cebuano' };

export type LanguageFilter = 'ALL' | LanguageCode;
export const LANGUAGE_FILTERS: readonly LanguageFilter[] = ['ALL', 'EN', 'TL', 'CEB'];
export const ALL_CATEGORIES = 'All';

export const languageCodeOf = (language: string | undefined): LanguageCode | null => (language ? LANGUAGE_CODES[language] ?? null : null);

/** True when the title is not a real name (empty, a bare number, a chord line or a cue), so the row shows "Untitled song" + Needs title. */
export const needsTitle = (title: string): boolean => titleProblem(title) !== null;

/** What the row shows as the title. The raw imported text is kept for the detail view. */
export const shownTitle = (title: string): string => (needsTitle(title) ? 'Untitled song' : String(title).trim());

/** The badge text for a songbook number ("#195"), or null. Accepts a missing `code` from an older server. */
export const codeBadge = (song: Pick<WireSong, 'code'>): string | null => hymnalBadge(song.code ?? null);

/**
 * Title order, as the website sorts it: real titles before untitled ones, leading quotes ignored, numbers compared as numbers (33 before 106),
 * then the id so the order never changes between renders.
 */
export function compareSongs(a: WireSong, b: WireSong): number {
  return (
    Number(needsTitle(a.title)) - Number(needsTitle(b.title)) ||
    titleSortKey(a.title).localeCompare(titleSortKey(b.title), 'en', { sensitivity: 'base', numeric: true }) ||
    String(a.id).localeCompare(String(b.id))
  );
}

export const sortSongsByTitle = <T extends WireSong>(songs: readonly T[]): T[] => [...songs].sort(compareSongs);

// ---- Categories ----
// The library's categories are free text from the laptop ("Entrance Procession", "Preparation of the Gifts"). The chips use the song picker's
// short labels for the ones it knows (Entrance, Offertory …), in Holy Mass order, then the church's own categories A to Z.

const CHIP_ORDER: { label: string; names: readonly string[] }[] = [...PICKER_CATEGORIES.mass, ...PICKER_CATEGORIES.praise_worship]
  .filter((category, index, all) => all.findIndex((c) => c.label === category.label) === index)
  .map((category) => ({ label: category.label, names: category.names }));

/** The chip a song files under: the picker's short label for its category, its own category name, or General when it has none. */
export function categoryChipOf(song: Pick<WireSong, 'category'>): string {
  const name = String(song.category ?? '').trim();
  if (!name) return 'General';
  const lower = name.toLowerCase();
  return CHIP_ORDER.find((chip) => chip.names.includes(lower))?.label ?? name;
}

/** The category chips with a count each, "All" first. Only categories the library uses are offered. */
export function categoryChips(songs: readonly WireSong[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const song of songs) counts.set(categoryChipOf(song), (counts.get(categoryChipOf(song)) ?? 0) + 1);
  const known = CHIP_ORDER.map((chip) => chip.label).filter((label) => counts.has(label));
  const own = [...counts.keys()].filter((label) => !known.includes(label)).sort((a, b) => a.localeCompare(b));
  return [{ label: ALL_CATEGORIES, count: songs.length }, ...[...known, ...own].map((label) => ({ label, count: counts.get(label) ?? 0 }))];
}

export interface SongFilters {
  query: string;
  category: string;
  language: LanguageFilter;
}

/**
 * The songs that match the search (title, or the exact songbook number: "195" or "#195"), the category chip and the language, in title order.
 * The search and language rules are web/js/song-list.js filterSongs.
 */
export function visibleSongs<T extends WireSong>(songs: readonly T[], filters: SongFilters): T[] {
  const language = filters.language === 'ALL' ? 'All' : LANGUAGE_NAMES[filters.language];
  const matched = filterSongs(songs, { q: filters.query, language });
  const inCategory = filters.category === ALL_CATEGORIES ? matched : matched.filter((song) => categoryChipOf(song) === filters.category);
  return sortSongsByTitle(inCategory);
}

/** How many plans use each song, from song-usage, counting only plans this device still has. */
export function usageCounts(usage: Record<string, string[]>, knownPlanIds: ReadonlySet<string>): Map<string, number> {
  return new Map(Object.entries(usage).map(([songId, planIds]) => [songId, planIds.filter((id) => knownPlanIds.has(id)).length]));
}

/** The accessibility label for a song row, so VoiceOver/TalkBack read the badge as words. */
export function songAccessibilityLabel(song: WireSong, usedIn: number): string {
  const parts = [shownTitle(song.title)];
  if (needsTitle(song.title)) parts.push('needs a title');
  const code = codeBadge(song);
  if (code) parts.push(`hymnal number ${code.replace(/^#/, '')}`);
  parts.push(categoryChipOf(song));
  const lang = languageCodeOf(song.language);
  if (lang) parts.push(LANGUAGE_NAMES[lang]);
  if (song.key) parts.push(`key ${song.key}`);
  parts.push(`used in ${usedIn} plan${usedIn === 1 ? '' : 's'}`);
  return parts.join(', ');
}
