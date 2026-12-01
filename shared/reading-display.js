// How a Holy Mass reading slot is shown: its Scripture reference only (the readings' default), its reference and response line (the
// Responsorial Psalm's default), or its full text, all of it or a range of its verses.
//
// A reading slot (First Reading, Responsorial Psalm, Second Reading, Gospel) keeps `{ displayMode, verseRange? }`. A plan saved before this
// has neither, and reads as its reading's default: 'response' for the psalm, 'reference' for the others. The words themselves never live here: they stay in the laptop's Lectionary, and this module only
// decides which of them go on the screen, so nothing here quotes or ships a reading.
//
// A slot may also carry a `cardBackground` (shared/card-background.js): what is drawn behind its card or its verse slides. It rides in the same
// stored and sent forms as the display choice, and its absence is the plan's own background.
//
// Imports only its sibling card-background.js on purpose: web/js/reading-display.js and web/js/card-background.js are byte-for-byte copies,
// and server/test keeps them equal.
import { normalizeCardBackground, sameCardBackground } from './card-background.js';

/** The reading slots that take a display choice. The Prayer of the Faithful and the Gospel Acclamation always show their text. */
export const DISPLAY_READING_TYPES = Object.freeze(['First Reading', 'Responsorial Psalm', 'Second Reading', 'Gospel']);

export const DISPLAY_MODES = Object.freeze(['reference', 'response', 'fullText']);

/** The reading whose short card shows its response line under its reference. */
export const RESPONSE_READING_TYPES = Object.freeze(['Responsorial Psalm']);

/** The choice an item with nothing saved has, when its reading is not known: the reference only. */
export const DEFAULT_READING_DISPLAY = Object.freeze({ displayMode: 'reference' });

/** The short card a reading shows with Show Full Text off: 'response' for the Responsorial Psalm, 'reference' for every other reading. */
export const defaultDisplayMode = (readingType) => (RESPONSE_READING_TYPES.includes(readingType) ? 'response' : 'reference');

/** The choice a reading with nothing saved has. */
export const defaultReadingDisplay = (readingType) => ({ displayMode: defaultDisplayMode(readingType) });

/** The highest verse number a range may name. No chapter comes close; it only keeps a stray value from riding along. */
export const MAX_VERSE = 999;

/** Whether a reading type takes a display choice. */
export const takesDisplay = (readingType) => DISPLAY_READING_TYPES.includes(readingType);

const isVerse = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_VERSE;

/**
 * A verse range, tidied: whole numbers from 1 to MAX_VERSE, start no later than end (a reversed pair is put in order). Null for anything
 * else, which means the whole reading.
 */
export function normalizeVerseRange(range) {
  if (!range || typeof range !== 'object') return null;
  const start = Number(range.start);
  const end = Number(range.end);
  if (!isVerse(start) || !isVerse(end)) return null;
  return start <= end ? { start, end } : { start: end, end: start };
}

/**
 * A display choice as it is kept: `{ displayMode: 'reference' | 'response' }`, `{ displayMode: 'fullText' }`, or `{ displayMode: 'fullText',
 * verseRange }`, each with `cardBackground` when the slot has one. Anything missing or unreadable is the short card, so an older plan and a
 * damaged value both read safely. A range is only kept with the full text.
 *
 * With `readingType`, the short card is that reading's own (the psalm's reference and response, every other reading's reference), whatever
 * short mode was saved: Show Full Text is the only switch. Without it, a saved 'response' or 'reference' is kept as it is.
 */
export function normalizeReadingDisplay(value, readingType) {
  const cardBackground = value && typeof value === 'object' ? normalizeCardBackground(value.cardBackground) : null;
  const bg = cardBackground ? { cardBackground } : {};
  if (!value || typeof value !== 'object' || value.displayMode !== 'fullText') {
    const displayMode = readingType !== undefined ? defaultDisplayMode(readingType) : value?.displayMode === 'response' ? 'response' : 'reference';
    return { displayMode, ...bg };
  }
  const verseRange = normalizeVerseRange(value.verseRange);
  return verseRange ? { displayMode: 'fullText', verseRange, ...bg } : { displayMode: 'fullText', ...bg };
}

/** Whether two display choices are the same once tidied, their backgrounds included. */
export function sameReadingDisplay(a, b) {
  const x = normalizeReadingDisplay(a);
  const y = normalizeReadingDisplay(b);
  // The two short cards are one choice (Show Full Text off): which of them shows follows the reading.
  return (
    (x.displayMode === 'fullText') === (y.displayMode === 'fullText') &&
    x.verseRange?.start === y.verseRange?.start &&
    x.verseRange?.end === y.verseRange?.end &&
    sameCardBackground(x.cardBackground, y.cardBackground)
  );
}

/** Whether a display choice is the default one (the short card, no background of its own), so it need not be stored. */
export const isDefaultReadingDisplay = (value) => {
  const display = normalizeReadingDisplay(value);
  return display.displayMode !== 'fullText' && !display.cardBackground;
};

// ---- Stored and sent forms ----------------------------------------------------------------------------------------------------------

/** The text kept in the laptop's `mass_plan_items.display_json`: null for the default, so an untouched row stays as it was. */
export function displayToJson(value) {
  return isDefaultReadingDisplay(value) ? null : JSON.stringify(normalizeReadingDisplay(value));
}

/** A stored `display_json` read back. Null, empty or damaged text is the reference only. */
export function displayFromJson(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ...DEFAULT_READING_DISPLAY };
  try {
    return normalizeReadingDisplay(JSON.parse(text));
  } catch {
    return { ...DEFAULT_READING_DISPLAY };
  }
}

/**
 * The fields a reading item carries on the plan body the website keeps: `{ displayMode }` (the reading's own short mode when `readingType` is
 * given), with `verseRange` only beside the full text and
 * `cardBackground` when the slot has one. The mode is always sent, the default included, so the website can tell a planner who chose the reference from a laptop from before this one
 * (which sends no mode at all, and whose push then keeps the choice the website already has; see server/lib/plan-sync.js restoreWebFields).
 */
export function displayWireFields(value, readingType) {
  const display = normalizeReadingDisplay(value, readingType);
  const bg = display.cardBackground ? { cardBackground: display.cardBackground } : {};
  if (display.displayMode !== 'fullText') return { displayMode: display.displayMode, ...bg };
  return display.verseRange ? { displayMode: 'fullText', verseRange: { ...display.verseRange }, ...bg } : { displayMode: 'fullText', ...bg };
}

/**
 * A display choice read from an item of the plan body. An item without one (any older plan) is its reading's short card (the item's text is
 * the reading's name), with no background.
 */
export const displayFromWire = (item) =>
  normalizeReadingDisplay({ displayMode: item?.displayMode, verseRange: item?.verseRange, cardBackground: item?.cardBackground }, takesDisplay(item?.text) ? item.text : undefined);

// ---- The reading's verses -----------------------------------------------------------------------------------------------------------

// A verse line starts with its number ("14 ", "14a ", "14 "). Anything else continues the verse above it.
const VERSE_LINE = /^\s*(\d{1,3})[a-z]?(?:[ \t ]+)(?=\S)/;
const BREAK = /^\s*-{3,}\s*$/;
const blank = (line) => line.trim() === '' || BREAK.test(line);

const trimEnd = (lines) => {
  const out = [...lines];
  while (out.length && blank(out[out.length - 1])) out.pop();
  return out;
};
const trimStart = (lines) => {
  const out = [...lines];
  while (out.length && blank(out[0])) out.shift();
  return out;
};

/**
 * A reading's text cut into the units a range selects. When its lines carry verse numbers (a reading drafted from the Bible, or pasted with
 * them), each unit is a verse: its numbered line and the lines that follow it, `n` being the verse number. Otherwise (a psalm's stanzas, a
 * reading pasted without numbers) each unit is a stanza or paragraph, numbered from 1.
 *
 * `before` is any heading above the first verse; `after` is the closing words below the last verse once a blank line separates them ("The
 * word of the Lord."). Both stay on screen whatever range is chosen.
 */
export function readingUnits(rawText) {
  const lines = String(rawText ?? '').replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex((line) => VERSE_LINE.test(line));
  if (first < 0) {
    const units = [];
    let current = [];
    const close = () => {
      const body = trimEnd(trimStart(current));
      if (body.length) units.push({ n: units.length + 1, lines: body });
      current = [];
    };
    for (const line of lines) {
      if (blank(line)) close();
      else current.push(line);
    }
    close();
    return { kind: 'part', before: [], units, after: [] };
  }

  const before = trimEnd(trimStart(lines.slice(0, first)));
  const units = [];
  for (const line of lines.slice(first)) {
    const m = VERSE_LINE.exec(line);
    if (m) units.push({ n: Number(m[1]), lines: [line] });
    else units[units.length - 1].lines.push(line);
  }
  // The closing words: what follows the last verse after a blank line, when none of it is numbered.
  const last = units[units.length - 1];
  const gap = last.lines.findIndex((line, i) => i > 0 && blank(line));
  let after = [];
  if (gap > 0) {
    after = trimStart(last.lines.slice(gap));
    last.lines = trimEnd(last.lines.slice(0, gap));
  }
  return { kind: 'verse', before, units: units.map((u) => ({ n: u.n, lines: u.lines })), after: trimEnd(after) };
}

/** The lowest and highest unit numbers of a reading, or null when it has none. */
export function unitBounds(parsed) {
  const numbers = (parsed?.units ?? []).map((u) => u.n);
  if (numbers.length === 0) return null;
  return { min: Math.min(...numbers), max: Math.max(...numbers) };
}

/**
 * A range fitted to `bounds` ({ min, max }): each end is moved inside the bounds, and an end before the start is moved up to it. Null when the
 * fitted range is the whole reading, when it has no bounds, or when the range is unreadable: each of those shows everything.
 */
export function clampVerseRange(range, bounds) {
  if (!range || typeof range !== 'object' || !bounds) return null;
  const a = Number(range.start);
  const b = Number(range.end);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return null;
  const fit = (n) => Math.min(bounds.max, Math.max(bounds.min, n));
  const start = fit(Math.min(a, b));
  const end = Math.max(start, fit(Math.max(a, b)));
  if (start === bounds.min && end === bounds.max) return null;
  return { start, end };
}

/** "2–4", or "3" when a range is one verse. */
export const rangeText = (range) => (range.start === range.end ? `${range.start}` : `${range.start}–${range.end}`);

/**
 * The quick ranges a reading offers: All, then the first two, the first three, and the second to the fourth units ("1–2", "1–3", "2–4" for a
 * reading that starts at verse 1). A choice the reading is too short for, or one that would be All again, is left out. `range` null is All.
 */
export function rangePresets(bounds) {
  const presets = [{ id: 'all', label: 'All', range: null }];
  if (!bounds) return presets;
  const seen = new Set();
  for (const [from, to] of [[0, 1], [0, 2], [1, 3]]) {
    const range = { start: bounds.min + from, end: bounds.min + to };
    if (range.end > bounds.max) continue;
    if (range.start === bounds.min && range.end === bounds.max) continue;
    const label = rangeText(range);
    if (seen.has(label)) continue;
    seen.add(label);
    presets.push({ id: label, label, range });
  }
  return presets;
}

/**
 * The text a reading shows for `range`: its heading, the units whose numbers fall in the range, and its closing words. A null range (or one
 * that selects nothing) gives the text as it is, so a bad range never blanks the screen.
 */
export function sliceReadingText(rawText, range) {
  const text = String(rawText ?? '');
  const r = normalizeVerseRange(range);
  if (!r) return text;
  const parsed = readingUnits(text);
  const picked = parsed.units.filter((u) => u.n >= r.start && u.n <= r.end);
  if (picked.length === 0) return text;
  const joint = parsed.kind === 'verse' ? '\n' : '\n\n';
  const body = picked.map((u) => trimEnd(u.lines).join('\n')).join(joint);
  return [parsed.before.join('\n'), body, parsed.after.join('\n')].filter((part) => part.trim() !== '').join('\n\n');
}

// ---- The reference ------------------------------------------------------------------------------------------------------------------

// "Sample Book 1:2-4": the book and chapter, then the verses. Lazy, so "1 Sample 2:3" keeps its leading number in the book.
const CITATION = /^(.*?\d+)\s*:\s*(.+)$/;

/**
 * The reference a reading shows for a range: "Sample Book 1:2–4" for verses 2 to 4 of "Sample Book 1:1–6". Without a range, or for a reading
 * cut by stanza or paragraph rather than verse, the citation stays as it is. A citation that names no chapter gets the verses after it.
 */
export function rangeReference(citation, range, kind = 'verse') {
  const text = String(citation ?? '').trim();
  const r = normalizeVerseRange(range);
  if (!r || kind !== 'verse') return text;
  if (!text) return `vv. ${rangeText(r)}`;
  const m = CITATION.exec(text);
  if (!m || m[2].includes(':')) return `${text} (vv. ${rangeText(r)})`;
  return `${m[1].trim()}:${rangeText(r)}`;
}

/**
 * The verse bounds a citation names, for a planner that has the reference but not the text (the website): "Sample Book 1:1–6" is 1 to 6,
 * "Sample Book 2:14a, 36-41" is 14 to 41. Null for a citation it cannot read, or one that crosses into another chapter.
 */
export function citationVerseBounds(citation) {
  const m = CITATION.exec(String(citation ?? '').trim());
  if (!m || m[2].includes(':')) return null;
  const numbers = (m[2].match(/\d+/g) ?? []).map(Number).filter(isVerse);
  if (numbers.length === 0) return null;
  return { min: Math.min(...numbers), max: Math.max(...numbers) };
}

// ---- The psalm's response --------------------------------------------------------------------------------------------------------------

// A response line written into the text: "R. ...", "℟ ...", "R/ ..." or "Response: ...".
const RESPONSE_LINE = /^\s*(?:R\s*[./:]|℟\.?|Response\s*:)\s*(\S.*)$/i;

/** A response without the mark in front of it ("R. ", the response sign, "Response: "), trimmed. */
export const stripResponseMark = (text) => {
  const line = String(text ?? '').trim();
  const m = RESPONSE_LINE.exec(line);
  return (m ? m[1] : line).trim();
};

/**
 * The psalm's response line: the Lectionary's own response field when it has one, else the first response line written into the text. ''
 * when there is neither, and the card then shows the reference alone.
 */
export function psalmResponseOf({ response, rawText } = {}) {
  const own = stripResponseMark(response);
  if (own) return own;
  for (const line of String(rawText ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const m = RESPONSE_LINE.exec(line);
    if (m) return m[1].trim();
  }
  return '';
}

/** The words of a response card: the reference, then "R. " and the response on the line below. The reference alone without a response. */
export const responseCardText = (reference, response) => [String(reference ?? '').trim(), response ? `R. ${response}` : ''].filter(Boolean).join('\n');

/**
 * What a reading slot puts on screen, from its saved text and its display choice: `{ mode: 'reference', reference }`, `{ mode: 'response',
 * reference, response }` (the psalm's short card; `response` '' when the entry has none), or `{ mode: 'fullText', text, reference, range }`,
 * `range` being the fitted range (null for all of it). A reading type that takes no display choice is always the full text, as it always was.
 * `response` is the Lectionary entry's own response field.
 */
export function readingView({ readingType, citation, rawText, display, response }) {
  const choice = takesDisplay(readingType) ? normalizeReadingDisplay(display, readingType) : { displayMode: 'fullText' };
  const reference = String(citation ?? '').trim();
  if (choice.displayMode === 'reference') return { mode: 'reference', reference };
  if (choice.displayMode === 'response') return { mode: 'response', reference, response: psalmResponseOf({ response, rawText }) };
  const parsed = readingUnits(rawText);
  const range = clampVerseRange(choice.verseRange, unitBounds(parsed));
  return {
    mode: 'fullText',
    text: range ? sliceReadingText(rawText, range) : String(rawText ?? ''),
    reference: range ? rangeReference(reference, range, parsed.kind) : reference,
    range,
  };
}
