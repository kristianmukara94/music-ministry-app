// Click-and-drag scrolling on empty space for booth laptops worked from a trackpad (rules in shared/drag-scroll.js). Mounted once at the root
// of the windows the operator works in (the console and the slide editor), never in an output window.
import { useEffect } from 'react';
import { createDragScroll } from '../../shared/drag-scroll.js';

/** The class on <html> while a drag scrolls: a grabbing cursor everywhere and no text selection (src/styles.css). */
export const DRAG_SCROLLING_CLASS = 'apcc-drag-scrolling';

/** Installs the window's drag scroll for as long as the calling component is mounted. */
export function useDragScroll(enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const root = document.documentElement;
    const drag = createDragScroll({
      styleOf: (el) => window.getComputedStyle(el),
      scrollingElement: () => document.scrollingElement,
      onEngage: () => {
        root.classList.add(DRAG_SCROLLING_CLASS);
        window.getSelection()?.removeAllRanges();
      },
      onRelease: () => root.classList.remove(DRAG_SCROLLING_CLASS),
    });

    // The click that follows a drag is swallowed once, in the capture phase, so letting go over a card or a cue does not press it.
    let swallowTimer = 0;
    const swallowClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      stopSwallowing();
    };
    const stopSwallowing = () => {
      window.clearTimeout(swallowTimer);
      window.removeEventListener('click', swallowClick, true);
    };

    // Bubble phase on the window: React's own handlers have run by now, so a control that stopped the press or prevented it is left alone.
    const onDown = (e: MouseEvent) => {
      drag.down(e);
    };
    const onMove = (e: MouseEvent) => {
      if (drag.move(e)) e.preventDefault();
    };
    const end = () => {
      if (!drag.up()) return;
      stopSwallowing();
      window.addEventListener('click', swallowClick, true);
      // A release with no click after it (it ended outside the element it started on) must not eat the next real click.
      swallowTimer = window.setTimeout(stopSwallowing, 0);
    };

    window.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', end, true);
    // The pointer left the window: the release may never reach the page.
    root.addEventListener('mouseleave', end);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', end, true);
      root.removeEventListener('mouseleave', end);
      window.removeEventListener('blur', end);
      stopSwallowing();
      drag.up();
      root.classList.remove(DRAG_SCROLLING_CLASS);
    };
  }, [enabled]);
}

/** Mounts the drag scroll at the root of a window: render it once beside the app. */
export function DragScrollRoot(): null {
  useDragScroll();
  return null;
}
