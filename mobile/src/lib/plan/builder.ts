// The Plan Builder's rules. Every edit goes through the web planner's own model (web/js/plan-model.js and praise-lineup.js, imported in place):
// a plan's items are read into the editor state with the FULL row list, changed there, and written back with the same full row list, so
// readings, spoken parts, Content Hub entries and items the phone does not show are kept exactly as they were. The phone only filters what it
// displays, never what it saves.
import {
  describeEntries,
  itemsWithSong,
  massFromItems,
  massRows,
  massToItems,
  praiseFromItems,
  praiseSegmentsFor,
  praiseToItems,
  slotEntries,
  songSteps,
  withEntry,
  withEntryMoved,
  withoutEntry,
  type EditorRow,
  type EditorState,
  type Entry,
} from '@apccmma/web/plan-model.js';
import { buildSegment, groupTitle, withSegmentAdded, withSegmentDropped, withSegmentMoved } from '@apccmma/web/praise-lineup.js';
import { MASS_PLAN, PRAISE_PLAN } from '@apccmma/web/sample-data.js';
import type { PlanItem, ServerPlan, WireSong } from '../api/types';
import { codeBadge, languageCodeOf } from '../songs';
import { seasonChipOf } from './list';
import type { LanguageCode } from '@/theme/tokens';

/** The templates the web planner reads plans with: the Holy Mass rows, and the earlier P&W editor's layout for plans it laid out. */
export const TEMPLATES = { mass: MASS_PLAN, praise: PRAISE_PLAN };

export const isSession = (plan: Pick<ServerPlan, 'kind'>): boolean => plan.kind === 'pw';

const idOf = (row: EditorRow): string => row.id ?? String(row.n);

/** Every row of the plan's editor, in order. Holy Mass: the 28 slots and the other steps. P&W: the plan's own segments, in its order. */
export function rowsOf(plan: ServerPlan): EditorRow[] {
  return isSession(plan) ? praiseSegmentsFor(plan.items, PRAISE_PLAN) : massRows(MASS_PLAN);
}

function stateOf(plan: ServerPlan, rows: readonly EditorRow[]): EditorState {
  return isSession(plan) ? praiseFromItems(plan.items, rows) : massFromItems(plan.items, rows);
}

function itemsOf(plan: ServerPlan, rows: readonly EditorRow[], state: EditorState): PlanItem[] {
  const full = { ...state, contentHubItems: plan.contentHubItems ?? [] };
  return isSession(plan) ? praiseToItems(full, rows) : massToItems(full, rows);
}

// ---- What the builder shows ----

/** Short slot names for the phone, by Holy Mass slot number (shared/mass-slots.js numbers never change). Anything else keeps its full name. */
const SHORT_SLOT: Record<number, string> = {
  1: 'Entrance',
  3: 'Kyrie',
  18: 'Gloria',
  4: 'Psalm',
  5: 'Alleluia',
  7: 'Offertory',
  9: 'Sanctus',
  10: 'Memorial Acclamation',
  11: 'Great Amen',
  12: 'Our Father',
  14: 'Agnus Dei',
  16: 'Communion',
  17: 'Recessional',
};

export const stepLabel = (row: EditorRow): string => (row.slot ? SHORT_SLOT[row.slot] ?? row.name : row.name);

export interface BuilderCard {
  /** Stable React key. */
  cardId: string;
  stepId: string;
  label: string;
  /** 'song' rows take songs from the picker; other rows are shown as they are (readings, prayers, notes). */
  stepKind: string;
  /** The entry's index within its step, or null for an empty step or a P&W segment card. */
  entryIndex: number | null;
  title: string;
  songId: string | null;
  code: string | null;
  language: LanguageCode | null;
  empty: boolean;
  /** A P&W segment group (Opening, Praise & Worship …), for the session flow chips. */
  group: string;
  /** Extra lines for a P&W segment holding several songs. */
  more: string[];
  /** The songs on this card with their index in the step, for Replace / Remove. Readings, prayers and notes are not listed. */
  songEntries: { index: number; title: string; songId: string }[];
}

const songEntriesOf = (described: readonly { index: number; title: string; songId: string | null }[]) =>
  described.flatMap((d) => (d.songId ? [{ index: d.index, title: d.title, songId: d.songId }] : []));

function songBits(songs: readonly WireSong[], songId: string | null): Pick<BuilderCard, 'code' | 'language'> {
  const song = songId ? songs.find((s) => s.id === songId) : undefined;
  return { code: song ? codeBadge(song) : null, language: song ? languageCodeOf(song.language) : null };
}

/**
 * The cards the Plan Builder shows.
 * Holy Mass: one card per song in a song slot, a dashed "+ Add" card for each empty song slot, and a card for anything else the plan holds
 * (a reading, a prayer, a note) so nothing the plan has is hidden. Empty non-song steps are not shown.
 * P&W session: one card per segment, in the session's own order.
 */
export function builderCards(plan: ServerPlan, songs: readonly WireSong[]): BuilderCard[] {
  const rows = rowsOf(plan);
  const state = stateOf(plan, rows);
  const cards: BuilderCard[] = [];
  for (const row of rows) {
    const stepId = idOf(row);
    const described = describeEntries(state.segments[stepId], songs, plan.contentHubItems ?? []);
    const base = { stepId, label: stepLabel(row), stepKind: row.kind, group: row.group };
    if (isSession(plan)) {
      const first = described[0];
      cards.push({
        ...base,
        cardId: `seg:${stepId}`,
        entryIndex: null,
        title: first?.title || (row.kind === 'song' ? '' : row.emptyLabel ?? row.name),
        songId: first?.songId ?? null,
        ...songBits(songs, first?.songId ?? null),
        empty: described.length === 0,
        more: described.slice(1).map((d) => d.title),
        songEntries: songEntriesOf(described),
      });
      continue;
    }
    if (described.length === 0) {
      if (row.kind === 'song') {
        cards.push({ ...base, cardId: `empty:${stepId}`, entryIndex: null, title: '', songId: null, code: null, language: null, empty: true, more: [], songEntries: [] });
      }
      continue;
    }
    for (const entry of described) {
      cards.push({
        ...base,
        cardId: `entry:${stepId}:${entry.index}`,
        entryIndex: entry.index,
        title: entry.title,
        songId: entry.songId,
        ...songBits(songs, entry.songId),
        empty: false,
        more: [],
        songEntries: songEntriesOf([entry]),
      });
    }
  }
  return cards;
}

/** The session's flow as chips: its sections in order (Opening › Praise & Worship › Word & Offering). */
export function sessionFlow(plan: ServerPlan): string[] {
  const groups: string[] = [];
  for (const row of rowsOf(plan)) if (!groups.includes(row.group)) groups.push(row.group);
  return groups.map(groupTitle);
}

/** How many songs a plan holds. */
export const songCountOf = (plan: Pick<ServerPlan, 'items'>): number => plan.items.filter((item) => item.kind === 'song' && item.songId).length;

const GLORIA_SLOT = 18;

/**
 * How many of a Holy Mass plan's song slots are filled: the same slots the Plan Builder shows as cards or "+ Add". A slot with several songs
 * counts once. Null for a plan with nothing in a Mass slot (a P&W session, an empty plan, or items that name no slot): there is no
 * progress to show, only how many songs it has.
 *
 * The Gloria is not sung in Advent or Lent (Holy Week included), so an empty Gloria is not counted there: 12 slots, not 13. Once it has a
 * song it counts as usual, for the solemnities and feasts in those seasons that do sing it.
 */
export function songSlotProgress(plan: ServerPlan): { filled: number; total: number } | null {
  if (isSession(plan)) return null;
  const rows = rowsOf(plan);
  const state = stateOf(plan, rows);
  if (!rows.some((row) => row.slot && state.meta?.[idOf(row)])) return null;
  const season = seasonChipOf(plan.date);
  const noGloria = season === 'advent' || season === 'lent';
  const songSlots = rows.filter((row) => {
    if (!row.slot || row.kind !== 'song') return false;
    return !(noGloria && row.slot === GLORIA_SLOT) || slotEntries(state.segments[idOf(row)]).some((entry) => entry.songId);
  });
  return { filled: songSlots.filter((row) => slotEntries(state.segments[idOf(row)]).length > 0).length, total: songSlots.length };
}

/** How many steps a session has (its segments). */
export const stepCountOf = (plan: ServerPlan): number => rowsOf(plan).length;

// ---- Song steps (the Add to plan sheet and "+ Add") ----

export interface StepChoice {
  id: string;
  label: string;
  filled: number;
  hasSong: boolean;
  matches: boolean;
}

/** The steps of a plan that can take a song (web plan-model songSteps), each marked if it already holds it or is the song's own category. */
export function songStepChoices(plan: ServerPlan, songId: string, category = ''): StepChoice[] {
  return songSteps(plan, TEMPLATES, songId, category).map((step) => ({
    id: step.id,
    label: stepLabel(step.row),
    filled: step.filled,
    hasSong: step.hasSong,
    matches: step.matches,
  }));
}

/** The step to offer first: the song's own category, then an empty step, then any step without this song. */
export function defaultStep(choices: readonly StepChoice[]): StepChoice | null {
  const open = choices.filter((c) => !c.hasSong);
  return open.find((c) => c.matches) ?? open.find((c) => c.filled === 0) ?? open[0] ?? null;
}

// ---- Edits. Each returns the plan's new items, or null when the edit does not apply. ----

/** One more song at the end of a step, built exactly as the web's Songs page "Add to plan" builds it. Null if the step already holds it. */
export function addSong(plan: ServerPlan, stepId: string, songId: string): PlanItem[] | null {
  return itemsWithSong(plan, TEMPLATES, stepId, songId);
}

/** The plan without the entry at `index` of a step. */
export function removeEntry(plan: ServerPlan, stepId: string, index: number): PlanItem[] {
  const rows = rowsOf(plan);
  const state = stateOf(plan, rows);
  return itemsOf(plan, rows, { ...state, segments: withoutEntry(state.segments, stepId, index) });
}

/**
 * A Holy Mass song moved by drag: within its own step it changes place; dropped on another song slot it moves there (end of that slot).
 * Holy Mass slots themselves keep their liturgical order: dragging never moves Kyrie above Entrance.
 */
export function moveEntry(plan: ServerPlan, fromStep: string, fromIndex: number, toStep: string, toIndex?: number): PlanItem[] | null {
  const rows = rowsOf(plan);
  const target = rows.find((row) => idOf(row) === toStep);
  if (!target || target.kind !== 'song') return null;
  const state = stateOf(plan, rows);
  const fromEntries = slotEntries(state.segments[fromStep]);
  const moving = fromEntries[fromIndex];
  if (!moving) return null;
  if (fromStep === toStep) {
    const to = toIndex ?? fromEntries.length - 1;
    if (to === fromIndex) return null;
    return itemsOf(plan, rows, { ...state, segments: withEntryMoved(state.segments, fromStep, fromIndex, to) });
  }
  if (moving.songId && slotEntries(state.segments[toStep]).some((e) => e.songId === moving.songId)) return null;
  // The moved entry gets a key from its new step, so its key never names the slot it left.
  const { key: _oldKey, ...rest } = moving as Entry;
  const without = withoutEntry(state.segments, fromStep, fromIndex);
  return itemsOf(plan, rows, { ...state, segments: withEntry(without, toStep, rest) });
}

/** A P&W session's segment dropped before (or after) another, as the web lineup editor does it. */
export function moveSegment(plan: ServerPlan, segmentId: string, targetId: string, after: boolean): PlanItem[] | null {
  if (!isSession(plan) || segmentId === targetId) return null;
  const rows = rowsOf(plan);
  const state = stateOf(plan, rows);
  return itemsOf(plan, withSegmentDropped(rows, segmentId, targetId, after), state);
}

/** A P&W segment one place up or down: the accessible alternative to dragging. */
export function nudgeSegment(plan: ServerPlan, segmentId: string, delta: -1 | 1): PlanItem[] | null {
  if (!isSession(plan)) return null;
  const rows = rowsOf(plan);
  const moved = withSegmentMoved(rows, segmentId, delta);
  if (moved === rows) return null;
  return itemsOf(plan, moved, stateOf(plan, rows));
}

// ---- What a drag or a Move up / Move down means, card by card ----

export type MoveResult = { items: PlanItem[]; error?: undefined } | { error: string; items?: undefined };

const NOT_A_SONG_STEP = 'Songs go in song steps. The Holy Mass order itself stays as it is.';
const ALREADY_THERE = 'That step already has this song.';

/** True when the card can be picked up: a song in a Holy Mass song step, or any segment of a P&W session. */
export const isDraggable = (plan: ServerPlan, card: BuilderCard): boolean =>
  isSession(plan) || (card.stepKind === 'song' && card.entryIndex !== null);

/**
 * A card dragged from position `from` and dropped at position `to` of the card list.
 * P&W: the segment moves there. Holy Mass: the song moves to the step it was dropped on (or changes place within its own step).
 */
export function dropCard(plan: ServerPlan, cards: readonly BuilderCard[], from: number, to: number): MoveResult | null {
  const source = cards[from];
  const target = cards[to];
  if (!source || !target || from === to) return null;
  if (isSession(plan)) {
    const items = moveSegment(plan, source.stepId, target.stepId, to > from);
    return items ? { items } : null;
  }
  if (source.entryIndex === null) return null;
  if (target.stepKind !== 'song') return { error: NOT_A_SONG_STEP };
  const sameStep = target.stepId === source.stepId;
  const items = moveEntry(plan, source.stepId, source.entryIndex, target.stepId, sameStep ? target.entryIndex ?? undefined : undefined);
  if (items) return { items };
  return sameStep ? null : { error: ALREADY_THERE };
}

/** The song step a Holy Mass song would move into with Move up / Move down, when it is at the edge of its own step. */
function neighbourSongStep(cards: readonly BuilderCard[], index: number, delta: -1 | 1): string | null {
  const source = cards[index];
  if (!source) return null;
  for (let i = index + delta; i >= 0 && i < cards.length; i += delta) {
    const card = cards[i];
    if (card && card.stepKind === 'song' && card.stepId !== source.stepId) return card.stepId;
  }
  return null;
}

/** Move up / Move down (the accessible alternative to dragging): within the step first, then into the next song step. */
export function nudgeCard(plan: ServerPlan, cards: readonly BuilderCard[], index: number, delta: -1 | 1): MoveResult | null {
  const source = cards[index];
  if (!source) return null;
  if (isSession(plan)) {
    const items = nudgeSegment(plan, source.stepId, delta);
    return items ? { items } : null;
  }
  if (source.entryIndex === null) return null;
  const neighbour = cards[index + delta];
  if (neighbour && neighbour.stepId === source.stepId && neighbour.entryIndex !== null) {
    const items = moveEntry(plan, source.stepId, source.entryIndex, source.stepId, neighbour.entryIndex);
    return items ? { items } : null;
  }
  const step = neighbourSongStep(cards, index, delta);
  if (!step) return null;
  const items = moveEntry(plan, source.stepId, source.entryIndex, step);
  return items ? { items } : { error: ALREADY_THERE };
}

/** Whether Move up / Move down is offered for a card. */
export function canNudgeCard(plan: ServerPlan, cards: readonly BuilderCard[], index: number, delta: -1 | 1): boolean {
  const source = cards[index];
  if (!source) return false;
  if (isSession(plan)) return index + delta >= 0 && index + delta < cards.length;
  if (source.entryIndex === null) return false;
  const neighbour = cards[index + delta];
  if (neighbour && neighbour.stepId === source.stepId) return true;
  return neighbourSongStep(cards, index, delta) !== null;
}

/** "Replace song": the entry swapped for another song, in the same place of its step. */
export function replaceEntry(plan: ServerPlan, stepId: string, index: number, songId: string): MoveResult {
  const rows = rowsOf(plan);
  const state = stateOf(plan, rows);
  const entries = slotEntries(state.segments[stepId]);
  const old = entries[index];
  if (!old) return { error: 'That song is no longer in the plan.' };
  if (old.songId === songId) return { items: plan.items };
  if (entries.some((e, i) => i !== index && e.songId === songId)) return { error: ALREADY_THERE };
  const removed: ServerPlan = { ...plan, items: removeEntry(plan, stepId, index) };
  const added = addSong(removed, stepId, songId);
  if (!added) return { error: ALREADY_THERE };
  // The new song went in at the end of the step; put it back where the old one was.
  const last = entries.length - 1;
  if (index === last) return { items: added };
  const back = moveEntry({ ...plan, items: added }, stepId, last, stepId, index);
  return { items: back ?? added };
}

/** The category a step asks for, as a song-list chip label, so the picker can offer it first. */
export function stepCategory(plan: ServerPlan, stepId: string): string {
  const row = rowsOf(plan).find((r) => idOf(r) === stepId);
  return row ? stepLabel(row) : '';
}

/**
 * A new song segment at the end of the Praise & Worship section ("+ Step"). Returns { items } or { error } in plain words. The segment is
 * given its minutes so the web model keeps it even while it is empty.
 */
export function addSegment(plan: ServerPlan, name: string): { items: PlanItem[]; error?: undefined } | { error: string; items?: undefined } {
  if (!isSession(plan)) return { error: 'Only a Praise & Worship session has steps to add.' };
  const rows = rowsOf(plan);
  const built = buildSegment({ name, type: 'song', group: 'praise' }, rows, plan.items.map((item) => item.key));
  if (built.error !== undefined) return { error: built.error };
  const state = stateOf(plan, rows);
  const segments = { ...state.segments, [built.seg.id ?? '']: { minutes: built.seg.defaultMinutes } };
  return { items: itemsOf(plan, withSegmentAdded(rows, built.seg), { ...state, segments }) };
}
