// App updates over the air (expo-updates with EAS Update). A push to main publishes the app's JavaScript (.github/workflows/mobile-update.yml);
// an installed app looks for it at start-up and on return, downloads it in the background, and opens it at the next start. When someone comes
// back after a while and has nothing unsaved, the app restarts into it by itself. A change to native code or packages needs a new build:
// the runtime version is a fingerprint of the native side, so such an update is never offered to an app that could not run it.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';
import { useApp } from '@/state/app';
import { useDrafts } from '@/state/drafts';

/** Away this long, the app may restart itself: nobody is in the middle of something. */
export const AWAY_MS = 10 * 60 * 1000;
/** Looks for an update on return at most this often. */
export const CHECK_EVERY_MS = 15 * 60 * 1000;

export interface RestartState {
  pending: boolean;
  awayMs: number;
  drafts: number;
  syncing: boolean;
}

/** Whether the app may restart into a downloaded update without asking. Never over unsaved edits or a running sync. */
export const mayRestart = ({ pending, awayMs, drafts, syncing }: RestartState): boolean => pending && awayMs >= AWAY_MS && drafts === 0 && !syncing;

/** Looks for an update and downloads it. Off (a development build, or no Expo project set) and offline both mean nothing happens. */
export async function fetchUpdate(): Promise<void> {
  if (!Updates.isEnabled || __DEV__) return;
  try {
    const found = await Updates.checkForUpdateAsync();
    if (found.isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // Offline or the update service is down: the app keeps the version it has and looks again later.
  }
}

/** Opens the downloaded update. False when it could not; the update then opens at the next start. */
export async function restartIntoUpdate(): Promise<boolean> {
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    return false;
  }
}

/** Keeps the app up to date while it runs. Mounted once, at the root. The start-up check is expo-updates' own. */
export function useAutoUpdate(): void {
  const { isUpdatePending } = Updates.useUpdates();
  const pending = useRef(isUpdatePending);
  useEffect(() => {
    pending.current = isUpdatePending;
  }, [isUpdatePending]);

  useEffect(() => {
    let leftAt: number | null = null;
    let checkedAt = Date.now();
    const sub = AppState.addEventListener('change', (next) => {
      const now = Date.now();
      // iOS reports 'inactive' for a glance at notifications; only the background counts as leaving.
      if (next === 'background') leftAt = now;
      if (next !== 'active') return;
      const awayMs = leftAt === null ? 0 : now - leftAt;
      leftAt = null;
      const drafts = Object.keys(useDrafts.getState().drafts).length;
      if (mayRestart({ pending: pending.current, awayMs, drafts, syncing: useApp.getState().syncing !== null })) {
        void restartIntoUpdate();
        return;
      }
      if (now - checkedAt < CHECK_EVERY_MS) return;
      checkedAt = now;
      void fetchUpdate();
    });
    return () => sub.remove();
  }, []);
}
