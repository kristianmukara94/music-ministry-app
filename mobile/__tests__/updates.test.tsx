// Over-the-air updates: when the app may restart by itself, and that a check never breaks the app.
import { AppState, type AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import * as Updates from 'expo-updates';
import { AWAY_MS, CHECK_EVERY_MS, fetchUpdate, mayRestart, restartIntoUpdate, useAutoUpdate } from '@/lib/updates';
import { clearAllDrafts, setDraft } from '@/state/drafts';

const updates = Updates as unknown as Record<'useUpdates' | 'checkForUpdateAsync' | 'fetchUpdateAsync' | 'reloadAsync', jest.Mock> & { isEnabled: boolean };
const dev = globalThis as unknown as { __DEV__: boolean };

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  clearAllDrafts();
  updates.isEnabled = true;
  dev.__DEV__ = false;
  updates.useUpdates.mockReturnValue({ isUpdatePending: false });
});
afterEach(() => {
  dev.__DEV__ = true;
  updates.isEnabled = false;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('the app restarts itself only after a while away, with nothing unsaved and no sync running', () => {
  const ok = { pending: true, awayMs: AWAY_MS, drafts: 0, syncing: false };
  expect(mayRestart(ok)).toBe(true);
  expect(mayRestart({ ...ok, pending: false })).toBe(false);
  expect(mayRestart({ ...ok, awayMs: AWAY_MS - 1 })).toBe(false);
  expect(mayRestart({ ...ok, drafts: 1 })).toBe(false);
  expect(mayRestart({ ...ok, syncing: true })).toBe(false);
});

test('an update found is downloaded; none, offline or turned off does nothing', async () => {
  updates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: true });
  await fetchUpdate();
  expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
  await fetchUpdate();
  updates.checkForUpdateAsync.mockRejectedValueOnce(new Error('offline'));
  await expect(fetchUpdate()).resolves.toBeUndefined();
  updates.isEnabled = false;
  await fetchUpdate();
  expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(3);
  expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
});

test('a restart that fails is reported, not thrown', async () => {
  updates.reloadAsync.mockRejectedValueOnce(new Error('no'));
  await expect(restartIntoUpdate()).resolves.toBe(false);
  await expect(restartIntoUpdate()).resolves.toBe(true);
});

describe('coming back to the app', () => {
  let change: (next: AppStateStatus) => void;
  const start = async (pending: boolean) => {
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      change = listener as (next: AppStateStatus) => void;
      return { remove: jest.fn() } as never;
    });
    updates.useUpdates.mockReturnValue({ isUpdatePending: pending });
    await renderHook(() => useAutoUpdate());
  };
  const away = async (ms: number) =>
    act(async () => {
      change('background');
      jest.setSystemTime(Date.now() + ms);
      change('active');
    });

  test('restarts into a waiting update after a while, not after a glance', async () => {
    await start(true);
    await away(60_000);
    expect(updates.reloadAsync).not.toHaveBeenCalled();
    await away(AWAY_MS);
    expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
  });

  test('never restarts over unsaved edits', async () => {
    setDraft('p1', [], 'v1');
    await start(true);
    await away(AWAY_MS * 2);
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  test('looks for an update on return, but not every time', async () => {
    await start(false);
    await away(60_000);
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
    await away(CHECK_EVERY_MS);
    await away(60_000);
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  });
});
