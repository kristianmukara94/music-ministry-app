// The Holy Mass Plan Editor laid out as the church laptop's SERVICE PLANNING → Liturgical Plan: the readiness banner under the header, the
// song and resource library on the left (Songs, Notes & Cues, Templates), and on the right the control strip (Back to Calendar, the plan
// switcher, EN / TL / CEB / Other, PRINT LINEUP, TEMPLATES, the day's Holy Masses with the time popover, the progress and COLLAPSE ALL) above
// the four parts of the Holy Mass with their numbered slot rows.
//
// Pure markup builders and rules, so the tests run them without a browser; web/js/mass.js wires them to the page. The library lists song
// titles, categories, languages and keys only: lyrics, Bible text, announcements and media stay on the booth laptop. Every value written into
// markup goes through esc().
import { ALL_CATEGORIES, filterPickerSongs, pickerCategoryForName, pickerCategoryLabel, pickerPillsFor } from './lineup-templates.js';
import { MASS_SLOTS } from './mass-slots.js';
import { requiredSlotsFor } from './liturgical-calendar.js';
import { dateOfIso, sundayCycleOf, weekdayCycleOf } from './liturgical-day.js';
import { liturgicalDay } from './planner-calendar.js';
import { MAX_MASS_TIME, TIME_PRESETS, normalizeMassTime, scheduleLabel, sortMassSchedules, timeConflictText } from './holy-mass-schedule.js';
import { READING_NAMES, slotEntries, withoutEntries } from './plan-model.js';
import { READING_SLOT_NUMBER } from './day-readings.js';
import { kindBadgeHtml } from './prayer-scripture.js';
import { cardBackgroundButtonHtml } from './card-background-ui.js';
import { MAX_VERSE, defaultDisplayMode, expandReference, citationVerseBounds, clampVerseRange, normalizeReadingDisplay, normalizeVerseRange, rangePresets, rangeReference, rangeText } from './reading-display.js';

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const LANGUAGE_CODE = { English: 'EN', Tagalog: 'TL', Cebuano: 'CEB' };
const lower = (value) => String(value ?? '').trim().toLowerCase();

// ---- The header ----

export const PAGE_TITLE = 'Liturgical Plan';
export const PAGE_SUBTITLE = 'Build the Holy Mass block by block. Load it to the Service Queue when it is ready.';

/** "11/07/2026" for "2026-11-07", as the laptop's plan switcher writes a date. '' for anything else. */
export function mdyDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  return match ? `${match[2]}/${match[3]}/${match[1]}` : '';
}

/** The header's right-hand actions: the saved state, Duplicate and Save plan (Ctrl + S). The page sets their text and state. */
export function headerActionsHtml() {
  return `
      <span class="lp-status" data-state="saved"><span class="lp-status-dot" aria-hidden="true"></span><span id="status" aria-live="polite"></span></span>
      <button id="duplicate" type="button" class="btn-quiet lp-head-btn">Duplicate</button>
      <button id="save" type="button" class="btn-primary lp-head-btn" title="Ctrl + S, or Cmd + S on a Mac" aria-keyshortcuts="Control+S Meta+S">Save plan</button>`;
}

// ---- What is filled ----

/** A slot id ('entrance') for a slot number, or null. */
const slotIdOf = (number) => MASS_SLOTS.find((slot) => slot.number === number)?.id ?? null;

/** Whether a row holds anything: a song, typed text, a Hub entry, or its note. The laptop and the calendar count a slot the same way. */
export const rowFilled = (row, segments, notes) => slotEntries(segments?.[row.id]).length > 0 || Boolean(String(notes?.[row.id] ?? '').trim());

/**
 * How ready the plan is for its date: songs chosen of the song slots, readings and spoken parts entered of theirs, and the slots the day
 * needs (requiredSlotsFor) that are still empty, in Holy Mass order. `nameOf(row)` names a row in the plan's language.
 */
export function readiness({ rows, segments, notes, date, nameOf = (row) => row.name }) {
  const slotRows = rows.filter((row) => row.slot);
  const filled = (row) => rowFilled(row, segments, notes);
  // The Responsorial Psalm row is a song row, but the day's psalm reading in it is a reading, not a song: songs count only songs chosen from the list.
  const readingSlots = new Set(Object.values(READING_SLOT_NUMBER));
  const hasSong = (row) => slotEntries(segments?.[row.id]).some((entry) => entry.songId);
  const hasReading = (row) => slotEntries(segments?.[row.id]).some((entry) => entry.contentType === 'scripture');
  const songs = slotRows.filter((row) => row.kind === 'song');
  const texts = slotRows.filter((row) => row.kind !== 'song' || readingSlots.has(row.slot));
  const textDone = (row) => (row.kind === 'song' ? hasReading(row) : filled(row));
  const required = new Set(date ? requiredSlotsFor(date) : []);
  const needed = slotRows.filter((row) => required.has(slotIdOf(row.slot)));
  const missing = needed.filter((row) => !filled(row)).map((row) => ({ id: row.id, n: row.n, name: nameOf(row) }));
  return {
    songs: { done: songs.filter(hasSong).length, total: songs.length },
    texts: { done: texts.filter(textDone).length, total: texts.length },
    slots: { done: slotRows.filter(filled).length, total: slotRows.length },
    needed: { done: needed.length - missing.length, total: needed.length },
    missing,
    ready: needed.length > 0 && missing.length === 0,
  };
}

/** The tinted banner under the header: green when every slot the day needs is filled, amber with what is still empty otherwise. */
export function readinessBannerHtml(ready, { dateText = '', max = 6, populate = false } = {}) {
  const counts = `Songs: ${ready.songs.done} of ${ready.songs.total} chosen · Readings/Notes: ${ready.texts.done} of ${ready.texts.total} entered`;
  let detail;
  if (ready.ready) {
    detail = 'Every slot this day needs is filled. Load it to the Service Queue on the church laptop when it is ready.';
  } else {
    const shown = ready.missing.slice(0, max).map((row) => `<button type="button" class="lp-banner-slot" data-jump-row="${esc(row.id)}">${esc(row.name)}</button>`);
    const more = ready.missing.length - shown.length;
    detail = `Still empty${dateText ? ` for ${esc(dateText)}` : ''} (${ready.missing.length} of ${ready.needed.total}): ${shown.join(', ')}${more > 0 ? `, and ${more} more` : ''}.`;
  }
  return `
      <span class="lp-banner-icon" aria-hidden="true">${ready.ready ? '✓' : '!'}</span>
      <p class="lp-banner-text"><strong>${esc(counts)}</strong><span>${ready.ready ? esc(detail) : detail}</span></p>${populate ? `
      <button type="button" class="lp-banner-btn" data-populate-readings>Populate day's readings</button>` : ''}`;
}

/** How many items the plan holds across its rows: each song, typed text and Hub entry. */
export const itemCount = (rows, segments) => rows.reduce((sum, row) => sum + slotEntries(segments?.[row.id]).length, 0);

/** The control strip's subtitle: the liturgical day, its cycle and the item count ("… · Sunday Cycle A · 8 items"). */
export function stripSubtitle(date, items) {
  if (!date) return '';
  const day = liturgicalDay(date);
  const when = dateOfIso(date);
  const festive = day.rank === 'sunday' || day.rank === 'solemnity';
  const cycle = festive ? `Sunday Cycle ${sundayCycleOf(when)}` : `Weekday Cycle ${weekdayCycleOf(when)}`;
  return `${day.name} · ${cycle} · ${items} item${items === 1 ? '' : 's'}`;
}

// ---- The library ----

export const LIBRARY_TABS = [
  { id: 'songs', label: 'Songs' },
  { id: 'lectionary', label: 'Lectionary' },
  { id: 'prayers', label: 'Prayers' },
  { id: 'scripture', label: 'Scripture' },
  { id: 'cues', label: 'Notes & Cues' },
  { id: 'templates', label: 'Templates' },
];
export const libraryTabOf = (value) => (LIBRARY_TABS.some((tab) => tab.id === value) ? value : 'songs');

/** The service filter: Holy Mass (the default), Praise & Worship, or every song. */
export const SERVICE_FILTERS = [
  { id: 'mass', label: 'Holy Mass' },
  { id: 'praise_worship', label: 'Praise & Worship' },
  { id: 'all', label: 'All' },
];
export const serviceFilterOf = (value) => (SERVICE_FILTERS.some((f) => f.id === value) ? value : 'mass');

/**
 * The SONG CATEGORY choices for a service filter: All categories, then the laptop's picker categories (Entrance, Kyrie, Gloria, Psalm …)
 * and the church's own categories, each with its count. Under All, the song categories as the church files them, by name.
 */
export function libraryCategories(songs, service) {
  if (service === 'all') {
    const names = new Map();
    for (const song of songs) {
      const name = String(song.category ?? '').trim();
      if (name && !names.has(lower(name))) names.set(lower(name), { id: name, label: name, count: 0 });
      if (name) names.get(lower(name)).count += 1;
    }
    const own = [...names.values()].sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }));
    return [{ id: ALL_CATEGORIES, label: 'All categories', count: songs.length }, ...own];
  }
  return pickerPillsFor(songs, service).map((pill) => (pill.id === ALL_CATEGORIES ? { ...pill, label: 'All categories' } : pill));
}

/** The songs the library lists: the service filter's, in one category, matching the search by title, category or language. */
export function librarySongs(songs, { service = 'mass', category = ALL_CATEGORIES, query = '' } = {}) {
  const needle = lower(query);
  const inService = filterPickerSongs(songs, { serviceType: service === 'all' ? undefined : service, category });
  if (!needle) return inService;
  return inService.filter((song) => [song.title, song.category, song.language, LANGUAGE_CODE[song.language]].some((field) => lower(field).includes(needle)));
}

/** A song card's second line: its category as the picker names it, and its language ("Entrance · EN"). */
export function songMeta(song) {
  const id = pickerCategoryForName('mass', song.category) ?? pickerCategoryForName('praise_worship', song.category);
  const category = id ? (pickerCategoryForName('mass', song.category) ? pickerCategoryLabel('mass', id) : pickerCategoryLabel('praise_worship', id)) : song.category;
  return [category, LANGUAGE_CODE[song.language] ?? song.language, song.key ? `Key ${song.key}` : ''].filter(Boolean).join(' · ');
}

/**
 * The slot a library song goes into when + is pressed: the active target slot if there is one; otherwise the first empty song slot of the
 * song's own category (an Entrance song to the Entrance Hymn), then the first song slot of that category. Null when nothing fits: the
 * planner then picks a slot first.
 */
export function slotForSong(song, rows, segments, activeId = null) {
  if (activeId && rows.some((row) => row.id === activeId)) return activeId;
  const category = pickerCategoryForName('mass', song?.category);
  if (!category) return null;
  const matching = rows.filter((row) => row.slot && row.kind === 'song' && row.pickerCategory === category);
  return (matching.find((row) => slotEntries(segments?.[row.id]).length === 0) ?? matching[0])?.id ?? null;
}

/** The library's tab strip. */
export function libraryTabsHtml(active) {
  return LIBRARY_TABS.map((tab) => {
    const on = tab.id === active;
    return `<button type="button" role="tab" id="lib-tab-${tab.id}" aria-selected="${on}" aria-controls="lib-panel" tabindex="${on ? 0 : -1}" class="lp-lib-tab${on ? ' is-on' : ''}" data-lib-tab="${tab.id}">${esc(tab.label)}</button>`;
  }).join('');
}

/** Who + adds to: the active slot, or (for songs and prayers) the slot each one's own category or catalog slot picks. `what` is 'song', 'prayer' or 'scripture'. */
export function targetLineHtml(target, what = 'song') {
  const hint = {
    song: '+ puts a song in the slot of its category. Click a slot to choose it instead.',
    prayer: '+ puts a Holy Mass prayer in its own slot. Click a slot to choose another.',
    scripture: 'Click a slot to choose where the reference goes.',
  }[what] ?? '';
  return target
    ? `<span class="lp-target-label">Adding to</span><strong class="lp-target-name">${esc(`${target.n} · ${target.name}`)}</strong><button type="button" class="lp-target-clear" data-clear-target aria-label="Clear the target slot">×</button>`
    : `<span class="lp-target-label">No slot selected.</span><span class="lp-target-hint">${esc(hint)}</span>`;
}

/** The Songs tab's controls: Search, Holy Mass / Praise & Worship / All, and SONG CATEGORY. */
export function songControlsHtml(view, songs) {
  const service = SERVICE_FILTERS.map((f) => {
    const on = f.id === view.service;
    return `<button type="button" class="lp-seg${on ? ' is-on' : ''}" data-lib-service="${f.id}" aria-pressed="${on}">${esc(f.label)}</button>`;
  }).join('');
  const options = libraryCategories(songs, view.service).map((c) =>
    `<option value="${esc(c.id)}"${c.id === view.category ? ' selected' : ''}>${esc(c.label)} (${c.count})</option>`).join('');
  return `
      <label class="lp-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" data-lib-search aria-label="Search songs by title, category or language" placeholder="Search" value="${esc(view.query)}" autocomplete="off">
      </label>
      <div class="lp-segs" role="group" aria-label="Service">${service}</div>
      <label class="lp-category"><span>Song category</span>
        <select data-lib-category>${options}</select>
      </label>`;
}

/** The song cards: title, "Entrance · EN", and + (✓ when the song is already in the target slot; pressing it then takes it out). */
export function songListHtml(list, { chosen = new Set(), canEdit = true, songs = list, hasTarget = false } = {}) {
  if (songs.length === 0) return '<p class="lp-empty">No songs yet. Songs are added on the church laptop and appear here after it syncs.</p>';
  if (list.length === 0) return '<p class="lp-empty">No songs match. Try All categories, another service, or clear the search.</p>';
  const lock = canEdit ? '' : ' disabled';
  return `<ul class="lp-songs">${list.map((song) => {
    const added = hasTarget && chosen.has(song.id);
    return `<li class="lp-song${added ? ' is-added' : ''}">
          <span class="lp-song-text"><strong>${esc(song.title)}</strong><span>${esc(songMeta(song))}</span></span>
          <button type="button" class="lp-song-add" data-lib-add="${esc(song.id)}" aria-pressed="${added}" aria-label="${added ? 'Remove' : 'Add'} ${esc(song.title)}" title="${added ? 'In the target slot. Press to take it out.' : 'Add to the target slot'}"${lock}>${added ? '✓' : '+'}</button>
        </li>`;
  }).join('')}</ul>`;
}

/** Quick musician cues and choir reminders, put on the target slot's note. Plain instructions, no liturgical texts. */
export const CUE_PRESETS = Object.freeze([
  'Choir only',
  'Congregation joins',
  'Cantor leads',
  'Instrumental intro',
  'Repeat the refrain',
  'Soft and slow',
  'Upbeat tempo',
  'Last verse a key higher',
  'Wait for the priest',
  'Read by the lector',
]);

export const MAX_NOTE = 1000;

/** A note with a cue added on its own line, unless it already has it. Kept within MAX_NOTE. */
export function withCue(note, cue) {
  const text = String(note ?? '').trim();
  const add = String(cue ?? '').trim();
  if (!add) return text;
  if (text.split('\n').some((line) => line.trim().toLowerCase() === add.toLowerCase())) return text;
  return (text ? `${text}\n${add}` : add).slice(0, MAX_NOTE);
}

/** The Notes & Cues tab: the cue chips, a typed cue, and the target it goes to. */
export function cuesPanelHtml({ target = null, canEdit = true } = {}) {
  const lock = canEdit && target ? '' : ' disabled';
  return `
      <p class="lp-lib-hint">${target ? `Cues are added to the note of <strong>${esc(`${target.n} · ${target.name}`)}</strong>. The operator sees them on the church laptop; they are not shown on the projector.` : 'Click a slot on the right first, then add a cue to its note.'}</p>
      <div class="lp-cues" role="group" aria-label="Quick cues">${CUE_PRESETS.map((cue) => `<button type="button" class="bc-chip" data-cue="${esc(cue)}"${lock}>${esc(cue)}</button>`).join('')}</div>
      <label class="lp-field"><span>Your own cue or reminder</span>
        <textarea id="lib-cue" rows="3" maxlength="${MAX_NOTE}" placeholder="e.g. Choir sings the second verse"${lock}></textarea>
      </label>
      <button type="button" class="btn-primary lp-lib-wide" data-action="add-cue"${lock}>Add to the slot note</button>`;
}

// ---- Templates ----

/** The slots the laptop's Weekday template says rather than sings (shared/mass-slots.js BUILT_IN_TEMPLATES 'weekday'), by slot number. */
export const WEEKDAY_SAID_SLOTS = Object.freeze([3, 9, 10, 12, 14]);
export const WEEKDAY_CUE = 'Said, not sung. Load its spoken text from the Holy Mass Order on the church laptop.';

/** The presets, as the laptop's TEMPLATES panel offers them, plus Clear All Slots. */
export const MASS_TEMPLATES = Object.freeze([
  { id: 'standard', label: 'Standard Sunday / Solemnity', description: 'Every slot empty, ready for this day’s songs and readings.' },
  { id: 'weekday', label: 'Weekday Holy Mass', description: 'The Kyrie, Sanctus, Memorial Acclamation, Our Father and Lamb of God marked as said, with a cue for the operator.' },
  { id: 'clear', label: 'Clear All Slots', description: 'Takes every song, text and note out of this plan.', danger: true },
]);

/**
 * What a template leaves in the plan: every row emptied (a row keeps its other fields) and no notes; the Weekday template then puts its cue
 * on the slots it says. The Content Hub entries stay with the plan.
 */
export function templateState(id, rows, segments) {
  let cleared = { ...(segments ?? {}) };
  for (const key of new Set([...Object.keys(cleared), ...rows.map((row) => row.id)])) cleared = withoutEntries(cleared, key);
  const notes = {};
  if (id === 'weekday') {
    for (const row of rows) if (row.slot && WEEKDAY_SAID_SLOTS.includes(row.slot)) notes[row.id] = WEEKDAY_CUE;
  }
  return { segments: cleared, notes };
}

/** The Templates tab: the presets, and Copy from another Holy Mass plan. */
export function templatesPanelHtml({ canEdit = true, otherPlans = [] } = {}) {
  const lock = canEdit ? '' : ' disabled';
  const presets = MASS_TEMPLATES.map((t) => `
        <li class="lp-template${t.danger ? ' is-danger' : ''}">
          <span><strong>${esc(t.label)}</strong><span>${esc(t.description)}</span></span>
          <button type="button" class="${t.danger ? 'btn-quiet is-danger' : 'btn-quiet'}" data-template="${t.id}"${lock}>${t.danger ? 'Clear' : 'Use'}</button>
        </li>`).join('');
  const sorted = sortMassSchedules(otherPlans, 'desc');
  const copy = sorted.length
    ? `<label class="lp-field"><span>Copy songs, text and notes from another Holy Mass</span>
          <select id="copy-from"${lock}>${sorted.map((p) => `<option value="${esc(p.id)}">${esc(planOptionLabel(p))}</option>`).join('')}</select>
        </label>
        <button type="button" class="btn-quiet lp-lib-wide" data-action="copy-plan"${lock}>Copy into this plan</button>`
    : '<p class="lp-lib-hint">No other Holy Mass plans to copy from yet.</p>';
  return `
      <p class="lp-lib-hint">A template replaces what this plan holds, after asking. Nothing is saved until Save plan.</p>
      <ul class="lp-templates">${presets}</ul>
      ${copy}`;
}

// ---- The control strip ----

/** A plan as the plan switcher lists it: "11/07/2026 · Sample Plan Title · 6:00 AM". */
export function planOptionLabel(plan) {
  const date = mdyDate(plan.liturgicalDate ?? plan.liturgical_date ?? plan.date);
  const time = normalizeMassTime(plan.massTime);
  return [date, plan.name, time].filter(Boolean).join(' · ');
}

/** The plan switcher's options: the church's Holy Mass plans, newest date first, this one selected (with its title as being edited). */
export function planSwitchOptionsHtml(plans, current) {
  const others = (plans ?? []).filter((p) => p.kind !== 'pw' && String(p.id) !== String(current.id));
  const list = sortMassSchedules([...others, current], 'desc');
  return list.map((p) => `<option value="${esc(p.id)}"${String(p.id) === String(current.id) ? ' selected' : ''}>${esc(planOptionLabel(p))}</option>`).join('');
}

/**
 * HOLY MASSES ON THIS DAY: a pill per Holy Mass in the order they are celebrated. The open one is a button that opens the time popover
 * (a link to the others), then Edit Time and + Add Time for planners.
 */
export function scheduleRowHtml(dayPlans, activeId, { pathOf, addHref = null, canEdit = true, popoverOpen = false } = {}) {
  const pills = dayPlans.map((plan) => {
    const on = String(plan.id) === String(activeId);
    const label = scheduleLabel(plan) || 'No time set';
    if (!on) return `<a class="bc-switch" href="${esc(pathOf(plan))}" title="${esc(plan.name)}">${esc(label)}</a>`;
    return canEdit
      ? `<button type="button" class="bc-switch is-on" aria-current="page" data-edit-time aria-expanded="${popoverOpen}" aria-controls="time-popover" title="Change the time of this Holy Mass">${esc(label)}</button>`
      : `<span class="bc-switch is-on" aria-current="page">${esc(label)}</span>`;
  });
  const edit = canEdit ? `<button type="button" class="lp-link-btn" data-edit-time aria-expanded="${popoverOpen}" aria-controls="time-popover">Edit Time</button>` : '';
  const add = addHref ? `<a class="bc-switch is-add" href="${esc(addHref)}"><span aria-hidden="true">+</span> Add Time</a>` : '';
  return `<span class="bc-switch-label">Holy Masses on this day</span>${pills.join('')}${edit}${add}`;
}

/** The time popover: the time box, the four quick chips, and the taken-time warning that holds Set time back. */
export function timePopoverHtml({ value = '', conflict = null } = {}) {
  const time = normalizeMassTime(value);
  const chips = TIME_PRESETS.map((preset) => `<button type="button" class="bc-chip" data-tp-preset="${esc(preset)}" aria-pressed="${time === preset}">${esc(preset)}</button>`).join('');
  return `
      <label class="bc-label" for="tp-time">Holy Mass time</label>
      <input id="tp-time" class="bc-input" data-tp-time type="text" maxlength="${MAX_MASS_TIME}" autocomplete="off" placeholder="e.g. 6:00 AM" value="${esc(value)}">
      <div class="bc-chips" role="group" aria-label="Quick times">${chips}</div>
      <p class="lp-popover-error" role="alert" data-tp-error>${conflict ? `${esc(timeConflictText(conflict))} Pick another time, or open it from the pills.` : ''}</p>
      <div class="lp-popover-actions">
        <button type="button" class="btn-quiet" data-tp="cancel">Cancel</button>
        <button type="button" class="btn-primary" data-tp="apply"${conflict ? ' disabled' : ''}>Set time</button>
      </div>`;
}

// ---- The slots ----

/** Whether a described entry is one of the day's readings by name (First Reading, Responsorial Psalm, Second Reading, Gospel). */
export const isReadingEntry = (entry) => entry?.contentType === 'scripture' && !entry.songId && !entry.contentHubId && READING_NAMES.includes(entry.title);

/** The add button's words: ADD HYMN / ITEM on a song slot, ADD ITEM on any other. */
export const addLabel = (row) => (row.kind === 'song' ? 'Add hymn / item' : 'Add item');

const ICON = { list: '♪', text: '✎', hub: '◆' };
const BADGE_ICON = { prayer: '🙏', scripture: '📖' };

/**
 * The two controls the phone layout adds to an item, both hidden by css/planner.css on every other layout: a grip to drag it (or Alt + arrow keys to
 * move it) and a menu button (Move up, Move down, Replace, Preview slides, Remove). js/mass-mobile.js listens for both.
 */
const gripHtml = (rowId, entry) => `<button type="button" class="mp-only mp-grip" data-grip="${esc(rowId)}" data-index="${entry.index}" aria-label="${esc(`Reorder ${entry.title}. Drag, or press Alt and an arrow key.`)}"><span aria-hidden="true">⋮⋮</span></button>`;
const itemMenuHtml = (rowId, entry, title) => `<button type="button" class="mp-only mp-more" data-item-menu="${esc(rowId)}" data-index="${entry.index}" aria-haspopup="dialog" aria-label="${esc(`Actions for ${title}`)}"><span aria-hidden="true">⋯</span></button>`;

/**
 * The range a reading's controls are set to, fitted to the verses its citation names when it names them (the laptop fits it to the saved text
 * again before anything is shown). Null is All.
 */
export function readingRangeOf(display, citation) {
  const d = normalizeReadingDisplay(display);
  if (d.displayMode !== 'fullText' || !d.verseRange) return null;
  const bounds = citationVerseBounds(citation);
  return bounds ? clampVerseRange(d.verseRange, bounds) : normalizeVerseRange(d.verseRange);
}

/**
 * A reading's display choice, under its title: a Show Full Text switch and, when it is on, quick ranges (All, 1–2, 1–3, 2–4 from the verses the
 * citation names) with Start and End verse fields. Only numbers are kept; the words are shown from the booth laptop. js/mass.js listens for
 * data-reading-full, data-reading-range and the reading-start / reading-end fields.
 */
export function readingDisplayHtml(entry, rowId, canEdit, { citation = '', label = entry.title } = {}) {
  const lock = canEdit ? '' : ' disabled';
  const display = normalizeReadingDisplay(entry.display);
  const full = display.displayMode === 'fullText';
  const at = `data-for="${esc(rowId)}" data-index="${entry.index}"`;
  const toggle = `<button type="button" class="lp-reading-full${full ? ' is-on' : ''}" role="switch" aria-checked="${full}" data-reading-full ${at} aria-label="${esc(`Show full text: ${label}`)}"${lock}><span class="lp-switch-knob" aria-hidden="true"></span><span>Show Full Text</span></button>`;
  const bgButton = cardBackgroundButtonHtml({ ...entry, display }, rowId, canEdit, label);
  // With Show Full Text off, the psalm shows its reference and response line; every other reading its reference.
  const short = defaultDisplayMode(entry.title) === 'response' ? 'Reference + response' : 'Reference only';
  if (!full) return `<span class="lp-reading-view">${toggle}<span class="lp-reading-mode">${short}</span>${bgButton}</span>`;
  const bounds = citationVerseBounds(citation);
  const range = readingRangeOf(display, citation);
  const chips = rangePresets(bounds).map((p) => {
    const on = p.range ? range?.start === p.range.start && range?.end === p.range.end : !range;
    return `<button type="button" class="lp-range-chip${on ? ' is-on' : ''}" aria-pressed="${on}" data-reading-range="${p.range ? `${p.range.start}-${p.range.end}` : 'all'}" ${at} aria-label="${esc(p.range ? `Verses ${p.label}` : 'All verses')}"${lock}>${esc(p.label)}</button>`;
  }).join('');
  const min = bounds?.min ?? 1;
  const max = bounds?.max ?? MAX_VERSE;
  const field = (role, name, value) =>
    `<label class="lp-verse-field">${name}<input type="number" inputmode="numeric" min="${min}" max="${max}" step="1" data-role="${role}" ${at} value="${value ?? ''}" placeholder="${role === 'reading-start' ? min : bounds ? max : ''}" aria-label="${esc(`${name} for ${label}`)}"${lock}></label>`;
  return `<span class="lp-reading-view is-full">${toggle}<span class="lp-range" role="group" aria-label="${esc(`Verses of ${label}`)}">${chips}</span><span class="lp-verse-fields">${field('reading-start', 'Start verse', range?.start)}${field('reading-end', 'End verse', range?.end)}</span><span class="lp-reading-mode">${esc(range ? `Verses ${rangeText(range)}` : 'All verses')}</span>${bgButton}</span>`;
}

/**
 * The display choice a reading control asks for: Show Full Text flips the mode, a quick range sets the range (All clears it), and a Start or End
 * verse field sets one end (an end before the start moves to it; a value outside the citation's verses is brought inside). Null when the control
 * is not one of these. `control` is { full: true } | { range: 'all' | '2-4' } | { start: n } | { end: n }.
 */
export function readingDisplayFrom(control, entry, citation = '') {
  const display = normalizeReadingDisplay(entry?.display);
  const bounds = citationVerseBounds(citation);
  const fit = (range) => (bounds ? clampVerseRange(range, bounds) : normalizeVerseRange(range));
  // The reading's background rides along with every change of mode or range.
  const bg = display.cardBackground ? { cardBackground: display.cardBackground } : {};
  const withRange = (range) => (range ? { displayMode: 'fullText', verseRange: range, ...bg } : { displayMode: 'fullText', ...bg });
  if (control.full) return display.displayMode === 'fullText' ? { displayMode: defaultDisplayMode(entry?.title), ...bg } : withRange(display.verseRange ?? null);
  if (control.range !== undefined) {
    if (control.range === 'all') return withRange(null);
    const [start, end] = String(control.range).split('-').map(Number);
    return withRange(fit({ start, end }));
  }
  if (control.start !== undefined || control.end !== undefined) {
    const current = readingRangeOf(display, citation) ?? { start: bounds?.min ?? 1, end: bounds?.max ?? MAX_VERSE };
    const value = Math.trunc(Number(control.start ?? control.end));
    if (!Number.isFinite(value)) return withRange(readingRangeOf(display, citation));
    let next = control.start !== undefined ? { start: value, end: current.end } : { start: current.start, end: value };
    // A start after the end (or an end before the start) moves the other end with it, so the range is never reversed.
    if (next.start > next.end) next = control.start !== undefined ? { start: next.start, end: next.start } : { start: next.end, end: next.end };
    return withRange(fit(next));
  }
  return null;
}

/** A row's items as pills: ♪ for a song (with its key), ✎ typed text, ◆ a Hub entry; Move up / Move down when there is more than one; × removes. */
export function entryPillsHtml(entries, rowId, canEdit, { readingLabel = (type) => type, referenceOf = () => '', citationOf = () => '', language = 'EN' } = {}) {
  const lock = canEdit ? '' : ' disabled';
  return entries.map((entry, at) => {
    if (isReadingEntry(entry)) {
      // The day's reading, by name: its title in the plan's language and its reference (narrowed to the chosen verses), with Edit (the slot's note
      // and items) and Clear, and how it is shown: the reference only, or the full text.
      const citation = citationOf(entry.title);
      const range = readingRangeOf(entry.display, citation);
      const plain = referenceOf(entry.title);
      const ref = range && citation ? plain.replace(citation, rangeReference(citation, range)) : plain;
      const label = readingLabel(entry.title);
      return `<li class="lp-reading" data-entry-index="${entry.index}"><span class="lp-reading-text"><strong class="lp-reading-title">${esc(label)}</strong>${ref ? `<span class="lp-reading-ref">${esc(ref)}</span>` : ''}${readingDisplayHtml(entry, rowId, canEdit, { citation, label })}</span><button type="button" class="lp-pill-btn" data-open-row="${esc(rowId)}" aria-label="${esc(`Edit reference or note: ${label}`)}" title="Edit reference or note"${lock}>✎</button><button type="button" class="lp-pill-btn is-remove" data-remove-entry="${entry.index}" data-for="${esc(rowId)}" aria-label="${esc(`Clear ${label}`)}" title="Clear"${lock}>×</button>${itemMenuHtml(rowId, entry, label)}</li>`;
    }
    const moves = entries.length > 1 && canEdit
      ? `<button type="button" class="lp-pill-btn" data-move-entry="${entry.index}" data-delta="-1" data-for="${esc(rowId)}" aria-label="${esc(`Move up: ${entry.title}`)}"${at === 0 ? ' disabled' : ''}>↑</button><button type="button" class="lp-pill-btn" data-move-entry="${entry.index}" data-delta="1" data-for="${esc(rowId)}" aria-label="${esc(`Move down: ${entry.title}`)}"${at === entries.length - 1 ? ' disabled' : ''}>↓</button>`
      : '';
    const key = entry.songId && entry.key ? `<span class="lp-pill-key">${esc(entry.key)}</span>` : '';
    // A prayer or a scripture reference is badged PRAYER or SCRIPTURE, with its language, so it is never mistaken for a typed note.
    const badge = entry.badge ? kindBadgeHtml(entry, language) : '';
    // The language of a song (EN, TL, CEB), shown on the phone layout only (the desktop and tablet layouts hide it).
    const lang = entry.lang ? `<span class="lp-pill-lang" title="${esc(entry.langName ?? '')}">${esc(entry.lang)}</span>` : '';
    return `<li class="lp-pill is-${entry.source}${entry.badge ? ` is-${entry.badge}` : ''}" data-entry-index="${entry.index}">${canEdit ? gripHtml(rowId, entry) : ''}<span class="lp-pill-icon" aria-hidden="true">${entry.badge ? BADGE_ICON[entry.badge] : ICON[entry.source] ?? '•'}</span>${badge}<span class="lp-pill-title">${esc(entry.title)}</span>${lang}${key}${moves}<button type="button" class="lp-pill-btn is-remove" data-remove-entry="${entry.index}" data-for="${esc(rowId)}" aria-label="${esc(`Remove ${entry.title}`)}"${lock}>×</button>${itemMenuHtml(rowId, entry, entry.title)}</li>`;
  }).join('');
}

/**
 * One numbered slot row: the number and the slot's name (a button that makes it the active target slot), its items as pills with the
 * note as a cue badge, and + ADD HYMN / ITEM, which opens the quick-assign panel (`panelHtml`) inside the row.
 */
export function slotRowHtml(row, { active = false, open = false, flash = false, canEdit = true, note = '', panelHtml = '', readingLabel, referenceOf, citationOf, language = 'EN' } = {}) {
  const pills = entryPillsHtml(row.entries ?? [], row.id, canEdit, { readingLabel, referenceOf, citationOf, language });
  const hasReading = (row.entries ?? []).some(isReadingEntry);
  // The laptop's own conditions on a slot, as small uppercase badges.
  const condition = [row.sundayOnly ? 'Sundays & Solemnities' : '', row.optional ? 'Optional' : ''].filter(Boolean).map((text) => `<span class="lp-cond">${esc(text)}</span>`).join('');
  const cue = String(note ?? '').trim();
  const items = pills || cue
    ? `<ul class="lp-pills" aria-label="${esc(`In ${row.name}`)}">${pills}${cue ? `<li class="lp-cue" title="Slot note / musician cue"><span aria-hidden="true">✎</span><span class="sr-only">Note: </span>${esc(cue)}</li>` : ''}</ul>`
    : '';
  const english = row.english && row.english !== row.name ? `<span class="lp-slot-english">${esc(row.english)}</span>` : '';
  const number = row.slot ? row.n : '•';
  return `
          <div class="lp-slot${active ? ' is-active' : ''}${open ? ' is-open' : ''}${flash ? ' is-flash' : ''}${hasReading ? ' is-reading' : ''}" data-row="${esc(row.id)}"${row.slot ? ` data-slot="${row.slot}"` : ''}>
            <div class="lp-slot-main">
              <button type="button" class="lp-slot-label" data-select-row="${esc(row.id)}" aria-pressed="${active}" title="${active ? 'The target slot: library songs and cues go here' : 'Make this the target slot'}">
                <span class="lp-slot-num"><span class="sr-only">${row.slot ? 'Slot ' : 'Step '}</span>${number}</span>
                <span class="lp-slot-names"><span class="lp-slot-name-line"><span class="lp-slot-name">${esc(row.name)}</span>${condition}</span>${english}</span>
              </button>
              <div class="lp-slot-items">${items}</div>
              <button type="button" class="lp-add" data-open-row="${esc(row.id)}" aria-expanded="${open}"${canEdit ? '' : ' disabled'}><span aria-hidden="true">+</span> ${esc(addLabel(row))}</button>
            </div>${open ? `
            <div class="lp-slot-panel" data-panel="${esc(row.id)}">${panelHtml}</div>` : ''}
          </div>`;
}

/** One of the four parts: its chevron and "1. INTRODUCTORY RITES", the "X of Y" badge, and its rows. */
export function sectionCardHtml(section, { title, open = true, filled = 0, total = 0, rowsHtml = '' } = {}) {
  return `
        <section class="lp-section${open ? '' : ' is-closed'}" data-section="${esc(section.group)}">
          <h2 class="lp-section-head">
            <button type="button" data-toggle="${esc(section.group)}" aria-expanded="${open}" aria-controls="section-${esc(section.group)}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
              <span>${section.number}. ${esc(title)}</span>
            </button>
            <span class="lp-section-count${total > 0 && filled === total ? ' is-done' : ''}">${filled} of ${total}</span>
          </h2>
          <div id="section-${esc(section.group)}" class="lp-section-body"${open ? '' : ' hidden'}>${rowsHtml}</div>
        </section>`;
}

/** COLLAPSE ALL while any part is open, EXPAND ALL once all are closed. */
export const collapseLabel = (collapsedCount, total) => (collapsedCount >= total ? 'Expand all' : 'Collapse all');

// ---- The Lectionary tab ----

/** The reading cards for a date, filtered by the search (reading title, liturgical day or reference). `readings` are from dayReadingsFor. */
export function filterReadings(readings, dayName, query, titleOf = (type) => type) {
  const needle = lower(query);
  if (!needle) return readings;
  // A reference typed short ("Wis 6") finds the one shown in full ("Wisdom 6").
  const needles = [needle, lower(expandReference(needle))];
  return readings.filter((r) => [r.type, titleOf(r.type), dayName, r.citation].some((field) => needles.some((n) => lower(field).includes(n))));
}

/**
 * The Lectionary tab: Populate day's readings, Search, the DATE picker (the plan's date to start with), and a card for each reading of the date:
 * the READING badge, its title, the liturgical day and reference, and + (put it in its slot; ✓ when the plan holds it). References only.
 */
export function lectionaryPanelHtml({ date, planDate, dayName = '', readings = [], query = '', canEdit = true, titleOf = (type) => type, held = new Set(), empty = 0 } = {}) {
  const lock = canEdit ? '' : ' disabled';
  const shown = filterReadings(readings, dayName, query, titleOf);
  const other = date !== planDate;
  const cards = shown.length
    ? `<ul class="lp-songs lp-readings">${shown.map((r) => {
        const has = !other && held.has(r.type);
        return `<li class="lp-song lp-reading-card${has ? ' is-added' : ''}">
          <span class="lp-reading-badge">Reading</span>
          <span class="lp-song-text"><strong>${esc(titleOf(r.type))}</strong><span>${esc([dayName, r.citation].filter(Boolean).join(' · '))}</span></span>
          <button type="button" class="lp-song-add" data-lib-reading="${esc(r.type)}" aria-pressed="${has}" aria-label="${has ? 'Update' : 'Add'} ${esc(titleOf(r.type))}" title="${has ? 'In the plan. Press to put it back as the first item.' : other ? 'Add as a typed reference (the laptop finds readings by the plan date)' : 'Add to its slot'}"${lock}>${has ? '✓' : '+'}</button>
        </li>`;
      }).join('')}</ul>`
    : `<p class="lp-empty">${readings.length ? 'No reading matches the search.' : date ? 'The Ordo has no readings for this date.' : 'Pick a date.'}</p>`;
  return `
      <button type="button" class="btn-primary lp-lib-wide" data-populate-readings${lock}>Populate day's readings${empty ? ` (${empty} empty)` : ''}</button>
      <label class="lp-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" data-lect-search aria-label="Search readings by title, liturgical day or reference" placeholder="Search" value="${esc(query)}" autocomplete="off">
      </label>
      <label class="lp-category"><span>Date</span>
        <input type="date" data-lect-date aria-label="Date of the readings" value="${esc(date)}" class="lp-date-input">
      </label>
      ${other ? `<p class="lp-lib-hint">This is not the plan's date (${esc(mdyDate(planDate))}). A reading added from it is kept as a typed reference, because the laptop finds the plan's readings by the plan's date. <button type="button" class="lp-link-btn" data-lect-today>Back to the plan's date</button></p>` : ''}
      <div data-lect-list class="lp-lib-list">${cards}</div>`;
}
