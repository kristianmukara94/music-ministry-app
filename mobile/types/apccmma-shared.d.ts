// Types for the plain-JS modules the app imports in place from ../shared and ../web/js (see metro.config.js and jest.config.js). Only the
// exports the app uses are declared. The shapes follow the JSDoc in those files; if one of them changes its exports, `npm run typecheck`
// and the jest suite (which runs the real files) catch it.

declare module '@apccmma/shared/song-title.js' {
  export type TitleProblem = 'empty' | 'number' | 'chord' | 'cue';
  export function isChordLine(text: unknown): boolean;
  export function isNumberOnly(text: unknown): boolean;
  export function titleProblem(title: unknown): TitleProblem | null;
  export function splitSongbookNumber(raw: unknown): { title: string; code: string };
  export function tidyTitle(raw: unknown): string;
  export function titleSortKey(title: unknown): string;
}

declare module '@apccmma/web/song-list.js' {
  import type { WireSong } from '@/lib/api/types';
  export const LANGUAGES: readonly string[];
  export function hymnalBadge(code: unknown): string | null;
  export function languageBadge(language: string): { code: string; tone: string } | null;
  export function categoriesOf(songs: readonly WireSong[]): string[];
  export function filterSongs<T extends WireSong>(
    songs: readonly T[],
    filters?: { q?: string; scope?: string; language?: string; category?: string },
  ): T[];
  export function sortSongs<T extends WireSong>(songs: readonly T[], order?: string, usedIn?: (song: T) => number): T[];
  export function displayTitle(title: string): string;
  export function hasTitleProblem(title: string): boolean;
}

declare module '@apccmma/shared/lineup-templates.js' {
  export interface PickerCategory {
    id: string;
    label: string;
    names: readonly string[];
  }
  export const PICKER_CATEGORIES: { mass: readonly PickerCategory[]; praise_worship: readonly PickerCategory[] };
  export const PW_LINEUP: {
    name: string;
    groups: readonly { key: string; name: string }[];
    segments: readonly { key: string; group: string; name: string; type: string; minutes: number }[];
  };
  export function pickerCategoryForName(serviceType: string, name: string): string | null;
}

declare module '@apccmma/web/sample-data.js' {
  export const MASS_PLAN: unknown;
  export const PRAISE_PLAN: unknown;
}

declare module '@apccmma/web/plan-model.js' {
  import type { PlanItem, ServerPlan, WireSong } from '@/lib/api/types';

  /** One row (step) of an editor: a Holy Mass slot or another step, or a Praise & Worship segment. */
  export interface EditorRow {
    id?: string;
    n: number;
    slot?: number | null;
    massSlotId?: string;
    name: string;
    kind: string;
    category?: string;
    pickerCategory?: string;
    group: string;
    optional?: boolean;
    sundayOnly?: boolean;
    hint?: string;
    defaultMinutes?: number;
    defaultText?: string;
    emptyLabel?: string;
    custom?: boolean;
    maxSongs?: number;
  }

  export interface Entry {
    key?: string;
    songId?: string;
    text?: string;
    keyTransposed?: string;
    contentType?: string;
    contentHubId?: string;
    title?: string;
    durationMinutes?: number;
    note?: string;
    kind?: string;
  }

  export interface Segment extends Entry {
    minutes?: number;
    more?: Entry[];
  }

  export interface EditorState {
    segments: Record<string, Segment>;
    notes: Record<string, string>;
    extra: PlanItem[];
    meta?: Record<string, { key: string; kind: string; slot?: number }>;
    present?: Set<string>;
    contentHubItems?: unknown[];
  }

  export interface DescribedEntry {
    index: number;
    songId: string | null;
    contentHubId: string | null;
    title: string;
    source: 'list' | 'hub' | 'text';
    originalKey: string;
    keyTransposed: string;
    key: string;
    contentType: string;
    badge: string;
  }

  export interface SongStep {
    id: string;
    row: EditorRow;
    filled: number;
    hasSong: boolean;
    matches: boolean;
  }

  export interface Templates {
    mass: unknown;
    praise: unknown;
  }

  export interface SavePayload {
    id: string;
    baseUpdatedAt: string;
    items: PlanItem[];
    name?: string;
    language?: string;
    massTime?: string | null;
    massLanguage?: string | null;
    contentHubItems?: unknown[];
    appearance?: unknown;
  }

  export interface CreateBody {
    id: string;
    name: string;
    date: string;
    kind: 'mass' | 'pw';
    items: PlanItem[];
    contentHubItems?: unknown[];
    appearance?: unknown;
    language?: string;
    massTime?: string;
    massLanguage?: string;
  }

  export function massRows(template: unknown): EditorRow[];
  export function massFromItems(items: readonly PlanItem[], rows: readonly EditorRow[]): EditorState;
  export function massToItems(state: EditorState, rows: readonly EditorRow[]): PlanItem[];
  export function praiseSegmentsFor(items: readonly PlanItem[], legacy: unknown): EditorRow[];
  export function praiseFromItems(items: readonly PlanItem[], segs: readonly EditorRow[]): EditorState;
  export function praiseToItems(state: EditorState, segs: readonly EditorRow[]): PlanItem[];
  export function slotEntries(segment: Segment | undefined): Entry[];
  export function withEntry(segments: Record<string, Segment>, id: string, entry: Entry): Record<string, Segment>;
  export function withoutEntry(segments: Record<string, Segment>, id: string, index: number): Record<string, Segment>;
  export function withEntryMoved(segments: Record<string, Segment>, id: string, from: number, to: number): Record<string, Segment>;
  export function describeEntries(segment: Segment | undefined, songs: readonly WireSong[], hubItems?: unknown[]): DescribedEntry[];
  export function songSteps(plan: ServerPlan, templates: Templates, songId: string, category?: string): SongStep[];
  export function defaultSongStep(steps: readonly SongStep[]): SongStep | null;
  export function itemsWithSong(plan: ServerPlan, templates: Templates, stepId: string, songId: string): PlanItem[] | null;
  export function withOrders(items: readonly PlanItem[]): PlanItem[];
  export function savePayload(plan: ServerPlan, items: PlanItem[], details?: { name?: string }): SavePayload;
  export function duplicateRequest(plan: ServerPlan, id: string): CreateBody;
  export function copyName(name: string): string;
  export function checkNewPlan(input: { name?: string; date?: string; kind?: string }): string | null;
  export function suggestPlanName(input: { kind?: string; date?: string; dayName?: string }): string;
  export function newPlanRequest(
    input: { name: string; date: string; kind: 'mass' | 'pw'; language?: string; massTime?: string; massLanguage?: string; appearance?: unknown },
    id: string,
  ): CreateBody;
  export function localDate(now?: Date): string;
  export function dateShortcut(which: 'today' | 'saturday' | 'sunday', now?: Date): string;
  export function canCreatePlans(role: string): boolean;
  export function titleOf(songs: readonly WireSong[], songId: string): string;
}

declare module '@apccmma/web/praise-lineup.js' {
  import type { EditorRow } from '@apccmma/web/plan-model.js';
  export const DEFAULT_SEGMENT_MINUTES: number;
  export const MAX_SEGMENT_NAME: number;
  export function groupTitle(key: string): string;
  export function normalised(segs: readonly EditorRow[]): EditorRow[];
  export function withSegmentMoved(segs: readonly EditorRow[], id: string, delta: -1 | 1): EditorRow[];
  export function withSegmentDropped(segs: readonly EditorRow[], id: string, targetId: string, after?: boolean): EditorRow[];
  export function withSegmentAdded(segs: readonly EditorRow[], seg: EditorRow): EditorRow[];
  export function buildSegment(
    input: { name?: string; type?: 'prayer' | 'song' | 'scripture'; group?: string; minutes?: number },
    segs?: readonly EditorRow[],
    extraKeys?: readonly string[],
  ): { seg: EditorRow; error?: undefined } | { error: string; seg?: undefined };
}

declare module '@apccmma/web/liturgical-season.js' {
  export type Season = 'advent' | 'christmas' | 'ordinary-time' | 'lent' | 'holy-week' | 'easter' | 'pentecost';
  export const SEASONS: readonly Season[];
  export function seasonOf(date?: Date): Season;
}

declare module '@apccmma/web/password-rules.js' {
  export const MIN_NEW_PASSWORD_LENGTH: number;
  export function passwordFormState(input: { currentPassword: string; newPassword: string; confirmPassword: string }): {
    checks: { length: boolean; numberOrSymbol: boolean };
    strength: 0 | 1 | 2 | 3;
    mismatch: boolean;
    canSubmit: boolean;
  };
}

declare module '@apccmma/web/mass-slots.js' {
  export interface WebMassSlot {
    id: string;
    number: number;
    position: number;
    name: string;
    kind: string;
    group: string;
    category?: string;
  }
  export const MASS_SLOTS: readonly WebMassSlot[];
  export function slotOfNumber(n: unknown): WebMassSlot | null;
}
