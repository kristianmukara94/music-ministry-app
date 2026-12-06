// The phone layer of the Holy Mass editor. On a narrow screen (css/planner-mobile.css, `mp-on` on <html>) the editor becomes an app: a sticky top
// bar with the sync status, a strip of Holy Masses and days, the slots as touch cards you can drag or move from a menu, a bottom sheet to pick
// what goes in a slot, and a bottom dock with Save & Push to Booth. On a wide screen none of that is drawn and the editor is as it always was.
//
// What it adds on every screen is the safety net: each change is written to this browser at once (a draft keyed by the plan), found again when the
// page is opened, and a push asked for while offline is sent when the connection returns. Nothing reaches the booth laptop until Save & Push to
// Booth (or Save plan) is pressed, because linked laptops take what is saved.
//
// mass.js owns the plan's state and passes `host`: how to read it and how to change it. This file never changes the state any other way, and every
// value written into markup goes through esc().
import { esc } from './shell.js';
import { calendarHref, editorHrefFor, newPlanFlowHref } from './planner-header.js';
import { canCreatePlans, dateLabel, localDate, massToItems, shortDate, slotEntries, withEntry, withoutEntry } from './plan-model.js';
import { HUB_CATEGORIES, HUB_TYPES, MAX_HUB_ITEMS, MAX_HUB_TEXT, MAX_HUB_TITLE, checkHubDraft, withHubItem } from './content-hub.js';
import { PRAYER_CATALOG, filterPrayers, kindBadgeHtml, prayerEntry } from './prayer-scripture.js';
import { dayReadingsFor, withReading } from './day-readings.js';
import { MASS_TEMPLATES, itemCount, readiness, readingRangeOf } from './mass-workspace.js';
import { expandReference, normalizeReadingDisplay, rangeReference } from './reading-display.js';
import { massProgress, liturgicalDay } from './planner-calendar.js';
import {
  CUSTOM_KINDS,
  LANGUAGE_TAG,
  MOBILE_QUERY,
  ROSARY_PRAYER_IDS,
  ROSARY_SETS,
  SHEET_LANGUAGES,
  STATUS_LABEL,
  canMoveAcross,
  chipDate,
  dateStrip,
  dayBadge,
  draftFromState,
  draftIsCurrent,
  draftKey,
  draftPatch,
  monthCells,
  moveEntryAcross,
  moveEntryBy,
  parseDraft,
  planStatus,
  previousMass,
  projectorPreview,
  replaceEntry,
  rosarySetFor,
  sheetSongs,
  shiftMonth,
  syncStatus,
} from './mass-mobile-model.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const RETRY_MS = [5000, 15000, 30000, 60000];

const ICON = {
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  more: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>',
  cal: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  close: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  push: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 20h16"/></svg>',
  list: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
};

/** The titles of what a Preview Slides / Remove / Move acts on, for the toasts and the menu header. */
const clip = (text, n = 48) => (String(text).length > n ? `${String(text).slice(0, n - 1)}…` : String(text));

export function mountMobile(host) {
  const mq = window.matchMedia(MOBILE_QUERY);
  const root = document.documentElement;
  const isPhone = () => root.classList.contains('mp-on') || mq.matches;
  const ctx = () => host.get();

  let loaded = false; // the plan was read and its draft looked at: until then nothing is written or cleared
  let pendingPush = false;
  let savedThisSession = false;
  let lastWritten = '';
  let retryTimer = 0;
  let retryStep = 0;
  let leaving = false;
  let syncedAt = null;
  let sheet = null;
  let calendarMonth = null;

  // ---- The page frame: a scroller that holds the top bar, the strip and the editor, and the dock below it ----
  const scroller = document.createElement('div');
  scroller.className = 'mp-scroll';
  const shell = document.querySelector('.shell');
  shell.before(scroller);
  const top = document.createElement('header');
  top.className = 'mp-top mp-chrome';
  top.innerHTML = `
    <a class="mp-icon" data-mp="back" href="#" aria-label="Back to the calendar">${ICON.back}</a>
    <div class="mp-top-text">
      <span class="mp-eyebrow" data-mp="eyebrow">Holy Mass plan</span>
      <strong class="mp-title" data-mp="title"><span class="mp-skel mp-skel-line" aria-hidden="true"></span></strong>
    </div>
    <button type="button" class="mp-status" data-mp="status" data-key="idle" hidden><span class="mp-dot" aria-hidden="true"></span><span data-mp="status-text"></span></button>
    <button type="button" class="mp-icon" data-mp="more" aria-haspopup="dialog" aria-label="More">${ICON.more}</button>`;
  const strip = document.createElement('section');
  strip.className = 'mp-strip mp-chrome';
  strip.setAttribute('aria-label', 'Holy Masses and days');
  const accel = document.createElement('section');
  accel.className = 'mp-accel mp-chrome';
  accel.hidden = true;
  accel.setAttribute('aria-label', 'Start this Holy Mass');
  scroller.append(top, strip, accel, shell);

  const dock = document.createElement('div');
  dock.className = 'mp-dock mp-chrome';
  dock.innerHTML = `
    <button type="button" class="mp-btn" data-mp="preview-lineup">${ICON.list}<span>Preview Full Lineup</span></button>
    <button type="button" class="mp-btn is-primary" data-mp="push" disabled>${ICON.push}<span data-mp="push-text">Save &amp; Push to Booth</span></button>`;
  const sheetHost = document.createElement('div');
  sheetHost.className = 'mp-sheet-host';
  sheetHost.hidden = true;
  const toasts = document.createElement('div');
  toasts.className = 'mp-toasts';
  toasts.setAttribute('role', 'status');
  toasts.setAttribute('aria-live', 'polite');
  const live = document.createElement('div');
  live.className = 'sr-only';
  live.setAttribute('aria-live', 'assertive');
  document.body.append(dock, sheetHost, toasts, live);
  const q = (name) => document.querySelector(`[data-mp="${name}"]`);

  const announce = (text) => {
    live.textContent = '';
    setTimeout(() => (live.textContent = text), 30);
  };

  // ---- Toasts ----
  /** A short message. `action` adds a button (Undo); a toast with one stays longer. Returns a function that closes it. */
  function toast(text, { tone = 'info', action = null, ms } = {}) {
    const el = document.createElement('div');
    el.className = `mp-toast is-${tone}`;
    const span = document.createElement('span');
    span.textContent = text;
    el.append(span);
    const close = () => {
      clearTimeout(timer);
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 180);
    };
    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mp-toast-action';
      button.textContent = action.label;
      button.addEventListener('click', () => {
        action.run();
        close();
      });
      el.append(button);
    }
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'mp-toast-x';
    dismiss.setAttribute('aria-label', 'Dismiss');
    dismiss.innerHTML = ICON.close;
    dismiss.addEventListener('click', close);
    el.append(dismiss);
    while (toasts.children.length >= 3) toasts.firstElementChild.remove();
    toasts.append(el);
    let timer = setTimeout(close, ms ?? (action ? 8000 : tone === 'error' ? 7000 : 3800));
    el.addEventListener('pointerenter', () => clearTimeout(timer));
    el.addEventListener('pointerleave', () => (timer = setTimeout(close, 2500)));
    return close;
  }

  /** Offers to put back what was just taken out or replaced. `snapshot` is mass.js's snapshot(). */
  function undoable(text, snapshot) {
    toast(text, { action: { label: 'Undo', run: () => host.restore(snapshot) } });
  }

  // ---- Drafts ----
  const store = {
    read(id) {
      try {
        return localStorage.getItem(draftKey(id));
      } catch {
        return null;
      }
    },
    write(id, value) {
      try {
        localStorage.setItem(draftKey(id), value);
      } catch {
        // A full or blocked store: the changes stay on the page and the page still warns before it closes.
      }
    },
    clear(id) {
      try {
        localStorage.removeItem(draftKey(id));
      } catch {
        // Nothing kept.
      }
    },
  };

  /** Writes the draft the moment the plan changes, and removes it once everything is saved. */
  function persist() {
    const { plan, state } = ctx();
    if (!plan || !loaded) return;
    if (!state.dirty) {
      if (lastWritten !== '') store.clear(plan.id);
      lastWritten = '';
      return;
    }
    const draft = draftFromState(state, plan, { pendingPush });
    const body = JSON.stringify({ ...draft, savedAt: '' });
    if (body === lastWritten) return;
    lastWritten = body;
    store.write(plan.id, JSON.stringify(draft));
  }

  /** Called when the plan is about to be read again: nothing is written or cleared until `recover` has looked at the stored draft. */
  function beginLoad() {
    loaded = false;
    lastWritten = '';
  }

  /**
   * Looks for unsaved edits of this plan made earlier on this device and puts them back. A draft made on the plan as it still is goes back at
   * once (with Discard offered); one made on an older version asks first. `apply(patch)` puts fields on the editor's state.
   */
  function recover({ apply }) {
    const { plan, canEdit } = ctx();
    loaded = true;
    if (!plan) return;
    const draft = parseDraft(store.read(plan.id), plan.id);
    if (!draft) {
      if (store.read(plan.id)) store.clear(plan.id);
      return;
    }
    if (!canEdit) {
      store.clear(plan.id);
      return;
    }
    const when = new Date(draft.savedAt);
    const at = Number.isNaN(when.getTime()) ? '' : ` from ${when.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
    if (draftIsCurrent(draft, plan)) {
      apply(draftPatch(draft));
      pendingPush = Boolean(draft.pendingPush);
      persist();
      toast(`Recovered your unsaved changes${at}.`, { action: { label: 'Discard', run: () => discardDraft() }, ms: 9000 });
      if (pendingPush && navigator.onLine !== false) setTimeout(() => void push({ auto: true }), 600);
      return;
    }
    toast(`This plan was saved elsewhere since your unsaved edits${at}.`, {
      tone: 'warn',
      ms: 12000,
      action: {
        label: 'Restore mine',
        run: () => {
          apply(draftPatch(draft));
          persist();
        },
      },
    });
    store.clear(plan.id);
  }

  /** Throws away this plan's unsaved edits and reads the saved plan again. */
  function discardDraft() {
    const { plan } = ctx();
    if (plan) store.clear(plan.id);
    pendingPush = false;
    lastWritten = '';
    host.reload();
  }

  // ---- Pushing to the booth ----
  const offlineNow = () => navigator.onLine === false;

  function scheduleRetry() {
    clearTimeout(retryTimer);
    if (!pendingPush) return;
    retryTimer = setTimeout(() => void push({ auto: true }), RETRY_MS[Math.min(retryStep, RETRY_MS.length - 1)]);
    retryStep += 1;
  }

  /** Save & Push to Booth. Offline, it waits and tries again when the connection returns. Returns true once the server has the plan. */
  async function push({ auto = false } = {}) {
    const { plan, state, canEdit } = ctx();
    if (!plan || !canEdit || state.saving) return false;
    if (offlineNow()) {
      pendingPush = true;
      persist();
      update();
      if (!auto) toast('You are offline. Your changes are saved on this phone and will push when you are back online.', { tone: 'warn', ms: 6000 });
      return false;
    }
    if (!state.dirty && !pendingPush && !auto) {
      toast('Nothing new to push. The booth already has this version.');
      return true;
    }
    const ok = await host.save();
    const after = ctx();
    if (ok) {
      pendingPush = false;
      retryStep = 0;
      clearTimeout(retryTimer);
      savedThisSession = true;
      syncedAt = after.plan.updatedAt ?? new Date().toISOString();
      lastWritten = '';
      persist();
      update();
      toast(auto ? 'Back online: your plan was pushed to the booth.' : 'Pushed to the booth. Linked laptops get it on their next sync.', { tone: 'ok' });
      announce('Pushed to the booth');
      return true;
    }
    if (after.state.offline) {
      pendingPush = true;
      persist();
      scheduleRetry();
      if (!auto) toast('Cannot reach the planner. Your changes are saved on this phone and will push when the connection returns.', { tone: 'warn', ms: 6000 });
    } else if (after.state.error) {
      toast(after.state.error, { tone: 'error' });
    }
    update();
    return false;
  }

  window.addEventListener('online', () => {
    retryStep = 0;
    if (pendingPush) {
      toast('Back online. Pushing your plan…');
      void push({ auto: true });
    } else {
      update();
    }
  });
  window.addEventListener('offline', () => update());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && pendingPush && !offlineNow()) void push({ auto: true });
  });

  // ---- The top bar, the strip and the dock ----
  const planHref = (id) => editorHrefFor({ id, kind: 'mass' }, host.root);

  function renderTop() {
    const { plan, state, canEdit } = ctx();
    const back = q('back');
    back.href = calendarHref('mass', host.root, plan?.date?.slice(0, 7) ?? '');
    const title = q('title');
    const status = q('status');
    status.hidden = !plan;
    if (!plan) {
      q('eyebrow').textContent = 'Holy Mass plan';
      return;
    }
    q('eyebrow').textContent = [chipDate(plan.date), state.massTime].filter(Boolean).join(' · ');
    title.textContent = state.name || plan.name;
    const s = syncStatus({
      hasPlan: true,
      saving: state.saving,
      dirty: state.dirty,
      offline: offlineNow() || Boolean(state.offline),
      error: state.error,
      pendingPush,
      syncedAt: syncedAt ?? plan.updatedAt,
    });
    status.dataset.key = s.key;
    q('status-text').textContent = s.label;
    const push = q('push');
    push.disabled = !canEdit || state.saving;
    push.classList.toggle('is-busy', state.saving);
    q('push-text').textContent = state.saving ? 'Syncing…' : 'Save & Push to Booth';
    push.setAttribute('aria-disabled', String(push.disabled));
  }

  /** The chip of a Mass or an empty Sunday / Holy Day, with its season badge and status pill. */
  function chipHtml(item, { canCreate }) {
    const href = item.planId ? planHref(item.planId) : canCreate ? newPlanFlowHref({ kind: 'mass', date: item.iso }, host.root) : null;
    const badge = item.badge;
    const inner = `
      <span class="mp-chip-date">${esc(item.label)}${item.time ? `<span class="mp-chip-time">${esc(item.time)}</span>` : ''}</span>
      <span class="mp-chip-name">${esc(item.title)}</span>
      <span class="mp-chip-tags"><span class="mp-badge is-${esc(badge.tone)}">${esc(badge.label)}</span><span class="mp-pill is-${esc(item.status)}">${esc(STATUS_LABEL[item.status])}</span></span>`;
    const cls = `mp-chip${item.current ? ' is-current' : ''}`;
    if (!href) return `<span class="${cls} is-disabled" aria-disabled="true">${inner}</span>`;
    const label = `${item.label}${item.time ? ` ${item.time}` : ''}, ${item.title}, ${STATUS_LABEL[item.status]}${item.planId ? '' : '. Start a plan'}`;
    return `<a class="${cls}" href="${esc(href)}" data-chip="${esc(item.key)}" aria-label="${esc(label)}"${item.current ? ' aria-current="true"' : ''}>${inner}</a>`;
  }

  /** The current plan's status, from what is on screen: a plan edited or saved here is a draft until the laptop takes it. */
  function liveStatus(listed) {
    const { state, rows } = ctx();
    const items = itemCount(rows, state.segments);
    if (items === 0) return 'empty';
    if (state.dirty || savedThisSession) return 'draft';
    return planStatus({ ...listed, itemCount: items });
  }

  let stripKey = '';
  function renderStrip() {
    const { plan, massPlans, role } = ctx();
    if (!plan) {
      strip.innerHTML = '<div class="mp-chips" aria-hidden="true">' + '<span class="mp-chip mp-skel-chip"></span>'.repeat(3) + '</div>';
      return;
    }
    const canCreate = canCreatePlans(role);
    const listed = massPlans.find((p) => p.id === plan.id) ?? {};
    const items = dateStrip({ today: localDate(), plans: massPlans, current: plan, status: (p) => (p.id === plan.id ? liveStatus(listed) : planStatus(p)) });
    const key = JSON.stringify(items.map((i) => [i.key, i.status, i.current, i.time, i.title]));
    if (key === stripKey) return;
    stripKey = key;
    strip.innerHTML = `
      <div class="mp-chips" role="list">${items.map((item) => `<div role="listitem" class="mp-chip-wrap">${chipHtml(item, { canCreate })}</div>`).join('')}</div>
      <button type="button" class="mp-cal-btn" data-mp="calendar" aria-haspopup="dialog">${ICON.cal}<span>Calendar</span></button>`;
    const current = strip.querySelector('.is-current');
    const chips = strip.querySelector('.mp-chips');
    if (current && chips) chips.scrollLeft = Math.max(0, current.offsetLeft - 16);
  }

  /** Auto-Fill and Duplicate Previous Mass, offered while the plan is still empty. */
  function renderAccel() {
    const { plan, state, rows, canEdit, massPlans } = ctx();
    const empty = plan && canEdit && itemCount(rows, state.segments) === 0;
    accel.hidden = !empty;
    if (!empty) {
      accel.innerHTML = '';
      return;
    }
    const previous = previousMass(massPlans, { ...plan, massTime: state.massTime });
    accel.innerHTML = `
      <div class="mp-accel-text"><strong>Start this Holy Mass</strong><span>One tap fills in the day, then you choose the hymns.</span></div>
      <div class="mp-accel-row">
        <button type="button" class="mp-btn is-primary" data-mp="autofill"><span>Auto-Fill Sunday Liturgy</span></button>
        <button type="button" class="mp-btn" data-mp="duplicate"${previous ? '' : ' disabled'}><span>Duplicate Previous Holy Mass</span></button>
      </div>
      <p class="mp-accel-hint">${previous ? `Copies ${esc(clip(previous.name, 36))} (${esc(shortDate(previous.liturgicalDate))}).` : 'There is no earlier Holy Mass with songs to copy yet.'}</p>`;
  }

  let tick = 0;
  /** Everything the page chrome shows, from the editor's state. Called by mass.js after each redraw. */
  function update() {
    persist();
    renderTop();
    renderStrip();
    renderAccel();
    clearInterval(tick);
    tick = setInterval(renderTop, 30000);
  }

  // ---- Bottom sheets ----
  let opener = null;
  /** Opens the one bottom sheet. `render(panel)` draws its body; the sheet is closed by Escape, the backdrop, the close button or a swipe down. */
  function openSheet({ title, label = title, tall = false, render, onClose }) {
    closeSheet(false);
    opener = document.activeElement;
    sheetHost.hidden = false;
    sheetHost.innerHTML = `
      <div class="mp-backdrop" data-sheet-close></div>
      <div class="mp-sheet${tall ? ' is-tall' : ''}" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1">
        <div class="mp-grab" data-sheet-grab><span></span></div>
        <div class="mp-sheet-body" data-sheet-body></div>
      </div>`;
    const panel = sheetHost.querySelector('.mp-sheet');
    sheet = { panel, body: panel.querySelector('[data-sheet-body]'), onClose };
    for (const el of [scroller, dock]) el.setAttribute('inert', '');
    scroller.classList.add('is-locked');
    render(sheet.body);
    requestAnimationFrame(() => {
      sheetHost.classList.add('is-open');
      (sheet?.body.querySelector('[data-autofocus]') ?? panel).focus({ preventScroll: true });
    });
    return sheet;
  }

  function closeSheet(restore = true) {
    if (!sheet) return;
    const { onClose } = sheet;
    sheet = null;
    sheetHost.classList.remove('is-open');
    sheetHost.hidden = true;
    sheetHost.innerHTML = '';
    for (const el of [scroller, dock]) el.removeAttribute('inert');
    scroller.classList.remove('is-locked');
    if (restore && opener?.isConnected) opener.focus({ preventScroll: true });
    onClose?.();
  }

  sheetHost.addEventListener('click', (event) => {
    if (event.target.closest('[data-sheet-close]')) closeSheet();
  });
  document.addEventListener('keydown', (event) => {
    if (!sheet) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSheet();
    } else if (event.key === 'Tab') {
      // The sheet is modal: Tab stays inside it.
      const focusable = [...sheet.panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex="0"]')].filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  // Swipe the handle down to close.
  sheetHost.addEventListener('pointerdown', (event) => {
    const grab = event.target.closest('[data-sheet-grab]');
    if (!grab || !sheet) return;
    const panel = sheet.panel;
    const startY = event.clientY;
    let dy = 0;
    grab.setPointerCapture(event.pointerId);
    panel.style.transition = 'none';
    const move = (e) => {
      dy = Math.max(0, e.clientY - startY);
      panel.style.transform = `translateY(${dy}px)`;
    };
    const end = () => {
      grab.removeEventListener('pointermove', move);
      grab.removeEventListener('pointerup', end);
      grab.removeEventListener('pointercancel', end);
      panel.style.transition = '';
      panel.style.transform = '';
      if (dy > 90) closeSheet();
    };
    grab.addEventListener('pointermove', move);
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);
  });

  const sheetHead = (title, sub = '', extra = '') =>
    `<div class="mp-sheet-head"><div><h2 class="mp-sheet-title">${esc(title)}</h2>${sub ? `<p class="mp-sheet-sub">${esc(sub)}</p>` : ''}</div>${extra}<button type="button" class="mp-icon" data-sheet-close aria-label="Close">${ICON.close}</button></div>`;

  /** The projector mock-up for Preview Output / Preview Slides. */
  function projectorHtml(preview, { slide = 0, slides = 1 } = {}) {
    if (!preview) return '<div class="mp-projector is-empty"><span>Pick an item to see how it will look on the screen.</span></div>';
    return `
      <figure class="mp-projector-wrap">
        <div class="mp-projector" aria-label="Sanctuary projector preview">
          ${preview.kicker ? `<span class="mp-pj-kicker">${esc(preview.kicker)}</span>` : ''}
          <span class="mp-pj-title">${esc(preview.title)}</span>
          ${preview.body ? `<span class="mp-pj-body">${esc(preview.body)}</span>` : ''}
          ${preview.foot ? `<span class="mp-pj-foot">${esc(preview.foot)}</span>` : ''}
        </div>
        <figcaption>${preview.note ? esc(preview.note) : ''}${slides > 1 ? ` Slide ${slide + 1} of ${slides}.` : ''}</figcaption>
      </figure>`;
  }

  // ---- The picker sheet: Hymns, Lectionary, Prayers, Rosary, Custom Slide ----
  const PICKER_TABS = [
    { id: 'hymns', label: 'Hymns' },
    { id: 'lectionary', label: 'Lectionary' },
    { id: 'prayers', label: 'Prayers' },
    { id: 'rosary', label: 'Rosary' },
    { id: 'custom', label: 'Custom Slide' },
  ];

  function openPicker({ rowId, replaceIndex = -1, tab }) {
    const start = ctx();
    const row = host.stepOf(rowId);
    const view = {
      tab: tab ?? (row.kind === 'reading' ? 'lectionary' : row.kind === 'song' ? 'hymns' : 'prayers'),
      language: 'all',
      query: '',
      onlySlot: row.kind === 'song' && Boolean(row.pickerCategory),
      group: 'all',
      selected: null,
      preview: false,
      kind: CUSTOM_KINDS[0].id,
      draft: { title: '', text: '' },
      error: '',
      added: 0,
    };
    const replacing = replaceIndex >= 0;
    const entryAt = () => slotEntries(ctx().state.segments[rowId]);

    /** What a row of the list is: its text, its meta line, how it previews and how it is added. */
    function listItems() {
      const { plan, state, songs } = ctx();
      const q = view.query.trim().toLowerCase();
      const held = (match) => entryAt().some(match);
      if (view.tab === 'hymns') {
        const list = sheetSongs(songs, { language: view.language, query: view.query, category: row.pickerCategory });
        const shown = view.onlySlot ? list.filter((s) => String(s.category ?? '').toLowerCase() === String(row.pickerCategory).toLowerCase()) : list;
        return shown.map((s) => ({
          id: s.id,
          kind: 'song',
          title: s.title,
          meta: [s.category, s.key ? `Key ${s.key}` : '', Number.isFinite(s.verseCount) ? `${s.verseCount} verses` : ''].filter(Boolean).join(' · '),
          tag: LANGUAGE_TAG[s.language] ?? '',
          held: held((e) => e.songId === s.id),
          preview: { kind: 'song', title: s.title, category: s.category, language: s.language, key: s.key },
          entry: { songId: s.id, contentType: 'song' },
        }));
      }
      if (view.tab === 'lectionary') {
        const { day, readings } = dayReadingsFor(plan.date);
        return readings
          .map((r) => ({ r, title: host.readingLabel(r.type) }))
          .filter(({ r, title }) => !q || `${title} ${r.citation}`.toLowerCase().includes(q) || r.citation.toLowerCase().includes(expandReference(q).toLowerCase()))
          .map(({ r, title }) => ({
            id: r.type,
            kind: 'reading',
            title,
            meta: r.citation,
            tag: '',
            held: held((e) => e.contentType === 'scripture' && e.text === r.type),
            preview: { kind: 'reading', title, citation: r.citation, dayName: day.name },
            reading: r,
          }));
      }
      if (view.tab === 'prayers') {
        return filterPrayers(view.query, view.group).map((p) => ({
          id: p.id,
          kind: 'prayer',
          title: p.title,
          meta: p.group === 'mass' ? 'Holy Mass' : 'Devotional',
          tag: state.language,
          held: held((e) => e.contentType === 'prayer' && e.text === p.title),
          preview: { kind: 'prayer', title: p.title },
          entry: prayerEntry(p),
        }));
      }
      if (view.tab === 'rosary') {
        const today = rosarySetFor(plan.date);
        const prayers = ROSARY_PRAYER_IDS.map((id) => PRAYER_CATALOG.find((p) => p.id === id)).filter(Boolean).map((p) => ({
          id: p.id,
          kind: 'prayer',
          title: p.title,
          meta: 'Devotional',
          tag: state.language,
          held: held((e) => e.contentType === 'prayer' && e.text === p.title),
          preview: { kind: 'prayer', title: p.title },
          entry: prayerEntry(p),
        }));
        const sets = ROSARY_SETS.map((s) => ({
          id: s.id,
          kind: 'custom',
          title: s.title,
          meta: `${s.days}${today?.id === s.id ? ' · prayed on this day' : ''}`,
          tag: '',
          held: held((e) => e.text === s.title),
          preview: { kind: 'custom', title: s.title, category: 'Rosary', text: '' },
          entry: { text: s.title, title: s.title },
        }));
        return [...prayers, ...sets].filter((i) => !q || `${i.title} ${i.meta}`.toLowerCase().includes(q));
      }
      return [];
    }

    function applyEntry(item) {
      const { state } = ctx();
      if (item.kind === 'reading') {
        host.setSegments(withReading(state.segments, item.reading, ctx().plan.date, ctx().plan.date), { flash: item.reading.rowId });
        view.added += 1;
        return;
      }
      const at = entryAt().findIndex((e) => (item.entry.songId ? e.songId === item.entry.songId : e.text === item.entry.text && e.contentType === item.entry.contentType));
      if (replacing) {
        host.setSegments(replaceEntry(state.segments, rowId, replaceIndex, item.entry), { flash: rowId });
        closeSheet(false);
        toast(`Replaced with ${clip(item.title)}.`);
        return;
      }
      if (at >= 0) {
        const snapshot = host.snapshot();
        host.setSegments(withoutEntry(state.segments, rowId, at), { flash: rowId });
        undoable(`Took ${clip(item.title)} out.`, snapshot);
      } else {
        host.setSegments(withEntry(state.segments, rowId, item.entry), { flash: rowId });
        view.added += 1;
      }
    }

    function listHtml() {
      const items = listItems();
      if (!items.length) {
        const message =
          view.tab === 'hymns'
            ? start.songs.length
              ? 'No hymn matches. Try another language, or search all categories.'
              : 'No songs yet. Songs are added from the church laptop.'
            : view.tab === 'lectionary'
              ? 'The Ordo has no readings for this date.'
              : 'Nothing matches your search.';
        return `<p class="mp-empty">${esc(message)}</p>`;
      }
      return `<ul class="mp-list">${items
        .map(
          (item) => `
        <li class="mp-item${view.selected === `${item.kind}:${item.id}` ? ' is-selected' : ''}${item.held ? ' is-held' : ''}">
          <button type="button" class="mp-item-main" data-pick="${esc(`${item.kind}:${item.id}`)}" aria-pressed="${view.selected === `${item.kind}:${item.id}`}">
            <span class="mp-item-title">${esc(item.title)}</span>
            <span class="mp-item-meta">${item.tag ? `<span class="mp-tag">${esc(item.tag)}</span>` : ''}${esc(item.meta)}</span>
          </button>
          <button type="button" class="mp-item-add${item.held ? ' is-held' : ''}" data-add="${esc(`${item.kind}:${item.id}`)}" aria-label="${esc(`${item.held && !replacing ? 'Remove' : replacing ? 'Use' : 'Add'} ${item.title}`)}">${item.held && !replacing ? ICON.check : replacing ? '<span>Use</span>' : ICON.plus}</button>
        </li>`,
        )
        .join('')}</ul>`;
    }

    function previewHtml() {
      if (!view.preview) return '';
      if (view.tab === 'custom') {
        const kind = CUSTOM_KINDS.find((k) => k.id === view.kind);
        return projectorHtml(projectorPreview({ kind: 'custom', title: view.draft.title || kind.title, category: kind.label, text: view.draft.text }));
      }
      const item = listItems().find((i) => `${i.kind}:${i.id}` === view.selected);
      return projectorHtml(item ? projectorPreview(item.preview) : null);
    }

    function customHtml() {
      const kind = CUSTOM_KINDS.find((k) => k.id === view.kind);
      return `
        <form class="mp-form" data-custom-form novalidate>
          <div class="mp-chipset" role="radiogroup" aria-label="Kind of slide">${CUSTOM_KINDS.map((k) => `<button type="button" role="radio" aria-checked="${k.id === view.kind}" class="mp-fchip${k.id === view.kind ? ' is-on' : ''}" data-kind="${esc(k.id)}">${esc(k.label)}</button>`).join('')}</div>
          <label class="mp-field"><span>Title</span><input data-draft="title" type="text" maxlength="${MAX_HUB_TITLE}" autocomplete="off" enterkeyhint="next" placeholder="${esc(kind.title)}" value="${esc(view.draft.title)}"></label>
          <label class="mp-field"><span>Slide text</span><textarea data-draft="text" rows="5" maxlength="${MAX_HUB_TEXT}" placeholder="What the screen should say. Leave a blank line between slides.">${esc(view.draft.text)}</textarea></label>
          <p class="mp-hint">Do not type Holy Mass intentions with names here: text typed on the website is stored unsealed. Use the church laptop for those.</p>
          <p class="mp-error" role="alert" data-custom-error>${esc(view.error)}</p>
          <button type="submit" class="mp-btn is-primary mp-block"><span>${replacing ? 'Replace with this slide' : 'Add this slide'}</span></button>
        </form>`;
    }

    function draw(body) {
      const { plan, state } = ctx();
      const showLanguage = view.tab === 'hymns';
      const showSearch = view.tab !== 'custom';
      body.innerHTML = `
        ${sheetHead(replacing ? `Replace in ${row.name}` : `Add to ${row.name}`, `${shortDate(plan.date)}${state.massTime ? ` · ${state.massTime}` : ''}`, `<button type="button" class="mp-switch" role="switch" aria-checked="${view.preview}" data-preview-toggle><span class="mp-switch-knob" aria-hidden="true"></span><span>Preview Output</span></button>`)}
        <div class="mp-tabs" role="tablist" aria-label="What to add">${PICKER_TABS.map((t) => `<button type="button" role="tab" id="mp-tab-${t.id}" aria-selected="${t.id === view.tab}" data-tab="${t.id}" class="${t.id === view.tab ? 'is-on' : ''}">${esc(t.label)}</button>`).join('')}</div>
        <div class="mp-sheet-scroll">
          ${showSearch ? `<label class="mp-search"><span class="sr-only">Search</span><input data-search type="search" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${view.tab === 'hymns' ? 'Search hymns' : view.tab === 'lectionary' ? 'Search readings' : 'Search'}" value="${esc(view.query)}" data-autofocus></label>` : ''}
          ${showLanguage ? `<div class="mp-chipset" role="radiogroup" aria-label="Language">${SHEET_LANGUAGES.map((l) => `<button type="button" role="radio" aria-checked="${l.id === view.language}" class="mp-fchip${l.id === view.language ? ' is-on' : ''}" data-language="${esc(l.id)}">${esc(l.label)}</button>`).join('')}${row.pickerCategory ? `<button type="button" class="mp-fchip${view.onlySlot ? ' is-on' : ''}" aria-pressed="${view.onlySlot}" data-only-slot>${view.onlySlot ? `Only ${esc(clip(row.pickerCategory, 22))}` : 'All categories'}</button>` : ''}</div>` : ''}
          ${view.tab === 'prayers' ? `<div class="mp-chipset" role="radiogroup" aria-label="Prayers">${[['all', 'All'], ['mass', 'Holy Mass'], ['devotional', 'Devotional']].map(([id, label]) => `<button type="button" role="radio" aria-checked="${id === view.group}" class="mp-fchip${id === view.group ? ' is-on' : ''}" data-group="${id}">${label}</button>`).join('')}</div>` : ''}
          ${view.tab === 'prayers' || view.tab === 'lectionary' ? `<p class="mp-hint">${view.tab === 'prayers' ? `Prayers go in the plan’s language (${esc(state.language)}). The text is shown from the booth laptop.` : `The readings of ${esc(dateLabel(plan.date))}. Their words are shown from the booth laptop.`}</p>` : ''}
          <div data-preview>${previewHtml()}</div>
          <div data-list>${view.tab === 'custom' ? customHtml() : listHtml()}</div>
          <details class="mp-note"><summary>Note for this slot (musician or operator cue)</summary>
            <label class="mp-field"><span class="sr-only">Slot note</span><textarea data-slot-note rows="2" maxlength="1000" placeholder="e.g. Capo 2, choir sings the second verse">${esc(state.notes[rowId] ?? '')}</textarea></label>
          </details>
        </div>
        <div class="mp-sheet-foot"><span class="mp-foot-count" aria-live="polite">${view.added ? `${view.added} added` : ''}</span><button type="button" class="mp-btn is-primary" data-sheet-close><span>Done</span></button></div>`;
    }

    function redrawList() {
      const body = sheet?.body;
      if (!body) return;
      body.querySelector('[data-list]').innerHTML = view.tab === 'custom' ? customHtml() : listHtml();
      body.querySelector('[data-preview]').innerHTML = previewHtml();
      body.querySelector('.mp-foot-count').textContent = view.added ? `${view.added} added` : '';
    }

    openSheet({
      title: `Add to ${row.name}`,
      tall: true,
      render: (body) => {
        draw(body);
        body.addEventListener('click', (event) => {
          const t = event.target.closest('button');
          if (!t) return;
          const d = t.dataset;
          if (d.tab) {
            view.tab = d.tab;
            view.query = '';
            view.selected = null;
            draw(body);
            body.querySelector(`#mp-tab-${d.tab}`)?.focus();
          } else if (d.language) {
            view.language = d.language;
            draw(body);
            body.querySelector(`[data-language="${CSS.escape(d.language)}"]`)?.focus();
          } else if (d.group) {
            view.group = d.group;
            draw(body);
            body.querySelector(`[data-group="${CSS.escape(d.group)}"]`)?.focus();
          } else if (d.onlySlot !== undefined) {
            view.onlySlot = !view.onlySlot;
            draw(body);
            body.querySelector('[data-only-slot]')?.focus();
          } else if (d.kind) {
            view.kind = d.kind;
            draw(body);
            body.querySelector(`[data-kind="${CSS.escape(d.kind)}"]`)?.focus();
          } else if (d.previewToggle !== undefined) {
            view.preview = !view.preview;
            draw(body);
            body.querySelector('[data-preview-toggle]')?.focus();
          } else if (d.pick) {
            view.selected = d.pick;
            redrawList();
            body.querySelector(`[data-pick="${CSS.escape(d.pick)}"]`)?.focus({ preventScroll: true });
          } else if (d.add) {
            view.selected = d.add;
            const item = listItems().find((i) => `${i.kind}:${i.id}` === d.add);
            if (!item) return;
            applyEntry(item);
            if (!sheet) return;
            redrawList();
            body.querySelector(`[data-add="${CSS.escape(d.add)}"]`)?.focus({ preventScroll: true });
          }
        });
        body.addEventListener('input', (event) => {
          const el = event.target;
          if (el.matches('[data-search]')) {
            view.query = el.value;
            redrawList();
          } else if (el.dataset.draft) {
            view.draft[el.dataset.draft] = el.value;
            view.error = '';
            body.querySelector('[data-custom-error]').textContent = '';
            if (view.preview) body.querySelector('[data-preview]').innerHTML = previewHtml();
          } else if (el.matches('[data-slot-note]')) {
            host.setNote(rowId, el.value);
          }
        });
        body.addEventListener('submit', (event) => {
          event.preventDefault();
          const { state } = ctx();
          const kind = CUSTOM_KINDS.find((k) => k.id === view.kind);
          const title = view.draft.title.trim() || kind.title;
          if (!view.draft.text.trim()) {
            view.error = 'Type what the slide should say.';
            body.querySelector('[data-custom-error]').textContent = view.error;
            body.querySelector('[data-draft="text"]')?.focus();
            return;
          }
          if (state.contentHubItems.length >= MAX_HUB_ITEMS) {
            view.error = `A plan can hold ${MAX_HUB_ITEMS} custom slides. Remove one first.`;
            body.querySelector('[data-custom-error]').textContent = view.error;
            return;
          }
          const checked = checkHubDraft({ id: '', type: kind.type, title, category: kind.category || HUB_CATEGORIES[kind.type][0], text: view.draft.text, speakerNote: '' });
          if (checked.error) {
            view.error = checked.error;
            body.querySelector('[data-custom-error]').textContent = checked.error;
            return;
          }
          const saved = { ...checked.entry, id: crypto.randomUUID() };
          host.setHub(withHubItem(state.contentHubItems, saved));
          const entry = { contentHubId: saved.id, text: saved.title, contentType: 'hub_item' };
          const next = ctx().state;
          host.setSegments(replacing ? replaceEntry(next.segments, rowId, replaceIndex, entry) : withEntry(next.segments, rowId, entry), { flash: rowId });
          closeSheet(false);
          toast(`${replacing ? 'Replaced with' : 'Added'} “${clip(saved.title, 36)}”.`, { tone: 'ok' });
        });
      },
    });
  }

  // ---- An item's menu: Move Up, Move Down, Move to…, Replace, Preview Slides, Remove ----
  function openItemMenu(rowId, index) {
    const { state, rows } = ctx();
    const entries = host.stepOf(rowId).entries;
    const entry = entries[index];
    if (!entry) return;
    const row = host.stepOf(rowId);
    const lock = !ctx().canEdit;
    const movable = canMoveAcross(slotEntries(state.segments[rowId])[index]);
    const act = (id, label, { disabled = false, danger = false, hint = '' } = {}) =>
      `<li><button type="button" class="mp-action${danger ? ' is-danger' : ''}" data-act="${id}"${disabled ? ' disabled' : ''}><span>${esc(label)}</span>${hint ? `<span class="mp-action-hint">${esc(hint)}</span>` : ''}</button></li>`;
    openSheet({
      title: entry.title,
      label: `Actions for ${entry.title}`,
      render: (body) => {
        body.innerHTML = `${sheetHead(entry.title, `${row.name} · item ${index + 1} of ${entries.length}`)}<ul class="mp-actions">
          ${act('up', 'Move Up', { disabled: lock || index === 0 })}
          ${act('down', 'Move Down', { disabled: lock || index === entries.length - 1 })}
          ${movable ? act('move', 'Move to another slot…', { disabled: lock }) : ''}
          ${act('replace', 'Replace…', { disabled: lock })}
          ${act('preview', 'Preview Slides')}
          ${act('remove', 'Remove', { disabled: lock, danger: true })}
        </ul>`;
        body.addEventListener('click', (event) => {
          const button = event.target.closest('[data-act]');
          if (!button) return;
          const which = button.dataset.act;
          const snapshot = host.snapshot();
          if (which === 'up' || which === 'down') {
            const to = index + (which === 'up' ? -1 : 1);
            host.setSegments(moveEntryBy(ctx().state.segments, rowId, index, which === 'up' ? -1 : 1), { flash: rowId });
            closeSheet();
            announce(`${entry.title} moved ${which}, now item ${to + 1} of ${entries.length}`);
            host.focusItem(rowId, to);
          } else if (which === 'remove') {
            host.setSegments(withoutEntry(ctx().state.segments, rowId, index), { flash: rowId });
            closeSheet(false);
            undoable(`Removed ${clip(entry.title)}.`, snapshot);
          } else if (which === 'replace') {
            closeSheet(false);
            openPicker({ rowId, replaceIndex: index });
          } else if (which === 'preview') {
            openSlidePreview(rowId, index);
          } else if (which === 'move') {
            openMoveTo(rowId, index);
          }
        });
        void rows;
      },
    });
  }

  function openMoveTo(rowId, index) {
    const { sections, state } = ctx();
    const entry = host.stepOf(rowId).entries[index];
    openSheet({
      title: `Move ${entry.title}`,
      tall: true,
      render: (body) => {
        body.innerHTML = `${sheetHead(`Move ${clip(entry.title, 30)}`, 'Choose the slot it belongs in.')}
          <div class="mp-sheet-scroll">${sections
            .map(
              (section) => `<h3 class="mp-group">${esc(section.number)}. ${esc(section.title)}</h3><ul class="mp-actions">${section.rows
                .filter((r) => r.slot)
                .map((r) => {
                  const step = host.stepOf(r.id);
                  return `<li><button type="button" class="mp-action" data-to="${esc(r.id)}"${r.id === rowId ? ' disabled' : ''}><span>${esc(`${step.n}. ${step.name}`)}</span><span class="mp-action-hint">${step.entries.length ? `${step.entries.length} item${step.entries.length === 1 ? '' : 's'}` : 'Empty'}</span></button></li>`;
                })
                .join('')}</ul>`,
            )
            .join('')}</div>`;
        body.addEventListener('click', (event) => {
          const t = event.target.closest('[data-to]');
          if (!t) return;
          const snapshot = host.snapshot();
          const to = t.dataset.to;
          host.setSegments(moveEntryAcross(state === ctx().state ? ctx().state.segments : ctx().state.segments, rowId, index, to), { flash: to });
          closeSheet(false);
          undoable(`Moved ${clip(entry.title)} to ${host.stepOf(to).name}.`, snapshot);
        });
      },
    });
  }

  /** Preview Slides: the item as the projector shows it, a page per slide when it is a custom slide with several. */
  function openSlidePreview(rowId, index) {
    const { state } = ctx();
    const entry = host.stepOf(rowId).entries[index];
    const raw = slotEntries(state.segments[rowId])[index];
    const hub = raw?.contentHubId ? state.contentHubItems.find((h) => h.id === raw.contentHubId) : null;
    const song = raw?.songId ? ctx().songs.find((s) => s.id === raw.songId) : null;
    let slides;
    if (hub) {
      const parts = hub.text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
      slides = (parts.length ? parts : ['']).map((text) => projectorPreview({ kind: 'custom', title: hub.title, category: hub.category, text }));
    } else if (song) {
      slides = [projectorPreview({ kind: 'song', title: song.title, category: song.category, language: song.language, key: raw.keyTransposed || song.key })];
    } else if (raw?.contentType === 'scripture') {
      const { day, readings } = dayReadingsFor(ctx().plan.date);
      const found = readings.find((r) => r.type === raw.text);
      // The reference only, unless the slot shows the full text; a range narrows the reference to its verses, as the projector does.
      const display = normalizeReadingDisplay(raw, raw.text);
      const citation = found?.citation ?? '';
      const range = readingRangeOf(display, citation);
      slides = [projectorPreview({ kind: 'reading', title: host.readingLabel(raw.text), citation: range ? rangeReference(citation, range) : citation, dayName: day.name, display: { ...display, ...(range ? { verseRange: range } : {}) } })];
    } else if (raw?.contentType === 'prayer') {
      slides = [projectorPreview({ kind: 'prayer', title: entry.title })];
    } else {
      slides = [projectorPreview({ kind: 'custom', title: entry.title, category: 'Note', text: raw?.text && raw.text !== entry.title ? raw.text : '' })];
    }
    let at = 0;
    openSheet({
      title: `Preview ${entry.title}`,
      tall: true,
      render: (body) => {
        const draw = () => {
          body.innerHTML = `${sheetHead(entry.title, 'Preview Slides')}<div class="mp-sheet-scroll">${projectorHtml(slides[at], { slide: at, slides: slides.length })}${
            slides.length > 1
              ? `<div class="mp-pager"><button type="button" class="mp-btn" data-slide="-1"${at === 0 ? ' disabled' : ''}><span>Previous</span></button><span aria-live="polite">${at + 1} / ${slides.length}</span><button type="button" class="mp-btn" data-slide="1"${at === slides.length - 1 ? ' disabled' : ''}><span>Next</span></button></div>`
              : ''
          }</div>`;
        };
        draw();
        body.addEventListener('click', (event) => {
          const t = event.target.closest('[data-slide]');
          if (!t) return;
          at = Math.min(slides.length - 1, Math.max(0, at + Number(t.dataset.slide)));
          draw();
          body.querySelector(`[data-slide="${t.dataset.slide}"]:not([disabled])`)?.focus();
        });
      },
    });
  }

  // ---- Preview Full Lineup ----
  function openLineup() {
    const { plan, state, sections, rows } = ctx();
    const ready = readiness({ rows, segments: state.segments, notes: state.notes, date: plan.date, nameOf: (r) => host.stepOf(r.id).name });
    const progress = massProgress({ filledSlots: host.filledSlots() }, plan.date);
    openSheet({
      title: 'Full lineup',
      tall: true,
      render: (body) => {
        body.innerHTML = `${sheetHead('Full lineup', `${shortDate(plan.date)}${state.massTime ? ` · ${state.massTime}` : ''} · ${progress.done} of ${progress.total} slots ready`)}
          <div class="mp-sheet-scroll">${sections
            .map((section) => {
              const lines = section.rows
                .filter((r) => r.slot)
                .map((r) => {
                  const step = host.stepOf(r.id);
                  const note = (state.notes[r.id] ?? '').trim();
                  const items = step.entries.length
                    ? `<ul class="mp-lineup-items">${step.entries.map((e) => `<li>${e.badge ? kindBadgeHtml(e, state.language) : ''}<span>${esc(e.title)}</span>${e.lang ? `<span class="mp-tag">${esc(e.lang)}</span>` : ''}${e.key && e.songId ? `<span class="mp-tag is-key">${esc(e.key)}</span>` : ''}</li>`).join('')}</ul>`
                    : '<span class="mp-lineup-empty">Empty</span>';
                  return `<li class="mp-lineup-row"><span class="mp-lineup-n">${step.n}</span><div><strong>${esc(step.name)}</strong>${items}${note ? `<span class="mp-lineup-note">${esc(note)}</span>` : ''}</div></li>`;
                })
                .join('');
              return `<h3 class="mp-group">${esc(section.number)}. ${esc(section.title)}</h3><ol class="mp-lineup">${lines}</ol>`;
            })
            .join('')}
            ${ready.missing?.length ? `<p class="mp-hint">Still needed: ${esc(ready.missing.slice(0, 6).map((m) => m.name).join(', '))}${ready.missing.length > 6 ? '…' : ''}.</p>` : ''}
          </div>
          <div class="mp-sheet-foot"><button type="button" class="mp-btn" data-print><span>Print or save as PDF</span></button><button type="button" class="mp-btn is-primary" data-sheet-close><span>Close</span></button></div>`;
        body.querySelector('[data-print]').addEventListener('click', () => host.print());
      },
    });
  }

  // ---- The calendar drawer ----
  function openCalendar() {
    const { plan, massPlans, role } = ctx();
    const today = localDate();
    const base = calendarMonth ?? { year: Number(plan.date.slice(0, 4)), month: Number(plan.date.slice(5, 7)) - 1 };
    calendarMonth = base;
    let picked = plan.date;
    const canCreate = canCreatePlans(role);
    openSheet({
      title: 'Calendar',
      tall: true,
      render: (body) => {
        const draw = () => {
          const cells = monthCells(calendarMonth.year, calendarMonth.month, massPlans);
          const day = liturgicalDay(picked);
          const on = massPlans.filter((p) => p.liturgicalDate === picked);
          const badge = dayBadge(picked);
          body.innerHTML = `${sheetHead(`${MONTHS[calendarMonth.month]} ${calendarMonth.year}`, '', `<span class="mp-month-nav"><button type="button" class="mp-icon" data-month="-1" aria-label="Previous month">${ICON.back}</button><button type="button" class="mp-icon mp-flip" data-month="1" aria-label="Next month">${ICON.back}</button></span>`)}
            <div class="mp-sheet-scroll">
              <table class="mp-cal" role="grid" aria-label="${esc(`${MONTHS[calendarMonth.month]} ${calendarMonth.year}`)}">
                <thead><tr>${WEEK.map((w) => `<th scope="col">${w}</th>`).join('')}</tr></thead>
                <tbody>${cells
                  .map(
                    (week) =>
                      `<tr>${week
                        .map(
                          (c) =>
                            `<td><button type="button" class="mp-day is-${esc(c.color)}${c.inMonth ? '' : ' is-out'}${c.iso === picked ? ' is-picked' : ''}${c.iso === today ? ' is-today' : ''}${c.rank === 'sunday' || c.rank === 'solemnity' ? ' is-big' : ''}" data-day="${c.iso}" aria-label="${esc(`${dateLabel(c.iso)}${c.count ? `, ${c.count} Holy Mass${c.count === 1 ? '' : 'es'}` : ''}`)}"${c.iso === picked ? ' aria-pressed="true"' : ''}><span>${c.day}</span>${c.count ? `<i class="mp-day-dot is-${esc(c.status)}" aria-hidden="true"></i>` : ''}</button></td>`,
                        )
                        .join('')}</tr>`,
                  )
                  .join('')}</tbody>
              </table>
              <div class="mp-day-card">
                <div class="mp-day-head"><strong>${esc(dateLabel(picked))}</strong><span class="mp-badge is-${esc(badge.tone)}">${esc(badge.label)}</span></div>
                <p class="mp-hint">${esc(day.name)}</p>
                <ul class="mp-actions">${on
                  .map((p) => `<li><a class="mp-action" href="${esc(planHref(p.id))}" data-leave><span>${esc(`${p.massTime || 'Holy Mass'} · ${clip(p.name, 28)}`)}</span><span class="mp-pill is-${planStatus(p)}">${esc(STATUS_LABEL[planStatus(p)])}</span></a></li>`)
                  .join('')}${canCreate ? `<li><a class="mp-action is-new" href="${esc(newPlanFlowHref({ kind: 'mass', date: picked }, host.root))}" data-leave><span>${ICON.plus} New Holy Mass plan</span></a></li>` : ''}</ul>
              </div>
            </div>`;
        };
        draw();
        body.addEventListener('click', (event) => {
          const month = event.target.closest('[data-month]');
          const day = event.target.closest('[data-day]');
          if (month) {
            calendarMonth = shiftMonth(calendarMonth, Number(month.dataset.month));
            draw();
            body.querySelector(`[data-month="${month.dataset.month}"]`)?.focus();
          } else if (day) {
            picked = day.dataset.day;
            if (Number(picked.slice(5, 7)) - 1 !== calendarMonth.month) calendarMonth = { year: Number(picked.slice(0, 4)), month: Number(picked.slice(5, 7)) - 1 };
            draw();
            body.querySelector(`[data-day="${picked}"]`)?.focus();
          } else if (event.target.closest('[data-leave]')) {
            leaving = true;
          }
        });
      },
    });
  }

  // ---- The More sheet ----
  function openMore() {
    const { canEdit, role } = ctx();
    const nav = [
      ['index.html', 'Plans'],
      ['songs.html', 'Songs'],
      ['devices.html', 'Devices & sync'],
      ...(role === 'admin' ? [['users.html', 'Users']] : []),
    ];
    const theme = document.querySelector('select[data-theme-select]');
    openSheet({
      title: 'More',
      render: (body) => {
        const lock = canEdit ? '' : ' disabled';
        body.innerHTML = `${sheetHead('More', document.querySelector('[data-parish-line]')?.textContent ?? '')}
          <div class="mp-sheet-scroll">
            <ul class="mp-actions">
              <li><button type="button" class="mp-action" data-more="templates"${lock}><span>Templates</span><span class="mp-action-hint">Standard, weekday, clear</span></button></li>
              <li><button type="button" class="mp-action" data-more="appearance"><span>Plan appearance</span><span class="mp-action-hint">Slide look</span></button></li>
              <li><button type="button" class="mp-action" data-more="print"><span>Print lineup</span></button></li>
              <li><button type="button" class="mp-action" data-more="duplicate"${lock}><span>Duplicate this plan</span></button></li>
              <li><button type="button" class="mp-action is-danger" data-more="delete"${lock}><span>Delete plan</span></button></li>
            </ul>
            <h3 class="mp-group">Go to</h3>
            <ul class="mp-actions">${nav.map(([href, label]) => `<li><a class="mp-action" href="${esc(host.root + href)}" data-leave><span>${esc(label)}</span></a></li>`).join('')}</ul>
            ${theme ? `<label class="mp-field mp-theme"><span>Colour theme</span><select data-theme-select aria-label="Colour theme">${theme.innerHTML}</select></label>` : ''}
            <ul class="mp-actions"><li><button type="button" class="mp-action" data-sign-out><span>Sign out</span><span class="mp-action-hint">${esc(document.querySelector('[data-account-name]')?.textContent ?? '')}</span></button></li></ul>
          </div>`;
        const select = body.querySelector('select[data-theme-select]');
        if (select && window.apccmmaTheme) select.value = window.apccmmaTheme.override() ?? '';
        body.addEventListener('click', (event) => {
          if (event.target.closest('[data-leave]')) leaving = true;
          const t = event.target.closest('[data-more]');
          if (!t) return;
          const which = t.dataset.more;
          if (which === 'templates') openTemplates();
          else {
            closeSheet(false);
            if (which === 'appearance') host.openAppearance();
            else if (which === 'print') host.print();
            else if (which === 'duplicate') host.duplicate();
            else if (which === 'delete') host.remove();
          }
        });
      },
    });
  }

  function openTemplates() {
    openSheet({
      title: 'Templates',
      render: (body) => {
        body.innerHTML = `${sheetHead('Templates', 'They replace what the plan holds. You can undo.')}<ul class="mp-actions">${MASS_TEMPLATES.map((t) => `<li><button type="button" class="mp-action${t.danger ? ' is-danger' : ''}" data-template="${esc(t.id)}"><span>${esc(t.label)}</span><span class="mp-action-hint">${esc(t.description)}</span></button></li>`).join('')}</ul>`;
        body.addEventListener('click', (event) => {
          const t = event.target.closest('[data-template]');
          if (!t) return;
          closeSheet(false);
          host.applyTemplate(t.dataset.template);
        });
      },
    });
  }

  // ---- Dragging items ----
  function startDrag(grip, event) {
    const li = grip.closest('li');
    const slot = grip.closest('.lp-slot');
    if (!li || !slot || !ctx().canEdit) return;
    const fromId = slot.dataset.row;
    const fromIndex = Number(li.dataset.entryIndex);
    const startX = event.clientX;
    const startY = event.clientY;
    const scrollEl = scroller;
    let ghost = null;
    let target = null;
    let moved = false;
    let raf = 0;
    let lastY = startY;
    grip.setPointerCapture(event.pointerId);
    const clearMarks = () => {
      document.querySelectorAll('.is-drop-target, [data-drop]').forEach((el) => {
        el.classList.remove('is-drop-target', 'is-drop-bad');
        delete el.dataset.drop;
      });
    };
    const entryOf = () => slotEntries(ctx().state.segments[fromId])[fromIndex];
    const locate = (x, y) => {
      const under = document.elementFromPoint(x, y)?.closest('.lp-slot[data-row]');
      if (!under || !under.dataset.slot) return null;
      const rowId = under.dataset.row;
      const items = [...under.querySelectorAll('.lp-slot-items li[data-entry-index]')].filter((el) => !(rowId === fromId && Number(el.dataset.entryIndex) === fromIndex));
      let pos = items.length;
      for (let i = 0; i < items.length; i += 1) {
        const r = items[i].getBoundingClientRect();
        if (y < r.top + r.height / 2) {
          pos = i;
          break;
        }
      }
      return { rowId, under, items, pos };
    };
    const move = (e) => {
      lastY = e.clientY;
      if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
      if (!moved) {
        moved = true;
        li.classList.add('is-dragging');
        ghost = li.cloneNode(true);
        ghost.classList.add('mp-ghost');
        ghost.removeAttribute('data-entry-index');
        ghost.style.width = `${li.getBoundingClientRect().width}px`;
        document.body.append(ghost);
        const tick = () => {
          if (!moved) return;
          const edge = 96;
          if (lastY < edge + 56) scrollEl.scrollTop -= Math.ceil((edge + 56 - lastY) / 6);
          else if (lastY > window.innerHeight - edge - 70) scrollEl.scrollTop += Math.ceil((lastY - (window.innerHeight - edge - 70)) / 6);
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      }
      ghost.style.transform = `translate(${e.clientX - ghost.offsetWidth / 2}px, ${e.clientY - 24}px)`;
      clearMarks();
      target = locate(e.clientX, e.clientY);
      if (!target) return;
      const sameSlot = target.rowId === fromId;
      const ok = sameSlot || canMoveAcross(entryOf());
      target.under.classList.add('is-drop-target');
      target.under.classList.toggle('is-drop-bad', !ok);
      if (!ok) return;
      const mark = target.items[target.pos] ?? target.items[target.items.length - 1];
      if (mark) mark.dataset.drop = target.items[target.pos] ? 'before' : 'after';
    };
    const finish = (commit) => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', cancel);
      cancelAnimationFrame(raf);
      ghost?.remove();
      li.classList.remove('is-dragging');
      clearMarks();
      const was = moved;
      moved = false;
      if (!commit || !was || !target) return;
      const sameSlot = target.rowId === fromId;
      if (!sameSlot && !canMoveAcross(entryOf())) return;
      const toIndex = sameSlot ? (target.pos > fromIndex ? target.pos : target.pos) : target.pos;
      const snapshot = host.snapshot();
      const title = host.stepOf(fromId).entries[fromIndex]?.title ?? 'Item';
      const next = moveEntryAcross(ctx().state.segments, fromId, fromIndex, target.rowId, toIndex);
      if (next === ctx().state.segments) return;
      host.setSegments(next, { flash: target.rowId });
      if (!sameSlot) undoable(`Moved ${clip(title)} to ${host.stepOf(target.rowId).name}.`, snapshot);
      else announce(`${title} moved`);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', cancel);
  }

  // ---- Events ----
  document.addEventListener('pointerdown', (event) => {
    const grip = event.target.closest?.('.mp-grip');
    if (grip && isPhone() && (event.button === 0 || event.pointerType === 'touch')) startDrag(grip, event);
  });

  // Keyboard: a focused grip moves its item with Alt + arrow, or the arrows alone.
  document.addEventListener('keydown', (event) => {
    const grip = event.target.closest?.('.mp-grip');
    if (!grip || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const rowId = grip.dataset.grip;
    const from = Number(grip.dataset.index);
    const delta = event.key === 'ArrowUp' ? -1 : 1;
    const entries = host.stepOf(rowId).entries;
    const to = from + delta;
    if (to < 0 || to >= entries.length) return;
    host.setSegments(moveEntryBy(ctx().state.segments, rowId, from, delta), { flash: rowId });
    announce(`${entries[from].title} moved ${delta < 0 ? 'up' : 'down'}, now item ${to + 1} of ${entries.length}`);
    host.focusItem(rowId, to);
  });

  // On the phone layout, adding and editing a slot's items happens in the bottom sheet, not in the inline panel.
  document.addEventListener(
    'click',
    (event) => {
      if (!isPhone()) return;
      const menu = event.target.closest('[data-item-menu]');
      if (menu) {
        event.preventDefault();
        event.stopPropagation();
        openItemMenu(menu.dataset.itemMenu, Number(menu.dataset.index));
        return;
      }
      const add = event.target.closest('main [data-open-row]');
      if (add && !add.classList.contains('lp-panel-close')) {
        event.preventDefault();
        event.stopPropagation();
        if (ctx().canEdit) openPicker({ rowId: add.dataset.openRow });
        return;
      }
      // An empty slot opens the picker when its card is tapped.
      const label = event.target.closest('main .lp-slot-label');
      if (label && ctx().canEdit && host.stepOf(label.dataset.selectRow).entries.length === 0 && !host.stepOf(label.dataset.selectRow).entries.length) {
        event.preventDefault();
        event.stopPropagation();
        openPicker({ rowId: label.dataset.selectRow });
      }
    },
    true,
  );

  document.addEventListener('click', (event) => {
    const t = event.target.closest('button[data-mp], a[data-mp], [data-leave], .mp-chip[href]');
    if (!t) return;
    if (t.matches('[data-leave], .mp-chip[href], [data-mp="back"]')) {
      leaving = true;
      return;
    }
    switch (t.dataset.mp) {
      case 'more':
        openMore();
        break;
      case 'calendar':
        openCalendar();
        break;
      case 'push':
        void push();
        break;
      case 'preview-lineup':
        if (ctx().plan) openLineup();
        break;
      case 'status': {
        const { state } = ctx();
        if (state.error || state.offline || pendingPush) void push();
        else toast(state.dirty ? 'Saved on this phone. Tap Save & Push to Booth to send it to the booth laptop.' : 'The booth laptop has this version.');
        break;
      }
      case 'autofill':
        host.autofill();
        break;
      case 'duplicate': {
        const { plan, state, massPlans } = ctx();
        const source = previousMass(massPlans, { ...plan, massTime: state.massTime });
        if (source) void host.copyFrom(source.id);
        break;
      }
      default:
    }
  });

  // What the desktop library says in its status line ("Added X to Y") is spoken as a toast on the phone, where the library is not on screen.
  const libStatus = document.getElementById('lib-status');
  if (libStatus) {
    let last = '';
    new MutationObserver(() => {
      const text = libStatus.textContent.trim();
      if (text && text !== last && isPhone() && !sheet && !/songs? shown/i.test(text)) toast(text);
      last = text;
    }).observe(libStatus, { childList: true, characterData: true, subtree: true });
  }

  // The skeleton in the page markup is replaced by the first draw; until the plan is read the chrome shows placeholders.
  renderStrip();

  return {
    update,
    beginLoad,
    recover,
    undoable,
    toast,
    clearDraft: () => {
      const { plan } = ctx();
      if (plan) store.clear(plan.id);
      pendingPush = false;
      lastWritten = '';
    },
    discardDraft,
    get leaving() {
      return leaving;
    },
    leave(href) {
      leaving = true;
      location.assign(href);
    },
    closeSheet,
  };
}
