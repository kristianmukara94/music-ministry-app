import { useSyncExternalStore } from 'react';
import { normalizeRefrainMode, type RefrainMode } from '../../shared/psalm-slides.js';

// How the psalm's refrain is presented: one choice for this laptop, used by every place that builds psalm slides.
const KEY = 'apccmma.psalmRefrainMode';
const listeners = new Set<() => void>();

export function refrainMode(): RefrainMode {
  try {
    return normalizeRefrainMode(localStorage.getItem(KEY));
  } catch {
    return 'header';
  }
}

export function setRefrainMode(mode: RefrainMode) {
  localStorage.setItem(KEY, mode);
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useRefrainMode = () => useSyncExternalStore(subscribe, refrainMode);
