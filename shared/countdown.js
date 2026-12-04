// The Media Library's pre-Mass countdown: a projector frame with a title and a clock, drawn over whatever background is live. Pure: no
// Electron or DOM imports. (The Welcome screen has its own countdown, saved with its settings; this one is started by hand.)
import { COUNTDOWN_LABEL_MAX, formatCountdown } from './welcome-settings.js';

/** The builder's one-click lengths, in minutes. */
export const COUNTDOWN_PRESET_MINUTES = [3, 5, 10, 15];
export const COUNTDOWN_DEFAULT_MINUTES = 5;
export const COUNTDOWN_DEFAULT_TITLE = 'Holy Mass begins in';
export const COUNTDOWN_TITLE_MAX = COUNTDOWN_LABEL_MAX;

const MAX_MINUTES = 240;
const minutesOf = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(MAX_MINUTES, n) : COUNTDOWN_DEFAULT_MINUTES;
};

/** The title as typed, trimmed. A blank one is the default, so the clock is never left unexplained on the screen. */
export const countdownTitle = (title) => String(title ?? '').trim().slice(0, COUNTDOWN_TITLE_MAX) || COUNTDOWN_DEFAULT_TITLE;

/**
 * The frame that starts a countdown now. The end is counted from the start of the current second, so every screen turns over together and
 * the first reading is the whole length (05:00, never 05:01).
 */
export function countdownFrame({ title, minutes, now = Date.now() }) {
  const durationSec = minutesOf(minutes) * 60;
  return { kind: 'countdown', title: countdownTitle(title), durationSec, endsAt: Math.floor(now / 1000) * 1000 + durationSec * 1000 };
}

/** Milliseconds left, never below zero and never more than the whole length (a screen's clock may be a tick behind). */
export function countdownLeftMs(frame, now) {
  return Math.min(frame.durationSec * 1000, Math.max(0, frame.endsAt - now));
}

/** The clock as it is read: "05:00", or "1:00:00" from an hour up. */
export const countdownClock = (frame, now) => formatCountdown(countdownLeftMs(frame, now));

/** The time of day the countdown reaches zero, e.g. "9:00 AM": what the text-only viewers (phones, the TV page) are told. */
export function countdownEndLabel(frame) {
  const end = new Date(frame.endsAt);
  const h = end.getHours();
  return `${h % 12 || 12}:${String(end.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
