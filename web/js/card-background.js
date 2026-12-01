// The background behind a Holy Mass reading's card, and behind each verse slide when Show Full Text splits the reading.
//
// A reading slot may carry `cardBackground: { type, value, overlayOpacity, perVerse? }` beside its display choice (shared/reading-display.js):
//   season  the liturgical season's own backdrop, worked out from the plan's date (value 'auto')
//   preset  one of the built-in liturgical backdrops below (value = its id)
//   image   a picture from the laptop's Media Library (value = its `apcc-media://media/<id>` path)
// `overlayOpacity` (0.30–0.85) is the dark scrim laid over it, so the words stay readable on the projector and under the Lower 3rd.
// `perVerse` maps a verse number to its own background, which replaces the reading's for the slide that verse starts.
//
// No choice at all (null) draws nothing: the card keeps the plan's or the parish's background, as every plan made before this does. Every
// backdrop here is CSS gradients, so it works offline and ships no image.
//
// Self-contained (no imports) on purpose: web/js/card-background.js is a byte-for-byte copy, and server/test keeps the two equal.

export const CARD_BACKGROUND_TYPES = Object.freeze(['season', 'preset', 'image']);

/** The scrim's range and the one a new choice starts with. */
export const OVERLAY_MIN = 0.3;
export const OVERLAY_MAX = 0.85;
export const DEFAULT_OVERLAY = 0.45;

/** The most verses that may carry a background of their own. No reading comes close; it only bounds a damaged value. */
export const MAX_VERSE_BACKGROUNDS = 200;
const MAX_VERSE = 999;

/** The built-in liturgical backdrops, in the order the picker offers them. */
export const CARD_PRESETS = Object.freeze([
  {
    id: 'sanctuary-gold',
    name: 'Sanctuary Gold',
    css: 'radial-gradient(ellipse 70% 55% at 50% 18%, rgba(236,201,138,0.55), transparent 70%), linear-gradient(165deg, #3a2a10 0%, #6b4d1c 45%, #241806 100%)',
  },
  {
    id: 'cathedral-stone',
    name: 'Cathedral Stone',
    css: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.05) 0 1px, transparent 1px 64px), repeating-linear-gradient(90deg, rgba(0,0,0,0.18) 0 1px, transparent 1px 128px), linear-gradient(170deg, #4a4a4e 0%, #303034 55%, #1e1e22 100%)',
  },
  {
    id: 'warm-parchment',
    name: 'Warm Parchment',
    css: 'radial-gradient(ellipse 90% 70% at 50% 45%, rgba(214,180,120,0.45), transparent 75%), linear-gradient(160deg, #6e5530 0%, #8a6c3e 50%, #4b391d 100%)',
  },
  {
    id: 'soft-sanctuary-light',
    name: 'Soft Sanctuary Light',
    css: 'radial-gradient(ellipse 45% 70% at 50% -5%, rgba(255,244,214,0.7), transparent 72%), linear-gradient(180deg, #4b4a5e 0%, #2b2a3a 60%, #18171f 100%)',
  },
  {
    id: 'deep-obsidian',
    name: 'Deep Obsidian',
    css: 'radial-gradient(ellipse 80% 60% at 50% 50%, rgba(60,66,82,0.55), transparent 75%), linear-gradient(160deg, #0d0e12 0%, #16181f 55%, #050507 100%)',
  },
]);

/** The backdrop each season (and a solemnity, whatever its season) wears under Auto Season Theme. Muted, so white words read on all of them. */
export const SEASON_BACKDROPS = Object.freeze({
  advent: 'radial-gradient(ellipse 70% 55% at 50% 15%, rgba(140,104,210,0.40), transparent 70%), linear-gradient(165deg, #241640 0%, #33205a 50%, #140c24 100%)',
  christmas: 'radial-gradient(ellipse 70% 55% at 50% 15%, rgba(250,232,180,0.45), transparent 70%), linear-gradient(165deg, #3c3220 0%, #5c4a26 50%, #221b0e 100%)',
  'ordinary-time': 'radial-gradient(ellipse 70% 55% at 50% 15%, rgba(120,180,120,0.35), transparent 70%), linear-gradient(165deg, #12301c 0%, #1d4a2b 50%, #0a1c10 100%)',
  lent: 'radial-gradient(ellipse 70% 55% at 50% 15%, rgba(130,96,150,0.30), transparent 70%), linear-gradient(165deg, #2a1c30 0%, #3a2742 50%, #160e1a 100%)',
  'holy-week': 'radial-gradient(ellipse 70% 55% at 50% 15%, rgba(190,70,70,0.35), transparent 70%), linear-gradient(165deg, #33121a 0%, #4c1a24 50%, #1a080c 100%)',
  easter: 'radial-gradient(ellipse 70% 60% at 50% 12%, rgba(255,246,214,0.55), transparent 70%), linear-gradient(165deg, #4a4232 0%, #6c5e3c 50%, #2a2416 100%)',
  pentecost: 'radial-gradient(ellipse 70% 55% at 50% 85%, rgba(232,110,60,0.45), transparent 70%), linear-gradient(165deg, #3a1210 0%, #5c1c16 50%, #1e0806 100%)',
  solemnity: 'radial-gradient(ellipse 75% 60% at 50% 10%, rgba(255,226,150,0.55), transparent 70%), linear-gradient(165deg, #3e3014 0%, #6a5222 48%, #241a08 100%)',
});

export const SEASON_KEYS = Object.freeze(Object.keys(SEASON_BACKDROPS));

/** The value a season choice carries: the season itself is worked out from the plan's date, never stored. */
export const AUTO_SEASON = 'auto';

const IMAGE_PATH = /^apcc-media:\/\/media\/\d{1,12}$/;
const presetOf = (id) => CARD_PRESETS.find((p) => p.id === id) ?? null;

/** A scrim opacity fitted to 0.30–0.85, in hundredths. Anything unreadable is the default. */
export function clampOverlay(value) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_OVERLAY;
  return Math.round(Math.min(OVERLAY_MAX, Math.max(OVERLAY_MIN, n)) * 100) / 100;
}

/** One background without its verses: `{ type, value, overlayOpacity }`, or null when its source is unknown or unreadable. */
function normalizeOne(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const overlayOpacity = clampOverlay(value.overlayOpacity);
  switch (value.type) {
    case 'season':
      return { type: 'season', value: AUTO_SEASON, overlayOpacity };
    case 'preset':
      return presetOf(value.value) ? { type: 'preset', value: value.value, overlayOpacity } : null;
    case 'image':
      return typeof value.value === 'string' && IMAGE_PATH.test(value.value) ? { type: 'image', value: value.value, overlayOpacity } : null;
    default:
      return null;
  }
}

const isVerseKey = (key) => /^\d{1,3}$/.test(key) && Number(key) >= 1 && Number(key) <= MAX_VERSE;

/** The verses' own backgrounds, tidied: whole verse numbers, readable backgrounds, in verse order. Null when none is left. */
function normalizePerVerse(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
  const keys = Object.keys(map).filter(isVerseKey).sort((a, b) => Number(a) - Number(b));
  const out = {};
  let count = 0;
  for (const key of keys) {
    if (count >= MAX_VERSE_BACKGROUNDS) break;
    const one = normalizeOne(map[key]);
    if (!one) continue;
    out[String(Number(key))] = one;
    count += 1;
  }
  return count > 0 ? out : null;
}

/**
 * A card background as it is kept: `{ type, value, overlayOpacity, perVerse? }`, or null for no choice (the plan's own background). A choice
 * whose source cannot be read is no choice; a verse whose background cannot be read is dropped.
 */
export function normalizeCardBackground(value) {
  const base = normalizeOne(value);
  if (!base) return null;
  const perVerse = normalizePerVerse(value.perVerse);
  return perVerse ? { ...base, perVerse } : base;
}

/** Whether two card backgrounds are the same once tidied. */
export const sameCardBackground = (a, b) => JSON.stringify(normalizeCardBackground(a)) === JSON.stringify(normalizeCardBackground(b));

/** The background a reading's slide shows when that slide starts `verse`: the verse's own, else the reading's. Null for no choice. */
export function cardBackgroundForVerse(value, verse) {
  const bg = normalizeCardBackground(value);
  if (!bg) return null;
  const own = verse != null ? bg.perVerse?.[String(verse)] : undefined;
  if (own) return own;
  const { perVerse: _verses, ...base } = bg;
  return base;
}

/**
 * The reading's background with `verse` given its own `choice` ("Apply to this verse"). A null choice takes the verse's own away, so it
 * follows the reading again. A reading with no background yet gets the season's under its other verses, so the one verse can differ.
 */
export function setVerseBackground(value, verse, choice) {
  const bg = normalizeCardBackground(value);
  const key = String(verse);
  if (!isVerseKey(key)) return bg;
  const one = normalizeOne(choice);
  const base = bg ?? (one ? { type: 'season', value: AUTO_SEASON, overlayOpacity: DEFAULT_OVERLAY } : null);
  if (!base) return null;
  const perVerse = { ...(base.perVerse ?? {}) };
  if (one) perVerse[key] = one;
  else delete perVerse[key];
  const { perVerse: _old, ...rest } = base;
  return normalizeCardBackground(Object.keys(perVerse).length ? { ...rest, perVerse } : rest);
}

/** "Apply to all verses in reading": the reading takes `choice`, and every verse's own background is cleared. Null clears the lot. */
export function applyToAllVerses(_value, choice) {
  return normalizeOne(choice);
}

/** The season key the Auto Season Theme uses for a day: a solemnity's own, else its season's (as shared/liturgical-season.js names it). */
export function seasonBackdropKey({ season, rank } = {}) {
  if (rank === 'solemnity') return 'solemnity';
  return SEASON_KEYS.includes(season) ? season : 'ordinary-time';
}

/**
 * What a surface draws for one background: `{ css, image, overlay }`. `css` is a CSS `background` value (the season's backdrop sits under a
 * picture, so a picture that is missing on this computer still leaves a clean backdrop); `image` is the picture's path or null; `overlay` the
 * scrim's opacity. Null for no choice.
 */
export function resolveCardBackdrop(value, day = {}) {
  const bg = normalizeOne(value);
  if (!bg) return null;
  const seasonCss = SEASON_BACKDROPS[seasonBackdropKey(day)];
  if (bg.type === 'preset') return { css: presetOf(bg.value).css, image: null, overlay: bg.overlayOpacity };
  if (bg.type === 'image') return { css: seasonCss, image: bg.value, overlay: bg.overlayOpacity };
  return { css: seasonCss, image: null, overlay: bg.overlayOpacity };
}

// A verse line starts with its number ("14 ", "14a "), the space perhaps a no-break space bound by the pagination.
const VERSE_LINE = /^\s*(\d{1,3})[a-z]?[ \t ]+(?=\S)/;

/**
 * The verse each slide of a reading starts: the number on its first line, or, when the slide carries on a verse from the slide before, that
 * verse. For a reading cut by stanza or paragraph (`kind` 'part'), slide i is unit `firstUnit + i`. Null for a slide before any verse.
 */
export function pageVerses(pages, { kind = 'verse', firstUnit = 1 } = {}) {
  const list = Array.isArray(pages) ? pages : [];
  if (kind === 'part') return list.map((_, i) => firstUnit + i);
  let carried = null;
  return list.map((page) => {
    const lines = String(page ?? '').split('\n').filter((line) => line.trim() !== '');
    const numbers = lines.map((line) => VERSE_LINE.exec(line)).filter(Boolean).map((m) => Number(m[1]));
    const startsOwn = lines.length > 0 && VERSE_LINE.test(lines[0]);
    const verse = startsOwn ? numbers[0] : carried ?? numbers[0] ?? null;
    if (numbers.length) carried = numbers[numbers.length - 1];
    return verse;
  });
}

/**
 * The backdrop of every slide of a reading, in slide order, for a frame to carry: undefined when the reading has no background choice (the
 * slides keep the plan's look).
 */
export function cardBackdropsForPages(value, pages, { kind = 'verse', firstUnit = 1, day = {} } = {}) {
  const bg = normalizeCardBackground(value);
  if (!bg) return undefined;
  return pageVerses(pages, { kind, firstUnit }).map((verse) => resolveCardBackdrop(cardBackgroundForVerse(bg, verse), day));
}

/** The plain words of a choice, for the picker's summary and screen readers: "Sanctuary Gold · 45% dim". */
export function describeCardBackground(value) {
  const bg = normalizeOne(value);
  if (!bg) return '';
  const source = bg.type === 'preset' ? presetOf(bg.value).name : bg.type === 'image' ? 'Custom image' : 'Auto season theme';
  return `${source} · ${Math.round(bg.overlayOpacity * 100)}% dim`;
}
