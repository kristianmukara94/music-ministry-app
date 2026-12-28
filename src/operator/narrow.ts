import { useSyncExternalStore } from 'react';

/** Below this width (a window snapped to half of a Full HD screen) the page needs the room, so the sidebar starts as its icon rail. */
const NARROW = window.matchMedia('(max-width: 1023px)');

export const isNarrowWindow = () => NARROW.matches;

const watch = (changed: () => void) => {
  NARROW.addEventListener('change', changed);
  return () => NARROW.removeEventListener('change', changed);
};

export const useNarrowWindow = () => useSyncExternalStore(watch, isNarrowWindow);
