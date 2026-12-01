export type CardBackgroundType = 'season' | 'preset' | 'image';

/** One background: a source and the dark scrim over it. */
export interface CardBackgroundChoice {
  type: CardBackgroundType;
  /** 'auto' for the season, a preset's id, or an `apcc-media://media/<id>` path. */
  value: string;
  /** 0.30 to 0.85. */
  overlayOpacity: number;
}

/** A reading slot's background, with any verse's own background by verse number. */
export interface CardBackground extends CardBackgroundChoice {
  perVerse?: Record<string, CardBackgroundChoice>;
}

export interface CardPreset {
  id: string;
  name: string;
  css: string;
}

/** What a surface draws: a CSS `background` value, a picture over it (or null), and the scrim's opacity. */
export interface ResolvedCardBackdrop {
  css: string;
  image: string | null;
  overlay: number;
}

export interface CardDay {
  season?: string;
  rank?: string;
}

export const CARD_BACKGROUND_TYPES: readonly CardBackgroundType[];
export const OVERLAY_MIN: number;
export const OVERLAY_MAX: number;
export const DEFAULT_OVERLAY: number;
export const MAX_VERSE_BACKGROUNDS: number;
export const CARD_PRESETS: readonly CardPreset[];
export const SEASON_BACKDROPS: Readonly<Record<string, string>>;
export const SEASON_KEYS: readonly string[];
export const AUTO_SEASON: string;

export function clampOverlay(value: unknown): number;
export function normalizeCardBackground(value: unknown): CardBackground | null;
export function sameCardBackground(a: unknown, b: unknown): boolean;
export function cardBackgroundForVerse(value: unknown, verse: number | null | undefined): CardBackgroundChoice | null;
export function setVerseBackground(value: unknown, verse: number, choice: unknown): CardBackground | null;
export function applyToAllVerses(value: unknown, choice: unknown): CardBackground | null;
export function seasonBackdropKey(day?: CardDay): string;
export function resolveCardBackdrop(value: unknown, day?: CardDay): ResolvedCardBackdrop | null;
export function pageVerses(pages: readonly string[], opts?: { kind?: 'verse' | 'part'; firstUnit?: number }): (number | null)[];
export function cardBackdropsForPages(value: unknown, pages: readonly string[], opts?: { kind?: 'verse' | 'part'; firstUnit?: number; day?: CardDay }): (ResolvedCardBackdrop | null)[] | undefined;
export function describeCardBackground(value: unknown): string;
