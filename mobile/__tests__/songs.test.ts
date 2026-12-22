// The Songs list's rules: titles (shared/song-title.js), sorting, the songbook-number search and the chips.
import { sortSongs } from '@apccmma/web/song-list.js';
import type { WireSong } from '@/lib/api/types';
import {
  categoryChipOf,
  categoryChips,
  codeBadge,
  compareSongs,
  needsTitle,
  shownTitle,
  songAccessibilityLabel,
  sortSongsByTitle,
  usageCounts,
  visibleSongs,
} from '@/lib/songs';

const song = (id: string, title: string, extra: Partial<WireSong> = {}): WireSong => ({ id, title, category: 'Communion', language: 'English', ...extra });

const LIBRARY: WireSong[] = [
  song('1', 'Praise to the Lord', { category: 'Entrance Procession', code: '195', key: 'D' }),
  song('2', '106'),
  song('3', '106 Ways to Praise'),
  song('4', '33 Days'),
  song('5', 'G D Em C'),
  song('6', '“Amazing Grace”', { code: '1195' }),
  song('7', 'Ang Dios Mao Ang Atong Kusog', { language: 'Cebuano', category: 'Recessional' }),
  song('8', 'Panginoon', { language: 'Tagalog', code: null }),
  song('9', 'Old server song'), // no `code` field at all
];

describe('titles', () => {
  test('a number-only, chord-only or empty title needs a title and shows as Untitled song', () => {
    for (const title of ['106', ' 106 ', 'G D Em C', 'Am', '', '   ']) {
      expect(needsTitle(title)).toBe(true);
      expect(shownTitle(title)).toBe('Untitled song');
    }
  });

  test('a real title is shown as it is, trimmed', () => {
    expect(needsTitle('106 Ways to Praise')).toBe(false);
    expect(shownTitle('  Panginoon ')).toBe('Panginoon');
  });
});

describe('sorting', () => {
  const order = sortSongsByTitle(LIBRARY).map((s) => s.id);

  test('real titles come first, untitled songs last', () => {
    expect(order.slice(-2).sort()).toEqual(['2', '5']);
  });

  test('numbers compare as numbers and leading quotes are ignored', () => {
    expect(order.indexOf('4')).toBeLessThan(order.indexOf('3')); // 33 before 106
    expect(order.indexOf('6')).toBeLessThan(order.indexOf('7')); // “Amazing… before Ang…
  });

  test('the order is stable: equal titles fall back to the id', () => {
    expect(compareSongs(song('b', 'Same'), song('a', 'Same'))).toBeGreaterThan(0);
  });

  test('it matches the website’s title order', () => {
    expect(order).toEqual(sortSongs(LIBRARY, 'title-asc').map((s) => s.id));
  });
});

describe('songbook numbers', () => {
  test('the badge reads #195, and a missing or blank code has none', () => {
    expect(codeBadge(LIBRARY[0]!)).toBe('#195');
    expect(codeBadge(LIBRARY[7]!)).toBeNull();
    expect(codeBadge(LIBRARY[8]!)).toBeNull();
    expect(codeBadge({ code: '  ' })).toBeNull();
  });

  test('searching 195 or #195 finds that exact songbook number, not 1195', () => {
    for (const query of ['195', '#195', ' #195 ']) {
      expect(visibleSongs(LIBRARY, { query, category: 'All', language: 'ALL' }).map((s) => s.id)).toEqual(['1']);
    }
  });

  test('a title search ignores case', () => {
    expect(visibleSongs(LIBRARY, { query: 'praise', category: 'All', language: 'ALL' }).map((s) => s.id)).toEqual(['3', '1']);
  });
});

describe('chips', () => {
  test('a language chip keeps only that language', () => {
    expect(visibleSongs(LIBRARY, { query: '', category: 'All', language: 'CEB' }).map((s) => s.id)).toEqual(['7']);
    expect(visibleSongs(LIBRARY, { query: '', category: 'All', language: 'TL' }).map((s) => s.id)).toEqual(['8']);
  });

  test('categories use the picker’s short names, and a song with none is General', () => {
    expect(categoryChipOf({ category: 'Entrance Procession' })).toBe('Entrance');
    expect(categoryChipOf({ category: '' })).toBe('General');
    expect(categoryChipOf({ category: 'Our Own Category' })).toBe('Our Own Category');
  });

  test('the chip list starts with All and counts each category', () => {
    const chips = categoryChips(LIBRARY);
    expect(chips[0]).toEqual({ label: 'All', count: LIBRARY.length });
    expect(chips.find((c) => c.label === 'Entrance')?.count).toBe(1);
    expect(visibleSongs(LIBRARY, { query: '', category: 'Entrance', language: 'ALL' }).map((s) => s.id)).toEqual(['1']);
  });
});

test('usage counts only plans this phone still has', () => {
  const counts = usageCounts({ '1': ['p1', 'p2', 'gone'], '2': [] }, new Set(['p1', 'p2']));
  expect(counts.get('1')).toBe(2);
  expect(counts.get('2')).toBe(0);
});

test('screen readers hear the badge and the title problem in words', () => {
  const label = songAccessibilityLabel(LIBRARY[0]!, 1);
  expect(label).toContain('hymnal number 195');
  expect(label).toContain('used in 1 plan');
  expect(songAccessibilityLabel(LIBRARY[1]!, 0)).toMatch(/^Untitled song, needs a title/);
});
