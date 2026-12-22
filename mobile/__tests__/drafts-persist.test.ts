// Unsaved Plan Builder edits are kept in the offline copy, so the system closing the app in the background does not lose them.
const mockStore = new Map<string, string>();
jest.mock('@/db/database', () => ({
  getSetting: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setSetting: jest.fn(async (key: string, value: string | null) => {
    if (value === null) mockStore.delete(key);
    else mockStore.set(key, value);
  }),
}));

import { clearAllDrafts, clearDraft, loadDrafts, setDraft, useDrafts } from '@/state/drafts';

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('drafts are written to the offline copy and read back at start-up', async () => {
  mockStore.set('builder_drafts', JSON.stringify({ old: { items: [{ slot: 1, songId: 'a' }], base: '2026-12-18T10:00:00.000Z' }, junk: { items: 'no' } }));
  await loadDrafts();
  expect(Object.keys(useDrafts.getState().drafts)).toEqual(['old']);

  setDraft('p1', [{ slot: 2, songId: 'b' }] as never, '2026-12-19T08:00:00.000Z');
  await flush();
  expect(Object.keys(JSON.parse(mockStore.get('builder_drafts') ?? '{}')).sort()).toEqual(['old', 'p1']);

  clearDraft('old');
  await flush();
  expect(Object.keys(JSON.parse(mockStore.get('builder_drafts') ?? '{}'))).toEqual(['p1']);

  // Sign-out clears every draft, and the stored copy with them.
  clearAllDrafts();
  await flush();
  expect(mockStore.has('builder_drafts')).toBe(false);
});
