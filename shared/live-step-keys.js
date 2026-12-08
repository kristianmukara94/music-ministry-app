// The keys that step the slides, for laptops with no numpad or clicker. Plain checks with no browser globals, so node:test can run them.
import { isTypingTarget } from './typing-target.js';

/**
 * How far a key steps the projector: +1, -1, or 0 for a key that is not a step.
 * - PageDown / PageUp (presentation clickers) and ArrowRight / ArrowLeft step anywhere in the console.
 * - On a live console (`consoleKeys`: Go Live or Praise & Worship with a lineup on air) ArrowDown and Space step forward and ArrowUp back,
 *   the standard laptop keys. Space on a focused button stays the button's.
 * - Never while typing: a key in an input, a textarea, a select or an editable element (the Quick Slide Edits box, the song search) is the
 *   field's, so the caller must neither step nor call preventDefault.
 * - Never with Ctrl, Alt or Cmd held: those combinations belong to other shortcuts (Ctrl+Up/Down moves through the order of service).
 */
export function liveStepDelta(e, { consoleKeys = false } = {}) {
  if (!e || isTypingTarget(e.target)) return 0;
  if (e.ctrlKey || e.altKey || e.metaKey) return 0;
  const key = e.key;
  if (key === 'PageDown' || key === 'ArrowRight') return 1;
  if (key === 'PageUp' || key === 'ArrowLeft') return -1;
  if (!consoleKeys) return 0;
  if (key === 'ArrowDown') return 1;
  if (key === 'ArrowUp') return -1;
  if (key === ' ') {
    const onButton = typeof e.target?.closest === 'function' && Boolean(e.target.closest('button'));
    return onButton ? 0 : 1;
  }
  return 0;
}
