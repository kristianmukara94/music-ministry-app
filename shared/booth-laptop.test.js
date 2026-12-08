// Booth laptop ergonomics: click-and-drag scrolling on empty space (shared/drag-scroll.js) and the standard laptop keys that step the slides
// while the console's text fields keep their typing (shared/live-step-keys.js). Synthetic stand-in elements only.
// Run with: node --test shared/booth-laptop.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DRAG_SCROLL_THRESHOLD,
  createDragScroll,
  hasOwnText,
  isDragScrollExempt,
  onScrollbar,
  scrollContainerOf,
} from './drag-scroll.js';
import { liveStepDelta } from './live-step-keys.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

/** Does a stand-in element match one simple selector: a tag, [attr], or [attr="value"]? */
function matchesOne(node, selector) {
  const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(selector);
  if (attr) {
    const [, name, value] = attr;
    if (!(name in node.attrs)) return false;
    return value === undefined || node.attrs[name] === value;
  }
  return node.tagName.toLowerCase() === selector;
}

/**
 * A stand-in DOM element. `style` is its computed style; `box` its scroll sizes; `text` puts a text node of its own in it. `draggable` and
 * `isContentEditable` are the DOM properties (an IMG is draggable by default, as in the browser).
 */
function el(tagName, { parent = null, attrs = {}, style = {}, box = null, text = '', draggable, isContentEditable = false, rect = null } = {}) {
  const node = {
    nodeType: 1,
    tagName,
    attrs,
    parentElement: parent,
    style: { cursor: 'auto', userSelect: 'auto', touchAction: 'auto', overflowX: 'visible', overflowY: 'visible', ...style },
    draggable: draggable ?? (tagName === 'IMG' || (tagName === 'A' && 'href' in attrs) || attrs.draggable === 'true'),
    isContentEditable,
    childNodes: text ? [{ nodeType: 3, textContent: text }] : [{ nodeType: 3, textContent: '\n   ' }],
    scrollTop: 0,
    scrollLeft: 0,
    scrollHeight: box?.scrollHeight ?? 100,
    clientHeight: box?.clientHeight ?? 100,
    scrollWidth: box?.scrollWidth ?? 100,
    clientWidth: box?.clientWidth ?? 100,
    offsetWidth: box?.offsetWidth ?? box?.clientWidth ?? 100,
    offsetHeight: box?.offsetHeight ?? box?.clientHeight ?? 100,
    clientLeft: 0,
    clientTop: 0,
    getBoundingClientRect: () => rect ?? { left: 0, top: 0, width: 100, height: 100 },
  };
  node.closest = (selector) => {
    const parts = selector.split(',').map((s) => s.trim());
    for (let at = node; at; at = at.parentElement) if (parts.some((p) => matchesOne(at, p))) return at;
    return null;
  };
  return node;
}

const styleOf = (node) => node.style;

/** A scrolling list (400px of rows in 200px), with an empty padding div inside it. */
function scrollingList() {
  const list = el('DIV', { style: { overflowY: 'auto' }, box: { scrollHeight: 400, clientHeight: 200, clientWidth: 300 } });
  const gap = el('DIV', { parent: list });
  return { list, gap };
}

const press = (target, x = 50, y = 50, extra = {}) => ({ button: 0, buttons: 1, target, clientX: x, clientY: y, defaultPrevented: false, ...extra });
const moveTo = (x, y, buttons = 1) => ({ clientX: x, clientY: y, buttons });

// ---- What a press may scroll from ----

test('empty space scrolls; fields, buttons, links, sliders and draggable rows keep their own press', () => {
  const { list, gap } = scrollingList();
  assert.equal(isDragScrollExempt(gap, styleOf), false, 'an empty gap in a list');
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'LABEL', 'CANVAS', 'VIDEO']) {
    assert.equal(isDragScrollExempt(el(tag, { parent: list }), styleOf), true, tag);
  }
  assert.equal(isDragScrollExempt(el('A', { parent: list, attrs: { href: '#' } }), styleOf), true, 'a link');
  assert.equal(isDragScrollExempt(el('SVG', { parent: el('BUTTON', { parent: list }) }), styleOf), true, 'the icon inside a button');
  for (const role of ['button', 'slider', 'tab', 'option', 'separator']) {
    assert.equal(isDragScrollExempt(el('DIV', { parent: list, attrs: { role } }), styleOf), true, `role=${role}`);
  }
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, attrs: { contenteditable: 'true' } }), styleOf), true, 'an editor');
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, isContentEditable: true }), styleOf), true, 'inside an editor');
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, attrs: { 'data-no-drag-scroll': '' } }), styleOf), true, 'marked by hand');
});

test('a lineup row that drags to reorder, and an image (draggable by default), are never drag-scrolled', () => {
  const { list } = scrollingList();
  const row = el('LI', { parent: list, attrs: { draggable: 'true' } });
  assert.equal(isDragScrollExempt(row, styleOf), true);
  assert.equal(isDragScrollExempt(el('DIV', { parent: row }), styleOf), true, 'the padding inside a draggable row');
  assert.equal(isDragScrollExempt(el('IMG', { parent: list }), styleOf), true, 'an <img> has draggable=true without the attribute');
});

test('words the operator may select, and surfaces whose cursor or touch-action says they handle the pointer, are left alone', () => {
  const { list } = scrollingList();
  assert.equal(hasOwnText(el('P', { text: 'Lord, have mercy' })), true);
  assert.equal(hasOwnText(el('DIV')), false, 'whitespace between children is not text');
  assert.equal(isDragScrollExempt(el('P', { parent: list, text: 'Lord, have mercy' }), styleOf), true, 'lyric text');
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, style: { cursor: 'pointer' } }), styleOf), true, 'a clickable card');
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, style: { cursor: 'move' } }), styleOf), true, 'a text box that moves');
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, style: { cursor: 'ew-resize' } }), styleOf), true, 'a trim handle');
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, style: { userSelect: 'text' } }), styleOf), true, 'select-text');
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, style: { touchAction: 'none' } }), styleOf), true, 'a pointer-handled stage');
  assert.equal(isDragScrollExempt(el('DIV', { parent: list, style: { cursor: 'default' } }), styleOf), false);
  assert.equal(isDragScrollExempt(null, styleOf), true);
});

// ---- Which element scrolls ----

test('the nearest ancestor that can scroll is the one moved; one that has nothing to scroll is passed over', () => {
  const outer = el('MAIN', { style: { overflowY: 'auto' }, box: { scrollHeight: 2000, clientHeight: 700 } });
  const fits = el('DIV', { parent: outer, style: { overflowY: 'auto' }, box: { scrollHeight: 200, clientHeight: 200 } });
  const gap = el('DIV', { parent: fits });
  assert.equal(scrollContainerOf(gap, styleOf)?.el, outer, 'the inner box fits its content, so the page around it scrolls');
  const hidden = el('DIV', { parent: outer, style: { overflowY: 'hidden' }, box: { scrollHeight: 900, clientHeight: 200 } });
  assert.equal(scrollContainerOf(el('DIV', { parent: hidden }), styleOf)?.el, outer, 'overflow hidden is not a scroller');
  const sideways = el('DIV', { style: { overflowX: 'auto' }, box: { scrollWidth: 900, clientWidth: 300 } });
  assert.deepEqual(scrollContainerOf(el('DIV', { parent: sideways }), styleOf), { el: sideways, x: true, y: false });
  assert.equal(scrollContainerOf(el('DIV'), styleOf), null, 'nothing to scroll');
});

test('the page itself is never drag-scrolled while html or body clip it, as the app does', () => {
  const clipped = el('HTML', { style: { overflowY: 'clip', overflowX: 'clip' }, box: { scrollHeight: 900, clientHeight: 768 } });
  const body = el('BODY', { parent: clipped, style: { overflowY: 'clip' } });
  clipped.ownerDocument = { body };
  const gap = el('DIV', { parent: body });
  assert.equal(scrollContainerOf(gap, styleOf, clipped), null, 'a popover past the bottom must not push the console up');
  const drag = createDragScroll({ styleOf, scrollingElement: () => clipped });
  assert.equal(drag.down(press(gap)), false);
  const open = el('HTML', { style: { overflowY: 'auto' }, box: { scrollHeight: 900, clientHeight: 768 } });
  const openBody = el('BODY', { parent: open });
  open.ownerDocument = { body: openBody };
  assert.equal(scrollContainerOf(el('DIV', { parent: openBody }), styleOf, open)?.el, open, 'a page the user can scroll still drags');
});

test('a press on a scrollbar track is the scrollbar\'s, not a drag', () => {
  const list = el('DIV', {
    style: { overflowY: 'auto' },
    box: { scrollHeight: 400, clientHeight: 200, clientWidth: 285, offsetWidth: 300, offsetHeight: 200 },
    rect: { left: 0, top: 0, width: 300, height: 200 },
  });
  assert.equal(onScrollbar(list, 292, 50), true);
  assert.equal(onScrollbar(list, 120, 50), false);
  const drag = createDragScroll({ styleOf });
  assert.equal(drag.down(press(list, 292, 50)), false);
  assert.equal(drag.down(press(list, 120, 50)), true);
});

// ---- The drag ----

test('a press on empty space scrolls 1:1 only after the pointer has moved 4 px', () => {
  const { list, gap } = scrollingList();
  list.scrollTop = 100;
  const events = [];
  const drag = createDragScroll({ styleOf, onEngage: () => events.push('engage'), onRelease: () => events.push('release') });
  assert.equal(DRAG_SCROLL_THRESHOLD, 4);
  assert.equal(drag.down(press(gap, 50, 50)), true);
  assert.equal(drag.move(moveTo(50, 47)), false, '3 px is still a click');
  assert.equal(list.scrollTop, 100);
  assert.deepEqual(events, []);
  assert.equal(drag.move(moveTo(50, 46)), true, '4 px starts the scroll');
  assert.deepEqual(events, ['engage']);
  assert.equal(list.scrollTop, 104, 'dragging up by 4 px scrolls down by 4 px');
  drag.move(moveTo(50, 80));
  assert.equal(list.scrollTop, 70, 'dragging down 30 px from the press scrolls back up 30 px');
  assert.equal(drag.up(), true, 'it had been scrolling: the click after the release must be swallowed');
  assert.deepEqual(events, ['engage', 'release']);
  assert.deepEqual(drag.state(), { armed: false, engaged: false });
});

test('a plain click (no 4 px move) is never swallowed and never scrolls', () => {
  const { list, gap } = scrollingList();
  const drag = createDragScroll({ styleOf });
  drag.down(press(gap));
  drag.move(moveTo(52, 51));
  assert.equal(drag.up(), false);
  assert.equal(list.scrollTop, 0);
});

test('inputs, buttons and draggable rows never arm a drag, whatever the pointer does next', () => {
  const { list } = scrollingList();
  const drag = createDragScroll({ styleOf });
  for (const target of [
    el('INPUT', { parent: list }),
    el('TEXTAREA', { parent: list }),
    el('BUTTON', { parent: list }),
    el('LI', { parent: list, attrs: { draggable: 'true' } }),
  ]) {
    assert.equal(drag.down(press(target)), false, target.tagName);
    assert.equal(drag.move(moveTo(50, 0)), false);
    assert.equal(list.scrollTop, 0);
  }
});

test('only the plain left button arms it, and not a press a control already prevented', () => {
  const { gap } = scrollingList();
  const drag = createDragScroll({ styleOf });
  assert.equal(drag.down(press(gap, 50, 50, { button: 2 })), false, 'right button');
  assert.equal(drag.down(press(gap, 50, 50, { button: 1 })), false, 'middle button (autoscroll)');
  assert.equal(drag.down(press(gap, 50, 50, { shiftKey: true })), false, 'Shift+press extends a selection');
  assert.equal(drag.down(press(gap, 50, 50, { defaultPrevented: true })), false);
});

test('a release outside the window ends the drag at the next move, and resets the page', () => {
  const { list, gap } = scrollingList();
  const events = [];
  const drag = createDragScroll({ styleOf, onEngage: () => events.push('engage'), onRelease: () => events.push('release') });
  drag.down(press(gap));
  drag.move(moveTo(50, 30));
  const scrolled = list.scrollTop;
  assert.equal(drag.move(moveTo(50, 10, 0)), false, 'no button held any more');
  assert.equal(list.scrollTop, scrolled);
  assert.deepEqual(events, ['engage', 'release']);
  assert.equal(drag.up(), false, 'already ended');
});

test('the drag scroll is mounted at the root of the console and the slide editor only, and the page shows a grabbing hand', () => {
  const app = read('src/App.tsx');
  assert.equal((app.match(/<DragScrollRoot \/>/g) ?? []).length, 2, 'operator console and slide editor');
  for (const route of ['projector', 'preview', 'failover', 'lower-third']) {
    const branch = app.slice(app.indexOf(`case '${route}':`), app.indexOf('return', app.indexOf(`case '${route}':`)) + 60);
    assert.ok(!branch.includes('DragScrollRoot'), route);
  }
  const hook = read('src/system/useDragScroll.ts');
  for (const event of ["'mousedown'", "'mousemove'", "'mouseup'", "'mouseleave'", "'blur'", "'click', swallowClick, true"]) {
    assert.ok(hook.includes(event), event);
  }
  const css = read('src/styles.css');
  assert.match(css, /html\.apcc-drag-scrolling \*[\s\S]*?cursor: grabbing !important;[\s\S]*?user-select: none !important;/);
});

// ---- Laptop keys ----

const key = (k, target = { tagName: 'DIV', closest: () => null }, mods = {}) => ({ key: k, target, ...mods });
const field = (tagName) => ({ tagName, closest: (s) => (s.includes(tagName.toLowerCase()) ? {} : null) });

test('on a live console, Down, Space and PageDown step forward; Up and PageUp step back (no numpad or clicker needed)', () => {
  const live = { consoleKeys: true };
  for (const k of ['ArrowDown', ' ', 'PageDown', 'ArrowRight']) assert.equal(liveStepDelta(key(k), live), 1, k);
  for (const k of ['ArrowUp', 'PageUp', 'ArrowLeft']) assert.equal(liveStepDelta(key(k), live), -1, k);
  assert.equal(liveStepDelta(key('Enter'), live), 0);
  assert.equal(liveStepDelta(key('a'), live), 0);
});

test('off a live console only the clicker keys and Left/Right step; Down, Up and Space scroll the page as usual', () => {
  assert.equal(liveStepDelta(key('PageDown')), 1);
  assert.equal(liveStepDelta(key('ArrowLeft')), -1);
  for (const k of ['ArrowDown', 'ArrowUp', ' ']) assert.equal(liveStepDelta(key(k)), 0, k);
});

test('while typing in a field (Quick Slide Edits, the song search, a plan field) no key steps the slides', () => {
  const live = { consoleKeys: true };
  const quickSlideEdits = field('TEXTAREA');
  for (const k of ['ArrowDown', 'ArrowUp', ' ', 'PageDown', 'PageUp', 'ArrowLeft', 'ArrowRight']) {
    assert.equal(liveStepDelta(key(k, quickSlideEdits), live), 0, `textarea ${JSON.stringify(k)}`);
    assert.equal(liveStepDelta(key(k, field('INPUT')), live), 0, `input ${JSON.stringify(k)}`);
    assert.equal(liveStepDelta(key(k, field('SELECT')), live), 0, `select ${JSON.stringify(k)}`);
  }
  const editor = { tagName: 'DIV', isContentEditable: true, closest: () => null };
  assert.equal(liveStepDelta(key(' ', editor), live), 0, 'an editable slide');
});

test('Space on a focused button is the button\'s; Ctrl, Alt and Cmd combinations are other shortcuts', () => {
  const button = { tagName: 'BUTTON', closest: (s) => (s === 'button' ? {} : null) };
  assert.equal(liveStepDelta(key(' ', button), { consoleKeys: true }), 0);
  assert.equal(liveStepDelta(key('ArrowDown', button), { consoleKeys: true }), 1, 'arrows still step from a button');
  assert.equal(liveStepDelta(key('ArrowDown', undefined, { ctrlKey: true }), { consoleKeys: true }), 0, 'Ctrl+Down moves the order of service');
  assert.equal(liveStepDelta(key('ArrowLeft', undefined, { altKey: true }), { consoleKeys: true }), 0, 'Alt+Left reorders a slide card');
});

test('the console\'s global key handler steps through liveStepDelta, after its own text-field check', () => {
  const app = read('src/operator/OperatorApp.tsx');
  const handler = app.slice(app.indexOf('function useGlobalHotkeys'), app.indexOf("window.addEventListener('keydown', onKey);"));
  const fieldCheck = handler.indexOf("closest('input, textarea, select, [contenteditable=\"true\"]')");
  const step = handler.indexOf('liveStepDelta(e, { consoleKeys })');
  assert.ok(fieldCheck >= 0 && step > fieldCheck);
  assert.match(handler, /consoleKeys = lineup !== null && \(ui\.view === 'goLive' \|\| ui\.view === 'praiseWorship'\)/);
});
