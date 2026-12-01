// Modify Background for one of the day's readings, in the web planner: Auto Season Theme, a liturgical preset, or (kept as it is) a picture the
// booth laptop chose from its Media Library, with the overlay dimmer and, when the full text is shown, one verse or all of them. The rules are the
// laptop's own (js/card-background.js is a byte-for-byte copy of shared/card-background.js). Only the choice is saved; no picture leaves the laptop.
import {
  AUTO_SEASON,
  CARD_PRESETS,
  DEFAULT_OVERLAY,
  OVERLAY_MAX,
  OVERLAY_MIN,
  applyToAllVerses,
  cardBackgroundForVerse,
  describeCardBackground,
  normalizeCardBackground,
  resolveCardBackdrop,
  setVerseBackground,
} from './card-background.js';
import { citationVerseBounds, normalizeReadingDisplay } from './reading-display.js';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

/** The verse numbers a reading's background can be set for one by one: its citation's verses, only while its full text is shown. */
export function backgroundVerses(display, citation) {
  const d = normalizeReadingDisplay(display);
  if (d.displayMode !== 'fullText') return [];
  const bounds = citationVerseBounds(citation);
  if (!bounds) return [];
  const from = d.verseRange ? Math.max(bounds.min, d.verseRange.start) : bounds.min;
  const to = d.verseRange ? Math.min(bounds.max, d.verseRange.end) : bounds.max;
  const out = [];
  for (let n = from; n <= to && out.length < 200; n += 1) out.push(n);
  return out.length > 1 ? out : [];
}

/** The inline style of a preview or swatch: the backdrop and, through a CSS variable, its scrim. */
export function backdropStyle(choice, day) {
  const backdrop = resolveCardBackdrop(choice, day);
  if (!backdrop) return '';
  return `background:${backdrop.css};--lp-card-scrim:${backdrop.overlay}`;
}

/** The Modify Background button under a reading's controls. js/mass.js listens for data-reading-bg. */
export function cardBackgroundButtonHtml(entry, rowId, canEdit, label) {
  const bg = normalizeReadingDisplay(entry.display).cardBackground;
  const count = Object.keys(bg?.perVerse ?? {}).length;
  const summary = bg ? describeCardBackground(bg) : 'Plan background';
  return `<button type="button" class="lp-card-bg${bg ? ' is-set' : ''}" data-reading-bg data-for="${esc(rowId)}" data-index="${entry.index}" title="${esc(summary)}" aria-label="${esc(`Modify background: ${label}. ${summary}`)}"${canEdit ? '' : ' disabled'}><span aria-hidden="true">🖌</span>Modify Background${count ? ` <span class="lp-card-bg-count">· ${count}</span>` : ''}</button>`;
}

/**
 * Opens the dialog. `onApply(background | null)` is called with the new choice when Apply is pressed; Cancel, Escape or a click outside keep
 * the old one. `day` is `{ season, rank }` for Auto Season Theme.
 */
export function openCardBackgroundDialog({ label, reference = '', display, citation = '', day = {}, onApply }) {
  let draft = normalizeReadingDisplay(display).cardBackground ?? null;
  const verses = backgroundVerses(display, citation);
  let scope = 'all';
  let verse = verses[0] ?? null;

  const dialog = document.createElement('dialog');
  dialog.className = 'modal lp-card-bg-dialog';
  dialog.setAttribute('aria-labelledby', 'lp-card-bg-title');
  document.body.append(dialog);

  const editingVerse = () => scope === 'verse' && verse !== null;
  const current = () => (editingVerse() ? cardBackgroundForVerse(draft, verse) : draft ? cardBackgroundForVerse({ ...draft, perVerse: undefined }, null) : null);
  const put = (next) => {
    if (editingVerse()) draft = setVerseBackground(draft, verse, next);
    else if (next === null) draft = null;
    else draft = normalizeCardBackground({ ...next, ...(draft?.perVerse ? { perVerse: draft.perVerse } : {}) });
  };
  const patch = (fields) => put({ ...(current() ?? { type: 'season', value: AUTO_SEASON, overlayOpacity: DEFAULT_OVERLAY }), ...fields });

  const render = () => {
    const c = current();
    const shown = editingVerse() ? cardBackgroundForVerse(draft, verse) : c;
    const own = editingVerse() && Boolean(draft?.perVerse?.[String(verse)]);
    const chip = (on, attrs, text) => `<button type="button" class="lp-range-chip${on ? ' is-on' : ''}" aria-pressed="${on}" ${attrs}>${text}</button>`;
    const scopeHtml = verses.length
      ? `<fieldset class="lp-card-bg-scope"><legend>Apply to</legend>${chip(scope === 'all', 'data-scope="all"', 'All verses in reading')}${chip(scope === 'verse', 'data-scope="verse"', 'This verse')}${
          scope === 'verse'
            ? `<label class="lp-verse-field">Verse <select data-role="bg-verse">${verses.map((n) => `<option value="${n}"${n === verse ? ' selected' : ''}>${n}${draft?.perVerse?.[String(n)] ? ' •' : ''}</option>`).join('')}</select></label>${own ? chip(false, 'data-follow', 'Follow the reading') : ''}`
            : ''
        }</fieldset>`
      : '';
    const image = c?.type === 'image';
    dialog.innerHTML = `
      <form method="dialog" class="lp-card-bg-form">
        <h2 id="lp-card-bg-title">Background · ${esc(label)}</h2>
        <div class="lp-card-bg-preview" style="${esc(shown ? backdropStyle(shown, day) : '')}" data-plan-default="${shown ? 'false' : 'true'}">
          <span class="lp-card-bg-preview-title">${esc(label)}</span>
          <span class="lp-card-bg-preview-ref">${esc(reference || 'Sample Book 1:1–6')}</span>
          ${image ? '<span class="lp-card-bg-note">Picture chosen on the booth laptop</span>' : ''}
        </div>
        ${scopeHtml}
        <fieldset class="lp-card-bg-sources"><legend>Background</legend>
          ${editingVerse() ? '' : chip(draft === null, 'data-source="none"', 'Plan background')}
          ${chip(c?.type === 'season', 'data-source="season"', 'Auto Season Theme')}
          ${chip(c?.type === 'preset', 'data-source="preset"', 'Liturgical Presets')}
          ${image ? chip(true, 'disabled', 'Custom Image') : ''}
        </fieldset>
        ${c?.type === 'season' ? '<p class="lp-card-bg-hint">Matches the liturgical season of this Holy Mass, or its solemnity.</p>' : ''}
        ${c?.type === 'preset' || c?.type === 'season' || !c
          ? `<div class="lp-card-bg-presets" role="listbox" aria-label="Liturgical presets">${CARD_PRESETS.map((p) => `<button type="button" role="option" class="lp-card-bg-swatch${c?.type === 'preset' && c.value === p.id ? ' is-on' : ''}" aria-selected="${c?.type === 'preset' && c.value === p.id}" data-preset="${esc(p.id)}" style="${esc(`background:${p.css}`)}"><span>${esc(p.name)}</span></button>`).join('')}</div>`
          : ''}
        <p class="lp-card-bg-hint">Custom images are picked on the booth laptop, from its Media Library.</p>
        ${c ? `<label class="lp-card-bg-overlay">Overlay dimmer <output>${Math.round(c.overlayOpacity * 100)}%</output><input type="range" data-role="bg-overlay" min="${OVERLAY_MIN}" max="${OVERLAY_MAX}" step="0.05" value="${c.overlayOpacity}"></label><p class="lp-card-bg-hint">A dark scrim keeps the Scripture readable on the projector and under the Lower 3rd.</p>` : ''}
        <div class="lp-card-bg-actions">
          <button type="button" class="btn" data-bg-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-bg-apply>Apply</button>
        </div>
      </form>`;
  };

  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) return close();
    const el = e.target instanceof Element ? e.target.closest('button') : null;
    if (!el) return;
    const d = el.dataset;
    if (d.bgCancel !== undefined) return close();
    if (d.bgApply !== undefined) {
      onApply(normalizeCardBackground(draft));
      return close();
    }
    if (d.scope) {
      scope = d.scope;
      // "All verses in reading" means all of them: the verses' own backgrounds go, the reading's stays.
      if (scope === 'all' && draft?.perVerse) draft = applyToAllVerses(draft, cardBackgroundForVerse({ ...draft, perVerse: undefined }, null));
    } else if (d.follow !== undefined) put(null);
    else if (d.source === 'none') draft = null;
    else if (d.source === 'season') patch({ type: 'season', value: AUTO_SEASON });
    else if (d.source === 'preset') patch({ type: 'preset', value: current()?.type === 'preset' ? current().value : CARD_PRESETS[0].id });
    else if (d.preset) patch({ type: 'preset', value: d.preset });
    else return;
    render();
  });
  dialog.addEventListener('input', (e) => {
    const el = e.target;
    if (el?.dataset?.role === 'bg-overlay') {
      patch({ overlayOpacity: Number(el.value) });
      // Only the preview and the readout change, so the slider keeps its grip while it is dragged.
      const shown = current();
      dialog.querySelector('.lp-card-bg-preview')?.setAttribute('style', shown ? backdropStyle(shown, day) : '');
      const out = dialog.querySelector('.lp-card-bg-overlay output');
      if (out && shown) out.textContent = `${Math.round(shown.overlayOpacity * 100)}%`;
    }
  });
  dialog.addEventListener('change', (e) => {
    if (e.target?.dataset?.role === 'bg-verse') {
      verse = Number(e.target.value);
      render();
    }
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });

  render();
  dialog.showModal();
  return dialog;
}
