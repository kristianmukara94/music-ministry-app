// Click-and-drag scrolling on empty space, for booth laptops worked from a trackpad.
//
// Pressing the left button on an empty part of a list or panel and dragging moves it, like a hand tool. Anything that has its own use for
// a press is left alone: fields, buttons, links, sliders, cards that drag to reorder, text the operator may want to select, canvases, and any
// surface whose cursor says it does something (pointer, move, resize, text). Plain DOM checks with no browser globals, so node:test can run
// them on stand-in objects; src/system/dragScroll.ts wires them to the window.

/** How far the pointer must move, in CSS pixels, before a press becomes a scroll. A shorter move stays a click. */
export const DRAG_SCROLL_THRESHOLD = 4;

/** Elements a press must never scroll from: they take the press themselves. */
export const DRAG_SCROLL_EXEMPT_SELECTOR = [
  'input',
  'textarea',
  'select',
  'button',
  'a',
  'label',
  'option',
  'summary',
  'canvas',
  'video',
  'audio',
  'iframe',
  '[role="button"]',
  '[role="slider"]',
  '[role="scrollbar"]',
  '[role="separator"]',
  '[role="tab"]',
  '[role="option"]',
  '[role="menuitem"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="link"]',
  '[role="textbox"]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[draggable="true"]',
  '[data-no-drag-scroll]',
  '[data-slide-words]',
].join(', ');

/** Cursors that mean "nothing to do here". Any other cursor (pointer, move, grab, resize, text) belongs to a control. */
const VACANT_CURSORS = new Set(['', 'auto', 'default']);

const isElement = (node) => Boolean(node) && typeof node === 'object' && node.nodeType === 1;

/** True when the element holds words of its own (not only inside its children): a press there may be the start of a text selection. */
export function hasOwnText(el) {
  const nodes = el?.childNodes;
  if (!nodes) return false;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node && node.nodeType === 3 && String(node.textContent ?? '').trim() !== '') return true;
  }
  return false;
}

/**
 * True when a press on `target` must not start a drag scroll. `styleOf(el)` gives the computed style (getComputedStyle in the page).
 * - the target is, or is inside, a control or a marked element (DRAG_SCROLL_EXEMPT_SELECTOR);
 * - it or an ancestor is draggable or editable (read from the properties, so an image or a link, draggable by default, counts);
 * - its cursor is not the plain arrow, its text can be selected on purpose (user-select: text/all), or it handles the pointer itself
 *   (touch-action: none);
 * - it holds words of its own.
 */
export function isDragScrollExempt(target, styleOf) {
  if (!isElement(target)) return true;
  if (typeof target.closest === 'function' && target.closest(DRAG_SCROLL_EXEMPT_SELECTOR)) return true;
  for (let el = target; isElement(el); el = el.parentElement) {
    if (el.draggable === true || el.isContentEditable === true) return true;
  }
  const style = typeof styleOf === 'function' ? styleOf(target) : null;
  if (style) {
    if (!VACANT_CURSORS.has(String(style.cursor ?? '').trim())) return true;
    const select = String(style.userSelect ?? style.webkitUserSelect ?? '');
    if (select === 'text' || select === 'all') return true;
    if (String(style.touchAction ?? '') === 'none') return true;
  }
  return hasOwnText(target);
}

const SCROLLING = new Set(['auto', 'scroll', 'overlay']);

/** Overflow values that take the scrollbar away from the user. On the page itself (html, body) a script could still scroll it. */
const NOT_USER_SCROLLABLE = new Set(['hidden', 'clip']);

/**
 * The nearest element, from `target` up, that can scroll: overflow auto/scroll with more content than room, on either axis. `scrollingElement`
 * (the document's) is the last resort, only when the page itself may be scrolled by the user: the app clips html and body, and a popover
 * hanging past the bottom must never push the whole console up with no scrollbar to bring it back. Null when nothing can.
 */
export function scrollContainerOf(target, styleOf, scrollingElement = null) {
  for (let el = target; isElement(el); el = el.parentElement) {
    if (el === scrollingElement) break;
    const style = typeof styleOf === 'function' ? styleOf(el) : null;
    if (!style) continue;
    const y = SCROLLING.has(String(style.overflowY ?? '')) && el.scrollHeight > el.clientHeight + 1;
    const x = SCROLLING.has(String(style.overflowX ?? '')) && el.scrollWidth > el.clientWidth + 1;
    if (x || y) return { el, x, y };
  }
  if (scrollingElement) {
    const page = [scrollingElement, scrollingElement.ownerDocument?.body].filter(isElement).map((el) => (typeof styleOf === 'function' ? styleOf(el) : null));
    const open = (axis) => page.every((style) => !style || !NOT_USER_SCROLLABLE.has(String(style[axis] ?? '')));
    const y = open('overflowY') && scrollingElement.scrollHeight > scrollingElement.clientHeight + 1;
    const x = open('overflowX') && scrollingElement.scrollWidth > scrollingElement.clientWidth + 1;
    if (x || y) return { el: scrollingElement, x, y };
  }
  return null;
}

/** True when a press at (clientX, clientY) landed on `el`'s own scrollbar, not its content. */
export function onScrollbar(el, clientX, clientY) {
  if (!isElement(el) || typeof el.getBoundingClientRect !== 'function') return false;
  const r = el.getBoundingClientRect();
  const insideRight = r.left + (el.clientLeft ?? 0) + (el.clientWidth ?? r.width);
  const insideBottom = r.top + (el.clientTop ?? 0) + (el.clientHeight ?? r.height);
  const hasVertical = (el.offsetWidth ?? 0) - (el.clientWidth ?? 0) - 2 * (el.clientLeft ?? 0) > 0;
  const hasHorizontal = (el.offsetHeight ?? 0) - (el.clientHeight ?? 0) - 2 * (el.clientTop ?? 0) > 0;
  return (hasVertical && clientX >= insideRight) || (hasHorizontal && clientY >= insideBottom);
}

/**
 * The drag scroll itself, with no DOM listeners of its own. Feed it the window's mouse events:
 * - `down(e)`: a press. Arms only for the left button on empty space inside something that scrolls. Returns whether it armed.
 * - `move(e)`: scrolls 1:1 once the pointer has moved `threshold` px. Returns true while it scrolls (the caller then stops text selection).
 * - `up()`: the release (also for mouseleave and window blur). Returns true when it had been scrolling, so the click that follows the
 *   release must be swallowed: letting go over a cue must not take it live.
 * `onEngage` / `onRelease` set and clear the grabbing cursor and the no-select state on the page.
 */
export function createDragScroll({ styleOf, scrollingElement = () => null, onEngage = () => {}, onRelease = () => {}, threshold = DRAG_SCROLL_THRESHOLD } = {}) {
  let press = null;
  let engaged = false;

  const reset = () => {
    const was = engaged;
    press = null;
    engaged = false;
    if (was) onRelease();
    return was;
  };

  return {
    down(e) {
      if (press) reset();
      if (!e || e.button !== 0 || e.defaultPrevented) return false;
      if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return false;
      const target = e.target;
      if (isDragScrollExempt(target, styleOf)) return false;
      if (onScrollbar(target, e.clientX, e.clientY)) return false;
      const box = scrollContainerOf(target, styleOf, scrollingElement());
      if (!box) return false;
      press = { box, x: e.clientX, y: e.clientY, left: box.el.scrollLeft, top: box.el.scrollTop };
      return true;
    },
    move(e) {
      if (!press) return false;
      // The button was let go where no mouseup reached the page (outside the window): end it here.
      if (typeof e.buttons === 'number' && (e.buttons & 1) === 0) {
        reset();
        return false;
      }
      const dx = e.clientX - press.x;
      const dy = e.clientY - press.y;
      if (!engaged) {
        if (Math.hypot(dx, dy) < threshold) return false;
        engaged = true;
        onEngage();
      }
      const { box } = press;
      if (box.y) box.el.scrollTop = press.top - dy;
      if (box.x) box.el.scrollLeft = press.left - dx;
      return true;
    },
    up: reset,
    /** Whether a press is armed or scrolling (for tests and the hook). */
    state: () => ({ armed: press !== null, engaged }),
  };
}
