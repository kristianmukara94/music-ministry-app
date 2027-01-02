import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_SIZE, TEXT_SIZES, type SavedMoves } from '../../shared/musician-page.js';

/** What this device remembers, in its own browser storage. None of it is ever sent to the laptop. */
export interface DeviceSettings {
  size: number;
  chords: boolean;
  theme: 'dark' | 'light';
  awake: boolean;
  tipSeen: boolean;
  moves: SavedMoves;
}

const SETTINGS_KEY = 'apcc.musician.settings';
const CODE_KEY = 'apcc.musician.code';
const DEFAULTS: DeviceSettings = { size: DEFAULT_SIZE, chords: true, theme: 'dark', awake: true, tipSeen: false, moves: {} };

/** Private browsing and full storage throw. The page then works the same and forgets its settings when it closes. */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not kept */
  }
}

function savedSettings(): DeviceSettings {
  try {
    const saved = JSON.parse(read(SETTINGS_KEY) ?? '{}') as Partial<DeviceSettings>;
    return {
      size: Number.isInteger(saved.size) && TEXT_SIZES[saved.size as number] ? (saved.size as number) : DEFAULTS.size,
      chords: saved.chords !== false,
      theme: saved.theme === 'light' ? 'light' : 'dark',
      awake: saved.awake !== false,
      tipSeen: saved.tipSeen === true,
      moves: saved.moves && typeof saved.moves === 'object' ? saved.moves : {},
    };
  } catch {
    return DEFAULTS;
  }
}

export function useDevice() {
  const [device, setDevice] = useState(savedSettings);
  useEffect(() => write(SETTINGS_KEY, JSON.stringify(device)), [device]);
  const change = useCallback((patch: Partial<DeviceSettings>) => setDevice((was) => ({ ...was, ...patch })), []);
  return [device, change] as const;
}

export const savedCode = () => read(CODE_KEY);
export const saveCode = (code: string) => write(CODE_KEY, code);

interface WakeSentinel {
  release(): Promise<void>;
}
type WakeNavigator = Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeSentinel> } };

/** Browsers offer the wake lock only on https pages. This page is plain http on the church WiFi, so most phones do not have it. */
export const canStayAwake = () => 'wakeLock' in navigator && !!(navigator as WakeNavigator).wakeLock;

/** Keeps the screen on while the page is in front, where the browser can. It lets go by itself when the page is hidden, so it is asked for again. */
export function useWakeLock(wanted: boolean) {
  useEffect(() => {
    const lock = (navigator as WakeNavigator).wakeLock;
    if (!wanted || !lock) return;
    let held: WakeSentinel | null = null;
    let done = false;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      lock
        .request('screen')
        .then((sentinel) => {
          if (done) void sentinel.release().catch(() => undefined);
          else held = sentinel;
        })
        .catch(() => undefined); // Low battery, or refused: the screen follows the device's own setting.
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', ask);
      void held?.release().catch(() => undefined);
    };
  }, [wanted]);
}
