import { useEffect, useRef, useState, type RefObject } from 'react';
import { bridge } from '../../live/bridge';
import type { WebLyricsState } from './types';

const CLOSED: WebLyricsState = { open: false, url: '', title: '', site: 'page', search: false, loading: false, canGoBack: false, canGoForward: false, error: null };
/** How often the page's place is checked for something over it that no other event tells of (a panel dragged across it). */
const CHECK_MS = 250;
const GRID = [0.02, 0.26, 0.5, 0.74, 0.98];

/** Whether anything of the console lies over the box. The web page is painted above all of the console's own page, so it must step aside. */
function isCovered(box: HTMLElement, rect: DOMRect): boolean {
  for (const x of GRID) {
    for (const y of GRID) {
      const hit = document.elementFromPoint(rect.left + rect.width * x, rect.top + rect.height * y);
      if (hit && !box.contains(hit)) return true;
    }
  }
  return false;
}

/**
 * The web page of Find Lyrics (electron/web-lyrics.js), held in the place of the `box` element: it follows the box as the window or the drawer
 * changes size, and is hidden while `showing` is false or while a dialog, a menu or a panel is over it. Closed when the component goes.
 */
export function useWebPage(box: RefObject<HTMLElement | null>, showing: boolean) {
  const [state, setState] = useState<WebLyricsState>(CLOSED);
  const [covered, setCovered] = useState(false);
  const last = useRef('');

  useEffect(() => {
    let live = true;
    const stop = bridge.webLyrics.onState((next) => live && setState(next));
    bridge.webLyrics.open().then((next) => live && setState(next)).catch(() => undefined);
    return () => {
      live = false;
      stop();
      void bridge.webLyrics.close().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const el = box.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const inPlace = showing && rect.width > 1 && rect.height > 1;
      const hidden = inPlace && isCovered(el, rect);
      const next = { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      const key = JSON.stringify([next, inPlace, hidden]);
      if (key === last.current) return;
      last.current = key;
      setCovered(hidden);
      void bridge.webLyrics.place(next, inPlace && !hidden).catch(() => undefined);
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    const timer = window.setInterval(measure, CHECK_MS);
    const sizes = new ResizeObserver(soon);
    if (box.current) sizes.observe(box.current);
    // A dialog or a menu that opens is an element that was not there: the page steps aside in the same frame.
    const added = new MutationObserver(soon);
    added.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', soon);
    return () => {
      window.clearInterval(timer);
      cancelAnimationFrame(frame);
      sizes.disconnect();
      added.disconnect();
      window.removeEventListener('resize', soon);
      last.current = '';
    };
  }, [box, showing]);

  return { state, covered };
}
