// Gives every control on the page the keyboard focus in turn, and lists the ones whose focus ring cannot be seen and the ones too small to hit.
// Read as text by hook.cjs and run in the operator window, so it must stay one self-contained function.
// Returns { controls, problems: [{ kind, what, detail }], small: [{ what, detail }] }.
//
//   no-focus-ring     nothing, or only a border's colour, changes when the control has the focus
//   hidden-when-focused  a button that shows only under the mouse stays invisible with the focus on it
//   faint-focus-ring  the ring is under 3:1 against what is around it (WCAG 2.2, 1.4.11)
//   cut-focus-ring    a box that hides what overflows it cuts the ring off on two sides or more
// `small` lists the buttons whose own clickable area is under 36px high or wide.
(() => {
  const TARGET = 36;
  const problems = [];
  const small = [];
  const seen = new Set();
  const describe = (el) => {
    const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.getAttribute('placeholder') || el.getAttribute('type') || '').replace(/\s+/g, ' ').trim().slice(0, 48);
    const place = el.closest('[role="dialog"], [data-import-drawer], [data-find-lyrics], header, aside, nav, main, section');
    return `${el.tagName.toLowerCase()} "${name}"${place ? ` in ${(place.getAttribute('aria-label') || place.tagName.toLowerCase()).slice(0, 30)}` : ''}`;
  };
  const add = (kind, el, detail) => {
    const what = describe(el);
    // One line for a hundred alike: the same classes are the same button.
    const key = `${kind}|${el.className || what}`;
    if (seen.has(key)) return;
    seen.add(key);
    problems.push({ kind, what, detail: `${detail} · ${String(el.className).slice(0, 170)}` });
  };

  // Any CSS colour (oklab, color-mix) as [r, g, b, a].
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const colours = new Map();
  const rgba = (text) => {
    if (!colours.has(text)) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = text;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      colours.set(text, [r, g, b, a / 255]);
    }
    return colours.get(text);
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const light = (c) => {
    const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [x, y] = [light(a), light(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const behind = (el) => {
    const layers = [];
    for (let p = el; p; p = p.parentElement) {
      const c = rgba(getComputedStyle(p).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 0.999) break;
    }
    return layers.reverse().reduce((under, c) => over(c, under), [128, 128, 128, 1]);
  };

  /** The rings an element has: { colour, reach (how far outside its box), inset }. */
  const rings = (el) => {
    const s = getComputedStyle(el);
    const found = [];
    const width = parseFloat(s.outlineWidth);
    if (s.outlineStyle !== 'none' && width >= 1.5) found.push({ colour: s.outlineColor, reach: width + parseFloat(s.outlineOffset), inset: parseFloat(s.outlineOffset) < 0 });
    if (s.boxShadow !== 'none') {
      for (const layer of s.boxShadow.split(/,(?![^(]*\))/)) {
        const colour = layer.match(/(?:[a-z-]+\([^)]*\)|#\w+)/i)?.[0] ?? 'transparent';
        const [x, y, blur, spread] = (layer.replace(colour, '').match(/-?[\d.]+px/g) ?? []).map(parseFloat);
        if (x === 0 && y === 0 && blur === 0 && spread >= 1 && rgba(colour)[3] > 0.05) found.push({ colour, reach: spread, inset: /inset/.test(layer) });
      }
    }
    return found;
  };
  const same = (a, b) => a.colour === b.colour && a.reach === b.reach && a.inset === b.inset;

  const dialogs = [...document.querySelectorAll('[aria-modal="true"], [role="dialog"], [role="alertdialog"]')].filter((d) => d.checkVisibility());
  const root = dialogs.at(-1) ?? document.body;
  const CONTROL = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [tabindex="0"], [role="tab"], [role="radio"], [role="switch"], [role="menuitem"]';
  const controls = [...root.querySelectorAll(CONTROL)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && !el.disabled && !el.closest('[aria-hidden="true"], [inert], .slide-face') && el.checkVisibility({ visibilityProperty: true });
  });
  const had = document.activeElement;
  // Chromium shows the ring for a focus() made by a script only when the last focus was not a mouse press; no mouse is used here.
  for (const el of controls) {
    if (document.activeElement === el) el.blur();
    const before = rings(el);
    el.focus({ preventScroll: true });
    // A control that hands the focus on (a list to its item) is checked as that item.
    if (document.activeElement !== el) continue;
    // A button that shows itself on hover has to show itself to the keyboard too.
    let seenAt = 1;
    for (let p = el; p; p = p.parentElement) seenAt *= Number(getComputedStyle(p).opacity);
    const drawn = [el, el.parentElement, el.nextElementSibling].filter(Boolean);
    // A ring on something invisible is no ring.
    const fresh = seenAt < 0.35 ? [] : rings(el).filter((r) => !before.some((b) => same(r, b)));
    // A field inside a box that draws the ring for it (focus-within), or a hidden checkbox that has its box drawn beside it.
    const lent = fresh.length ? [] : drawn.slice(1).filter((d) => d.matches(':focus-within, :focus-visible + *')).flatMap((d) => {
      const on = rings(d);
      el.blur();
      const off = rings(d);
      el.focus({ preventScroll: true });
      return on.filter((r) => !off.some((b) => same(r, b))).map((r) => ({ ...r, by: d }));
    });
    const ring = [...fresh, ...lent];
    // An invisible date field over its label is fine: the label draws the ring.
    if (seenAt < 0.35 && !lent.length) add('hidden-when-focused', el, `opacity ${seenAt.toFixed(2)}`);
    if (!ring.length) add('no-focus-ring', el, el.matches(':focus-visible') ? 'nothing drawn' : 'not :focus-visible');
    else {
      const best = Math.max(...ring.map((r) => {
        const from = r.by ?? el;
        const around = behind(r.inset ? from : from.parentElement ?? from);
        return contrast(over(rgba(r.colour), around), around);
      }));
      if (best < 3) add('faint-focus-ring', el, `${best.toFixed(1)}:1`);
      const outer = ring.filter((r) => !r.inset);
      if (outer.length === ring.length) {
        const from = ring[0].by ?? el;
        const reach = Math.max(...outer.map((r) => r.reach));
        const b = from.getBoundingClientRect();
        const cut = new Set();
        for (let p = from.parentElement; p && p !== document.body; p = p.parentElement) {
          const s = getComputedStyle(p);
          const c = p.getBoundingClientRect();
          // Scrolled part of the way out of its own list: cut because the whole button is.
          if (s.overflowX !== 'visible' && b.left >= c.left - 0.5 && b.right <= c.right + 0.5) {
            if (b.left - reach < c.left - 0.5) cut.add('left');
            if (b.right + reach > c.right + 0.5) cut.add('right');
          }
          if (s.overflowY !== 'visible' && b.top >= c.top - 0.5 && b.bottom <= c.bottom + 0.5) {
            if (b.top - reach < c.top - 0.5) cut.add('top');
            if (b.bottom + reach > c.bottom + 0.5) cut.add('bottom');
          }
          if (s.position === 'fixed') break;
        }
        if (cut.size >= 2) add('cut-focus-ring', el, [...cut].join(' '));
      }
    }
  }
  if (had instanceof HTMLElement && had !== document.body) had.focus({ preventScroll: true });
  else document.activeElement?.blur?.();

  // How far the click still belongs to the control, so an area widened past the drawn button counts.
  for (const el of root.querySelectorAll('button, a[href], select, summary, [role="tab"], [role="radio"], [role="switch"], [role="menuitem"]')) {
    if (el.closest('[aria-hidden="true"], [inert], .slide-face') || !el.checkVisibility({ visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 3 || (r.width >= TARGET - 0.5 && r.height >= TARGET - 0.5)) continue;
    const x = (r.left + r.right) / 2;
    const y = (r.top + r.bottom) / 2;
    const owns = (px, py) => { const hit = document.elementFromPoint(px, py); return Boolean(hit) && (el.contains(hit) || hit.contains(el) && hit.matches('label')); };
    if (!owns(x, y)) continue;
    const half = TARGET / 2 - 1;
    const wide = r.width >= TARGET - 0.5 || (owns(x - half, y) && owns(x + half, y));
    const high = r.height >= TARGET - 0.5 || (owns(x, y - half) && owns(x, y + half));
    if (!wide || !high) small.push({ what: describe(el), detail: `${Math.round(r.width)}x${Math.round(r.height)} · ${String(el.className).slice(0, 170)}` });
  }
  return { controls: controls.length, problems, small };
})()
