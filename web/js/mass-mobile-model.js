// The phone layer of the Holy Mass editor, as pure rules: the unsaved-draft record, the sync status line, the date and Mass strip, the
// calendar drawer's cells, moving an item between slots, and what Auto-Fill and Duplicate Previous Mass put in a plan. No document, no
// storage and no network here, so the node tests run every rule. mass-mobile.js draws it and wires it to the page.
import { calendarDayOf, isoOfDate, monthGrid, requiredSlotsFor, shortDayName } from './liturgical-calendar.js';
import { SEASONS, liturgicalDay } from './planner-calendar.js';
import { asSchedulePlan } from './schedule-ui.js';
import { slotEntries, withEntry, withEntryMoved, withoutEntry } from './plan-model.js';
import { withDayReadings } from './day-readings.js';
import { PRAYER_CATALOG, prayerEntry } from './prayer-scripture.js';

/** The width the app layout is used below. The desktop and tablet layouts above it are untouched. */
export const MOBILE_QUERY = '(max-width: 760px)';

// ---- The unsaved-draft record ----

export const DRAFT_PREFIX = 'apccmma.web.draft.mass.';
export const DRAFT_VERSION = 1;
/** What a plan holds while it is being edited: everything Save plan would send. */
const DRAFT_FIELDS = ['segments', 'notes', 'extra', 'meta', 'contentHubItems', 'appearance', 'language', 'name', 'massTime', 'massLanguage'];

export const draftKey = (planId) => `${DRAFT_PREFIX}${planId}`;

/** The draft record for a plan's edits as they are on screen. `baseUpdatedAt` is the saved version they were made on. */
export function draftFromState(state, plan, { now = new Date(), pendingPush = false } = {}) {
  const data = {};
  for (const field of DRAFT_FIELDS) if (state[field] !== undefined) data[field] = state[field];
  return {
    v: DRAFT_VERSION,
    planId: plan.id,
    baseUpdatedAt: plan.updatedAt ?? null,
    savedAt: now.toISOString(),
    pendingPush: Boolean(pendingPush),
    data: JSON.parse(JSON.stringify(data)),
  };
}

/** Reads a stored draft. Returns null for anything that is not a draft for this plan, so a damaged or foreign record is ignored. */
export function parseDraft(raw, planId) {
  let draft;
  try {
    draft = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!draft || draft.v !== DRAFT_VERSION || draft.planId !== planId) return null;
  if (!draft.data || typeof draft.data !== 'object' || typeof draft.data.segments !== 'object' || draft.data.segments === null) return null;
  return draft;
}

/** Whether the plan on the server is still the version the draft was made on. */
export const draftIsCurrent = (draft, plan) => (draft.baseUpdatedAt ?? null) === (plan.updatedAt ?? null);

/** The fields of a draft to put back on the editor's state. */
export function draftPatch(draft) {
  const patch = {};
  for (const field of DRAFT_FIELDS) if (draft.data[field] !== undefined) patch[field] = draft.data[field];
  return patch;
}

// ---- The sync status line ----

/** "Just now", "5 min ago", "3 h ago", or the date. */
export function relativeTime(iso, now = Date.now()) {
  const then = Date.parse(iso ?? '');
  if (!Number.isFinite(then)) return 'Just now';
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return 'Just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const date = new Date(then);
  return `${date.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getMonth()]}`;
}

/**
 * The pill in the top bar. `key` is for styling and `label` is the words. A plan is "saved locally" the moment it changes; it is "synced" only
 * once the server has it (Save & Push to Booth), and a push asked for while offline waits for the connection.
 */
export function syncStatus({ hasPlan, saving = false, dirty = false, offline = false, error = '', pendingPush = false, syncedAt = null, now = Date.now() }) {
  if (!hasPlan) return { key: 'idle', label: '' };
  if (saving) return { key: 'syncing', label: 'Syncing to Booth…' };
  if (offline && pendingPush) return { key: 'offline', label: 'Offline — Will sync when online' };
  if (offline && dirty) return { key: 'offline', label: 'Offline — Saved locally' };
  if (offline) return { key: 'offline', label: 'Offline' };
  if (error) return { key: 'error', label: 'Not synced — Tap to retry' };
  if (dirty) return { key: 'local', label: 'Saved locally' };
  return { key: 'synced', label: `Synced · ${relativeTime(syncedAt, now)}` };
}

// ---- Plans on the strip ----

/** What a listed plan is: nothing in it yet, saved but not yet taken by the booth laptop, or taken by it. A save clears the server's sync time. */
export function planStatus(plan) {
  if (!plan) return 'empty';
  const items = Number(plan.itemCount ?? plan.items?.length ?? 0);
  const filled = plan.filledSlots?.length ?? 0;
  if (items === 0 && filled === 0) return 'empty';
  return plan.synced_at != null ? 'synced' : 'draft';
}

export const STATUS_LABEL = { empty: 'Empty', draft: 'Draft', synced: 'Synced to Booth' };

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sun 7 Dec". */
export function chipDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return `${WEEKDAY[date.getDay()]} ${d} ${MONTH[m - 1]}`;
}

/** The pill a liturgical day wears: its season for a Sunday or weekday, "Solemnity" for a solemnity. `tone` is its liturgical colour. */
export function dayBadge(iso) {
  const day = calendarDayOf(iso);
  if (day.rank === 'solemnity') return { label: 'Solemnity', tone: day.color, season: day.season, rank: day.rank };
  if (day.rank === 'feast') return { label: 'Feast', tone: day.color, season: day.season, rank: day.rank };
  return { label: SEASONS[day.season]?.label ?? '', tone: day.color, season: day.season, rank: day.rank };
}

/** `iso` plus `days`, read as calendar days. */
export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoOfDate(new Date(y, m - 1, d + days));
}

/**
 * The strip of days at the top of the planner: the parish's Holy Masses from a week back onward, and every Sunday and solemnity coming up that
 * has none yet (shown as Empty, a tap away from a new plan). Holy Masses on one day are kept in time order. `current` is the plan open now,
 * which is always there. Each item: { key, iso, planId, time, status, ... } with the day's badge.
 */
export function dateStrip({ today, plans = [], current = null, weeks = 10, status = planStatus } = {}) {
  const start = addDays(today, -7);
  const end = addDays(today, weeks * 7);
  const masses = plans.filter((p) => p.kind !== 'pw').map(asSchedulePlan);
  const byDay = new Map();
  for (const plan of masses) {
    const iso = plan.liturgicalDate;
    if (!iso || (iso < start && plan.id !== current?.id) || iso > end) continue;
    byDay.set(iso, [...(byDay.get(iso) ?? []), plan]);
  }
  const items = [];
  const timeOf = (p) => String(p.massTime ?? '');
  for (const [iso, list] of byDay) {
    for (const plan of [...list].sort((a, b) => timeOf(a).localeCompare(timeOf(b)))) {
      items.push({ key: plan.id, iso, planId: plan.id, name: plan.name, time: timeOf(plan), status: status(plan), current: plan.id === current?.id });
    }
  }
  for (let iso = today; iso <= end; iso = addDays(iso, 1)) {
    if (byDay.has(iso)) continue;
    const day = calendarDayOf(iso);
    if (day.rank === 'sunday' || day.rank === 'solemnity') items.push({ key: `new:${iso}`, iso, planId: null, name: '', time: '', status: 'empty', current: false });
  }
  return items
    .sort((a, b) => a.iso.localeCompare(b.iso) || a.time.localeCompare(b.time))
    .map((item) => ({ ...item, label: chipDate(item.iso), title: shortDayName(liturgicalDay(item.iso).name), badge: dayBadge(item.iso) }));
}

/**
 * The calendar drawer's month: weeks of days with each day's colour, rank, and the Holy Masses on it (count and the most advanced status).
 * `month` is 0 for January.
 */
export function monthCells(year, month, plans = []) {
  const masses = plans.filter((p) => p.kind !== 'pw').map(asSchedulePlan);
  const rankOfStatus = { empty: 0, draft: 1, synced: 2 };
  return monthGrid(year, month).map((week) =>
    week.map((iso) => {
      const day = calendarDayOf(iso);
      const on = masses.filter((p) => p.liturgicalDate === iso);
      const status = on.reduce((best, p) => (rankOfStatus[planStatus(p)] > rankOfStatus[best] ? planStatus(p) : best), 'empty');
      return { iso, day: Number(iso.slice(8)), inMonth: Number(iso.slice(5, 7)) - 1 === month, color: day.color, rank: day.rank, count: on.length, status, planId: on.length === 1 ? on[0].id : null };
    }),
  );
}

/** The month a calendar drawer opens on, moved by `delta` months: { year, month }. */
export function shiftMonth({ year, month }, delta) {
  const date = new Date(year, month + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() };
}

// ---- Moving items ----

/** A day's reading belongs to its own slot, so it is not moved to another one. Everything else (a hymn, a prayer, a typed note) may go anywhere. */
export const canMoveAcross = (entry) => !(entry?.contentType === 'scripture');

/** Moves the item at `fromIndex` of slot `fromId` by `delta` places inside its slot. Out of range leaves the plan as it is. */
export const moveEntryBy = (segments, id, fromIndex, delta) => withEntryMoved(segments, id, fromIndex, fromIndex + delta);

/**
 * Moves an item to `toIndex` of slot `toId` (the end when `toIndex` is left out). Inside one slot it is a reorder. Into another slot the item
 * leaves its old key behind, so the saved plan numbers it afresh. A day's reading stays where it is.
 */
export function moveEntryAcross(segments, fromId, fromIndex, toId, toIndex) {
  const entries = slotEntries(segments[fromId]);
  const entry = entries[fromIndex];
  if (!entry) return segments;
  if (fromId === toId) return withEntryMoved(segments, fromId, fromIndex, Math.min(toIndex ?? entries.length - 1, entries.length - 1));
  if (!canMoveAcross(entry)) return segments;
  const { key: _key, ...moved } = entry;
  let next = withoutEntry(segments, fromId, fromIndex);
  const had = slotEntries(next[toId]).length;
  next = withEntry(next, toId, moved);
  if (toIndex !== undefined && toIndex < had) next = withEntryMoved(next, toId, had, Math.max(0, toIndex));
  return next;
}

/** Replaces the item at `index` of a slot with `entry`, keeping its place. */
export function replaceEntry(segments, id, index, entry) {
  const had = slotEntries(segments[id]).length;
  if (index < 0 || index >= had) return withEntry(segments, id, entry);
  let next = withoutEntry(segments, id, index);
  next = withEntry(next, id, entry);
  return index < had - 1 ? withEntryMoved(next, id, had - 1, index) : next;
}

// ---- Accelerators for an empty plan ----

/**
 * Auto-Fill Sunday Liturgy: the day's readings in their slots (the lectionary for the date's cycle) and the standard spoken parts the day needs
 * (Confiteor, Collect, Creed, Prayer of the Faithful …) as prayers in their own slots, in the plan's language. A slot that already holds
 * something, a sung slot and an optional slot are left alone. Returns { segments, filled: [row ids] }.
 */
export function autoFillSegments({ segments = {}, rows, date }) {
  const required = new Set(requiredSlotsFor(date));
  const festive = ['sunday', 'solemnity'].includes(calendarDayOf(date).rank);
  const filled = [];
  let next = segments;
  const withReadings = withDayReadings(next, date);
  next = withReadings.segments;
  filled.push(...withReadings.filled);
  for (const row of rows) {
    if (!row.slot || row.kind !== 'slot-text' || !required.has(row.massSlotId)) continue;
    // The Creed is said on Sundays and solemnities only.
    if (row.massSlotId === 'creed' && !festive) continue;
    if (slotEntries(next[row.id]).length) continue;
    // The Nicene Creed is the Sunday Creed; the Apostles' Creed is the other one the Mass allows, so it is left to the planner to choose.
    const prayer = PRAYER_CATALOG.find((p) => p.slotId === row.massSlotId && (row.massSlotId !== 'creed' || p.id === 'nicene-creed'));
    if (!prayer) continue;
    next = withEntry(next, row.id, prayerEntry(prayer));
    filled.push(row.id);
  }
  return { segments: next, filled };
}

/**
 * The Holy Mass plan to copy for Duplicate Previous Mass: the latest one before this plan's date that has something in it. On the same date it
 * prefers the one with the same Holy Mass time. Null when there is none.
 */
export function previousMass(plans, plan) {
  const before = (plans ?? [])
    .filter((p) => p.kind !== 'pw' && p.id !== plan.id)
    .map(asSchedulePlan)
    .filter((p) => p.liturgicalDate < plan.date && planStatus(p) !== 'empty');
  if (before.length === 0) return null;
  const latest = before.reduce((best, p) => (p.liturgicalDate > best ? p.liturgicalDate : best), '');
  const sameDay = before.filter((p) => p.liturgicalDate === latest);
  return sameDay.find((p) => plan.massTime && p.massTime === plan.massTime) ?? sameDay[0];
}

// ---- The bottom sheet ----

export const SHEET_LANGUAGES = [
  { id: 'all', label: 'All' },
  { id: 'English', label: 'English' },
  { id: 'Tagalog', label: 'Tagalog' },
  { id: 'Cebuano', label: 'Cebuano' },
];
export const LANGUAGE_TAG = { English: 'EN', Tagalog: 'TL', Cebuano: 'CEB' };

/** Songs for the sheet: by language and search, the slot's own category first when `category` is given. Titles only; the words stay on the laptop. */
export function sheetSongs(songs, { language = 'all', query = '', category = '' } = {}) {
  const needle = String(query).trim().toLowerCase();
  const list = songs.filter(
    (s) => !s.removed && (language === 'all' || s.language === language) && (!needle || `${s.title} ${s.category} ${s.language} ${LANGUAGE_TAG[s.language] ?? ''}`.toLowerCase().includes(needle)),
  );
  if (!category) return list;
  const own = (s) => String(s.category ?? '').toLowerCase() === String(category).toLowerCase();
  return [...list.filter(own), ...list.filter((s) => !own(s))];
}

/** The rosary's mysteries and the days they are prayed on in the Philippines, for the sheet's Rosary tab. Names only; they are noted for the operator. */
export const ROSARY_SETS = Object.freeze([
  { id: 'joyful', title: 'Joyful Mysteries', days: 'Monday & Saturday' },
  { id: 'luminous', title: 'Luminous Mysteries', days: 'Thursday' },
  { id: 'sorrowful', title: 'Sorrowful Mysteries', days: 'Tuesday & Friday' },
  { id: 'glorious', title: 'Glorious Mysteries', days: 'Wednesday & Sunday' },
]);

/** The prayers the Rosary tab lists from the catalog. */
export const ROSARY_PRAYER_IDS = Object.freeze(['holy-rosary', 'hail-mary', 'glory-be', 'divine-mercy', 'angelus', 'st-michael']);

/** The rosary set for a date (Monday and Saturday joyful …). */
export function rosarySetFor(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return ROSARY_SETS.find((set) => ({ joyful: [1, 6], luminous: [4], sorrowful: [2, 5], glorious: [3, 0] })[set.id].includes(day));
}

/** Quick Custom Slide kinds: the Content Hub type and category each one is saved with. */
export const CUSTOM_KINDS = Object.freeze([
  { id: 'announcement', label: 'Announcement', type: 'announcement', category: 'Pastoral Notice', title: 'Parish Announcement' },
  { id: 'intention', label: 'Special intention', type: 'prayer', category: 'Special Intercession', title: 'Special Intention' },
  { id: 'thanksgiving', label: 'Thanksgiving', type: 'prayer', category: 'Community Prayer', title: 'Thanksgiving' },
  { id: 'note', label: 'Cue', type: 'note', category: 'Liturgical Cue', title: 'Cue' },
]);

/** What the sanctuary projector shows for something about to be added, as { title, kicker, body, foot }: titles and references, not lyrics. */
export function projectorPreview(item) {
  if (!item) return null;
  if (item.kind === 'song') {
    return { kicker: item.category || 'Hymn', title: item.title, body: '', foot: [LANGUAGE_TAG[item.language] ?? item.language, item.key ? `Key ${item.key}` : ''].filter(Boolean).join(' · '), note: 'The words are shown from the booth laptop.' };
  }
  if (item.kind === 'reading') {
    // A reading in a plan shows its reference only unless Show Full Text is on (item.display, from js/reading-display.js). Its words are never here.
    const full = item.display?.displayMode === 'fullText';
    const response = item.display?.displayMode === 'response';
    const range = item.display?.verseRange;
    const foot = full ? (range ? `Full text · verses ${range.start === range.end ? range.start : `${range.start}–${range.end}`}` : 'Full text') : response ? 'Reference + response' : 'Reference only';
    // The psalm's short card adds its response line, which the booth laptop's Lectionary holds; the website has the reference only.
    const note = full
      ? 'The reading text is shown from the booth laptop.'
      : response
        ? 'The reference and the psalm response are shown on the screen. Turn on Show Full Text to show the stanzas.'
        : 'Only the reference is shown on the screen. Turn on Show Full Text to show the reading.';
    return { kicker: item.dayName || 'Reading', title: item.title, body: item.citation ?? '', foot: item.display ? foot : '', note: item.display ? note : 'The reading text is shown from the booth laptop.' };
  }
  if (item.kind === 'prayer') return { kicker: 'Prayer', title: item.title, body: '', foot: '', note: 'The prayer text is shown from the booth laptop in the plan’s language.' };
  return { kicker: item.category || 'Slide', title: item.title, body: item.text ?? '', foot: '', note: '' };
}
