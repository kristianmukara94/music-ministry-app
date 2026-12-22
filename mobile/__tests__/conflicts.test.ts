// The conflict card's comparison: what each side has that the other does not, by item key, in plain titles.
import type { PlanItem, ServerPlan, WireSong } from '@/lib/api/types';
import { diffPlans, diffWeights } from '@/lib/sync/conflicts';

const SONGS: WireSong[] = [
  { id: 'a', title: 'Praise to the Lord', category: 'Entrance Procession', language: 'English' },
  { id: 'b', title: 'Panginoon', category: 'Communion', language: 'Tagalog' },
  { id: 'c', title: '106', category: 'Communion', language: 'English' },
];
const song = (key: string, slot: number, songId: string, order: number): PlanItem => ({ key, order, kind: 'song', group: 'g', slot, songId });
const plan = (items: PlanItem[], name = 'Christmas', updatedAt = 'v1'): ServerPlan => ({ id: 'p', name, date: '2026-12-25', kind: 'mass', items, updatedAt });

test('identical plans have no differences', () => {
  const items = [song('s1', 1, 'a', 1)];
  expect(diffPlans(plan(items), plan(items, 'Christmas', 'v2'), SONGS)).toEqual({ onlyLocal: [], onlyServer: [], changed: [], renamed: null });
});

test('lines only one side has are listed with their step name and song title', () => {
  const local = plan([song('s1', 1, 'a', 1), song('s16', 16, 'b', 2)]);
  const server = plan([song('s1', 1, 'a', 1), song('s17', 17, 'c', 2)]);
  const diff = diffPlans(local, server, SONGS);
  expect(diff.onlyLocal).toEqual([{ key: 's16', label: 'Communion', title: 'Panginoon' }]);
  expect(diff.onlyServer).toEqual([{ key: 's17', label: 'Recessional', title: 'Untitled song' }]);
  expect(diffWeights(diff)).toEqual({ local: 1, server: 1 });
});

test('the same step holding a different song is a change, and a rename is shown', () => {
  const diff = diffPlans(plan([song('s16', 16, 'a', 1)], 'Christmas Eve'), plan([song('s16', 16, 'b', 1)]), SONGS);
  expect(diff.changed).toEqual([{ key: 's16', label: 'Communion', local: 'Praise to the Lord', server: 'Panginoon' }]);
  expect(diff.renamed).toEqual({ local: 'Christmas Eve', server: 'Christmas' });
});

test('only the order changing is not a content difference', () => {
  const diff = diffPlans(plan([song('s1', 1, 'a', 1), song('s16', 16, 'b', 2)]), plan([song('s16', 16, 'b', 1), song('s1', 1, 'a', 2)]), SONGS);
  expect(diff.changed).toEqual([]);
});

test('a song the phone no longer has is named plainly', () => {
  const diff = diffPlans(plan([song('s1', 1, 'gone', 1)]), plan([]), SONGS);
  expect(diff.onlyLocal[0]?.title).toBe('Song no longer in the list');
});
