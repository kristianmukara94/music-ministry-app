// Measures the console's page as it is drawn now, and lists what does not fit. Read as text by hook.cjs and run in the operator window, so it
// must stay one self-contained function. Returns { size, caption, problems: [{ kind, what, detail }], targets }.
//
// A box that is meant to scroll sideways (a row of chips, a wide table) says so with data-hscroll.
(() => {
  const VW = window.innerWidth;
  const VH = window.innerHeight;
  const problems = [];
  const seen = new Set();
  const add = (kind, el, detail) => {
    const what = describe(el);
    const key = `${kind}|${what}`;
    if (seen.has(key)) return;
    seen.add(key);
    problems.push({ kind, what, detail });
  };
  const describe = (el) => {
    const name = (el.getAttribute?.('aria-label') || el.getAttribute?.('title') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48);
    const place = el.closest?.('[role="dialog"], [data-import-drawer], [data-find-lyrics], header, aside, nav, main, section');
    const where = place && place !== el ? place.getAttribute('aria-label') || place.tagName.toLowerCase() : '';
    return `${el.tagName.toLowerCase()} "${name}"${where ? ` in ${where.slice(0, 40)}` : ''}`;
  };
  const box = (r) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.right - r.left)}x${Math.round(r.bottom - r.top)}`;
  const styles = new Map();
  const css = (el) => {
    if (!styles.has(el)) styles.set(el, getComputedStyle(el));
    return styles.get(el);
  };
  const clips = (value) => value !== 'visible';
  const scrolls = (value) => value === 'auto' || value === 'scroll';

  /** The part of an element that can be seen, and the first box that cuts it off on each side. */
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const out = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, cutX: null, cutY: null, full: r };
    let fixed = css(el).position === 'fixed';
    for (let p = el.parentElement; p && !fixed; p = p.parentElement) {
      const s = css(p);
      if (clips(s.overflowX) || clips(s.overflowY)) {
        const c = p.getBoundingClientRect();
        if (clips(s.overflowX)) {
          if ((r.left < c.left - 1.5 || r.right > c.right + 1.5) && !out.cutX) out.cutX = p;
          out.left = Math.max(out.left, c.left);
          out.right = Math.min(out.right, c.right);
        }
        if (clips(s.overflowY)) {
          if ((r.top < c.top - 1.5 || r.bottom > c.bottom + 1.5) && !out.cutY) out.cutY = p;
          out.top = Math.max(out.top, c.top);
          out.bottom = Math.min(out.bottom, c.bottom);
        }
      }
      fixed = s.position === 'fixed';
    }
    return out;
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return false;
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[aria-hidden="true"], [inert], .sr-only');
  };

  // What the operator can reach now: a dialog's own controls while one is open, else the whole page.
  const dialogs = [...document.querySelectorAll('[aria-modal="true"], [role="dialog"], [role="alertdialog"]')].filter(shown);
  const root = dialogs.at(-1) ?? document.body;

  // 1. Nothing is wider than its own box.
  for (const el of root.querySelectorAll('*')) {
    const wide = el.scrollWidth - el.clientWidth;
    if (wide <= 1 || el.clientWidth < 24 || el.tagName === 'INPUT' || el.closest('[data-hscroll], .slide-face, svg') || !shown(el)) continue;
    const s = css(el);
    if (scrolls(s.overflowX)) add('sideways-scroll', el, `${el.scrollWidth} in ${el.clientWidth}`);
    else if (clips(s.overflowX) && s.textOverflow !== 'ellipsis' && s.webkitLineClamp === 'none') add('cut-text', el, `${el.scrollWidth} in ${el.clientWidth}`);
  }
  for (const el of [document.documentElement, document.body]) if (el.scrollWidth > el.clientWidth + 1) add('page-overflow', el, `${el.scrollWidth} in ${el.clientWidth}`);

  // A word that had to be broken across two lines ("Leksiyonary-o"): its box is too narrow for it.
  const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = words.nextNode(); node; node = words.nextNode()) {
    const el = node.parentElement;
    if (!/\p{L}{4}/u.test(node.data) || el.closest('textarea, option, script, style, pre, .slide-face, svg, [data-song-text]') || !shown(el)) continue;
    range.selectNodeContents(node);
    if (range.getClientRects().length < 2) continue;
    for (const word of node.data.matchAll(/\p{L}{4,}/gu)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) add('broken-word', el, word[0]);
    }
  }

  // 2. Every control is whole: not cut off sideways, off the window, or below a box that cannot scroll.
  const CONTROL = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="menuitem"]';
  const controls = [...root.querySelectorAll(CONTROL)].filter(shown).map((el) => ({ el, at: visible(el) }));
  const overlay = navigator.windowControlsOverlay?.getTitlebarAreaRect?.();
  const caption = overlay && overlay.width > 0 ? { left: overlay.right, top: 0, right: VW, bottom: overlay.bottom } : null;
  const inReach = [];
  for (const { el, at } of controls) {
    if (el.closest('.slide-face')) continue;
    if (at.cutX && !at.cutX.closest('[data-hscroll]')) add('cut-control', el, `${box(at.full)} cut by ${describe(at.cutX).slice(0, 60)}`);
    const sidewaysOut = at.full.left < -1.5 || at.full.right > VW + 1.5;
    if (sidewaysOut && !at.cutX) add('off-window', el, box(at.full));
    if (!at.cutX && !at.cutY && (at.full.top < -1.5 || at.full.bottom > VH + 1.5)) add('off-window', el, box(at.full));
    if (at.cutY && !scrolls(css(at.cutY).overflowY) && !at.cutX) {
      // Cut by a box that cannot scroll: out of reach, unless a scrolling box inside it holds the control.
      add('cut-control', el, `${box(at.full)} below ${describe(at.cutY).slice(0, 60)}`);
    }
    if (at.right - at.left < 3 || at.bottom - at.top < 3) continue;
    // 3. Never under the window's own minimise, maximise and close buttons.
    if (caption && at.right > caption.left + 0.5 && at.top < caption.bottom - 0.5) add('under-window-buttons', el, box(at));
    inReach.push({ el, at });
  }

  const stuck = (el) => {
    for (let p = el; p && p !== root; p = p.parentElement) if (css(p).position === 'sticky') return p;
    return null;
  };

  // 4. No control lies over another, and nothing else lies over a control.
  for (const { el, at } of inReach) {
    const x = (at.left + at.right) / 2;
    const y = (at.top + at.bottom) / 2;
    if (x < 0 || y < 0 || x >= VW || y >= VH) continue;
    const hit = document.elementFromPoint(x, y);
    if (!hit || el.contains(hit) || hit.contains(el) || hit.closest('label')?.contains(el)) continue;
    // A card's own action drawn on the card, or a control scrolled under a bar that stays in view.
    const own = hit.closest(CONTROL)?.getBoundingClientRect();
    if (own && own.left >= at.full.left - 1 && own.right <= at.full.right + 1 && own.top >= at.full.top - 1 && own.bottom <= at.full.bottom + 1) continue;
    if (!stuck(hit)) add('covered', el, `${box(at)} by ${describe(hit).slice(0, 70)}`);
  }
  for (let i = 0; i < inReach.length; i += 1) {
    for (let j = i + 1; j < inReach.length; j += 1) {
      const a = inReach[i];
      const b = inReach[j];
      const w = Math.min(a.at.right, b.at.right) - Math.max(a.at.left, b.at.left);
      const h = Math.min(a.at.bottom, b.at.bottom) - Math.max(a.at.top, b.at.top);
      if (w <= 3 || h <= 3 || stuck(a.el) !== stuck(b.el) || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // A small button placed on purpose inside a larger one's box (a card with its own action).
      const area = (r) => (r.right - r.left) * (r.bottom - r.top);
      if (w * h > 0.95 * Math.min(area(a.at), area(b.at))) continue;
      add('overlap', a.el, `${box(a.at)} over ${describe(b.el)} ${box(b.at)}`);
    }
  }

  // 5. The window itself: an open dialog is wholly inside it and below the window buttons' row when it reaches their corner.
  for (const d of dialogs) {
    const panel = d.getBoundingClientRect();
    if (panel.width >= VW - 1 && panel.height >= VH - 1) continue;
    if (panel.left < -1 || panel.top < -1 || panel.right > VW + 1 || panel.bottom > VH + 1) add('dialog-off-window', d, box(panel));
    if (caption && panel.right > caption.left + 0.5 && panel.top < caption.bottom - 0.5) add('dialog-under-window-buttons', d, box(panel));
  }
  const web = document.querySelector('[data-web-page]')?.getBoundingClientRect();
  return {
    size: [VW, VH],
    caption: caption && [Math.round(VW - caption.left), Math.round(caption.bottom)],
    web: web ? { x: web.x, y: web.y, width: web.width, height: web.height } : null,
    problems,
  };
})()
