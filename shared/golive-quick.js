// Go Live console helpers for the booth's quick operator tools: the Liturgical Response Quick-Pad, the inline NO SONG assignment, the
// Auto-Advance loop, the segment timer's tone, and the ON AIR guard on leaving Go Live. Pure functions only, so they are tested in Node.
import { mainLiveStatus } from './main-live.js';
import { segmentStatus, songAssignment } from './pw.js';

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Liturgical Response Quick-Pad.

export const RESPONSE_LANGS = Object.freeze(['en', 'tl', 'ceb']);

/** The ids of the four responses, in the order the pad shows them. */
export const RESPONSE_IDS = Object.freeze(['spirit', 'thanks', 'gospel', 'amen']);

/** The congregation's responses, word for word as the booth projects them. TL and CEB are the parish's own wording. */
export const QUICK_RESPONSES = Object.freeze({
  en: Object.freeze({
    spirit: 'And with your spirit',
    thanks: 'Thanks be to God',
    gospel: 'Praise to you, Lord Jesus Christ',
    amen: 'Amen',
  }),
  tl: Object.freeze({
    spirit: 'At sumainyo rin',
    thanks: 'Salamat sa Diyos',
    gospel: 'Pinupuri ka namin, Panginoong Hesukristo',
    amen: 'Amen',
  }),
  ceb: Object.freeze({
    spirit: 'Ug maanaa usab kanimo',
    thanks: 'Salamat sa Dios',
    gospel: 'Daygon Ikaw, O Kristo',
    amen: 'Amen',
  }),
});

/** The key prefix a response's slide carries, so the pad can tell its own slide on air from any other. */
export const RESPONSE_KEY_PREFIX = 'response:';

const SCHEDULE_TO_LANG = { english: 'en', tagalog: 'tl', filipino: 'tl', cebuano: 'ceb', bisaya: 'ceb' };

/**
 * The pad's language: the Holy Mass plan's own language ('English', 'Tagalog', 'Cebuano') when it has one, else the operator's language,
 * else English.
 */
export function responseLangOf(massLanguage, uiLang) {
  const fromPlan = SCHEDULE_TO_LANG[String(massLanguage ?? '').trim().toLowerCase()];
  if (fromPlan) return fromPlan;
  return RESPONSE_LANGS.includes(uiLang) ? uiLang : 'en';
}

/** The four responses in `lang` (English for an unknown language), in pad order: [{ id, text }]. */
export function quickResponses(lang) {
  const set = QUICK_RESPONSES[lang] ?? QUICK_RESPONSES.en;
  return RESPONSE_IDS.map((id) => ({ id, text: set[id] }));
}

/** A response's slide: the words alone, centred, on the projector's own background. Null for an unknown response. */
export function responseFrame(lang, id) {
  const code = RESPONSE_LANGS.includes(lang) ? lang : 'en';
  const text = QUICK_RESPONSES[code][id];
  if (!text) return null;
  return { kind: 'text', title: text, text, bg: null, key: `${RESPONSE_KEY_PREFIX}${code}:${id}`, centred: true };
}

/**
 * The action that projects a response at once. It is a direct show, so the Holy Mass is parked at its row and slide (queueParked) and
 * Praise & Worship keeps its segment and slide: Back to lineup (restoreMainLive) puts that exact slide back.
 */
export function responseShowAction(lang, id) {
  const frame = responseFrame(lang, id);
  return frame ? { type: 'projector/show', frame, source: 'DIRECT_DECK' } : null;
}

/** The response on air, as { lang, id }, or null when the frame is not one of the pad's slides. */
export function responseOnAir(frame) {
  const key = frame?.kind === 'text' ? frame.key : null;
  if (typeof key !== 'string' || !key.startsWith(RESPONSE_KEY_PREFIX)) return null;
  const [lang, id] = key.slice(RESPONSE_KEY_PREFIX.length).split(':');
  return RESPONSE_LANGS.includes(lang) && RESPONSE_IDS.includes(id) ? { lang, id } : null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Inline NO SONG assignment.

/**
 * The segment fields that attach `hymnId` to a song card that has no song yet (the Go Live lineup's NO SONG pill). Null when the card already
 * has a song or is not waiting for one, so a stale click can never replace a song the operator chose elsewhere.
 */
export function noSongAssignment(segment, hymnId) {
  if (!segment || !Number.isInteger(hymnId) || hymnId <= 0) return null;
  if (segmentStatus(segment) !== 'needs_song') return null;
  return songAssignment(segment, hymnId, null);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Auto-Advance.

/** The intervals the toggle offers, in seconds. 0 is Off. */
export const AUTO_ADVANCE_INTERVALS = Object.freeze([0, 8, 12, 15]);

/** Off: no interval, nothing due. `scope` is the item (segment or queue row) the loop runs in. */
export const AUTO_ADVANCE_OFF = Object.freeze({ seconds: 0, running: false, scope: null, dueAt: null });

/**
 * The Auto-Advance state machine. `now` is in ms.
 *   set      { seconds, scope }  picks an interval (0 turns it off) and starts it on `scope`
 *   advanced                     the loop stepped on its own: the next step is one interval away
 *   manual                       the operator stepped a slide: the loop pauses, keeping its interval
 *   scope    { scope }           the item changed: a loop running on another item pauses
 *   pause                        the run left the screen: the loop pauses
 *   resume   { scope }           starts the paused loop again, on `scope`
 *   off                          turns it off
 */
export function autoAdvanceReducer(state, action, now) {
  const s = state ?? AUTO_ADVANCE_OFF;
  const due = (seconds) => now + seconds * 1000;
  switch (action?.type) {
    case 'set': {
      const seconds = AUTO_ADVANCE_INTERVALS.includes(action.seconds) ? action.seconds : 0;
      if (seconds === 0) return AUTO_ADVANCE_OFF;
      return { seconds, running: true, scope: action.scope ?? null, dueAt: due(seconds) };
    }
    case 'advanced':
      return s.running ? { ...s, dueAt: due(s.seconds) } : s;
    case 'manual':
    case 'pause':
      return s.running ? { ...s, running: false, dueAt: null } : s;
    case 'scope':
      if (!s.running || (action.scope ?? null) === s.scope) return s;
      return { ...s, running: false, dueAt: null, scope: action.scope ?? null };
    case 'resume':
      if (s.seconds === 0 || s.running) return s;
      return { ...s, running: true, scope: action.scope ?? s.scope, dueAt: due(s.seconds) };
    case 'off':
      return AUTO_ADVANCE_OFF;
    default:
      return s;
  }
}

/** True when the running loop's next step is due. */
export function autoAdvanceDue(state, now) {
  return Boolean(state?.running && state.dueAt != null && now >= state.dueAt);
}

/** Whole seconds until the next step (0 when due), or null when the loop is not running. */
export function autoAdvanceRemaining(state, now) {
  if (!state?.running || state.dueAt == null) return null;
  return Math.max(0, Math.ceil((state.dueAt - now) / 1000));
}

/** The slide the loop goes to from `index` of `count`: the next one, and back to the first after the last. Null with fewer than two slides. */
export function autoAdvanceNext(index, count) {
  if (!Number.isInteger(count) || count < 2) return null;
  const i = Number.isInteger(index) && index >= 0 ? index : -1;
  return i + 1 < count ? i + 1 : 0;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Segment timer tone.

/** How much of the planned length is left when the timer turns amber: the last fifth, at least the last 30 seconds. */
export const TIMER_WARN_SHARE = 0.8;
export const TIMER_WARN_MIN_MS = 30_000;

/** The timer's tone: 'normal', 'warn' (amber, nearing the plan) or 'over' (red, past it). No plan: always 'normal'. */
export function timerTone(elapsedMs, plannedMs) {
  if (!(plannedMs > 0)) return 'normal';
  if (elapsedMs > plannedMs) return 'over';
  const warnAt = Math.min(plannedMs * TIMER_WARN_SHARE, plannedMs - TIMER_WARN_MIN_MS);
  return elapsedMs >= Math.max(0, warnAt) ? 'warn' : 'normal';
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// ON AIR navigation guard.

/**
 * Whether leaving the Go Live view for `next` should ask first: the operator is on Go Live, the projector is on, and the Holy Mass or a
 * Praise & Worship lineup has the screen. Leaving never changes what is on air; the question only stops a slip of the hand.
 */
export function leaveGuardNeeded({ view, next, state }) {
  if (view !== 'goLive' || next === 'goLive' || !state) return false;
  if (!state.outputs?.projector) return false;
  if (state.projector?.live?.kind === 'idle') return false;
  return mainLiveStatus(state).onAir !== null;
}
