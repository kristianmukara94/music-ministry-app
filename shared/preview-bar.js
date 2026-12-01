// What the operator's floating Live preview says and does around its picture: the status badge, the slot and slide counter, Prev / Next,
// Send Live and the missing-response notice. Pure, so the panel and its tests use the same rules. Nothing here is drawn on an audience screen.

import { responseCardText, stripResponseMark } from './reading-display.js';
import { frameKey, previewBadge } from './stage-plan-row.js';

const PSALM = 'Responsorial Psalm';

/** The badge on the left of the titlebar. A paused projector says so even over a staged row, as the audience is held either way. */
export function previewStatus({ projectorOn, paused, stagePeek }) {
  if (paused) return { id: 'paused', label: 'Projector paused · editing staged' };
  const { id } = previewBadge({ projectorOn, paused, stagePeek });
  return { id, label: id === 'staged' ? 'Staged · not live' : id === 'live' ? 'Live on air' : 'Off' };
}

/** Where a frame is in its own slides, as `{ index, total }`. Null for a frame that has no place to count (a title card, a blank screen). */
export function previewPosition(frame) {
  if (!frame) return null;
  switch (frame.kind) {
    case 'deck':
      return { index: frame.index, total: frame.slides.length };
    case 'psalm':
      return { index: frame.index, total: frame.pages.length };
    case 'lyrics':
      return frame.song ? { index: frame.song.position, total: frame.song.count } : { index: 0, total: 1 };
    case 'image':
      return frame.deck ? { index: frame.deck.index, total: frame.deck.slides.length } : { index: 0, total: 1 };
    case 'text':
      return frame.page ? { index: frame.page.index, total: frame.page.total } : { index: 0, total: 1 };
    case 'pw':
      return frame.massSong ? null : { index: frame.index, total: frame.total };
    default:
      return null;
  }
}

/**
 * The name of the slot or item a frame belongs to: a reading's or Mass song's own slot, else the slot of the queue row it was staged from
 * (`rowName`), else the frame's title. '' for a frame with none.
 */
export function previewLabel(frame, rowName = '') {
  if (!frame || frame.kind === 'idle' || frame.kind === 'blackout' || frame.kind === 'welcome') return '';
  if (frame.kind === 'text' && frame.headline) return frame.headline;
  if (frame.kind === 'pw') return frame.segmentName;
  const reading = /^lectionary:[^|]*\|(.+)$/.exec(frame.key ?? '');
  if (reading) return reading[1];
  return rowName || frame.title || '';
}

/**
 * Which way the staged frame can step: `{ back, next }`. A Mass song's title card steps on into its first stanza. These move the staged slide
 * only, never the one on air.
 */
export function stagedSteps(frame) {
  if (frame?.kind === 'pw' && frame.massSong) return { back: false, next: true };
  const at = frame?.kind === 'deck' || frame?.kind === 'psalm' || frame?.kind === 'lyrics' || (frame?.kind === 'image' && frame.deck) ? previewPosition(frame) : null;
  return at ? { back: at.index > 0, next: at.index < at.total - 1 } : { back: false, next: false };
}

/**
 * The staged frame one step on (+1) or back (-1) for a deck, psalm or picture deck, or null when there is nowhere to go. A song's stanzas are
 * read from the library by the caller.
 */
export function steppedFrame(frame, delta) {
  if (!stagedSteps(frame)[delta > 0 ? 'next' : 'back']) return null;
  if (frame.kind === 'deck' || frame.kind === 'psalm') return { ...frame, index: frame.index + delta };
  if (frame.kind !== 'image') return null;
  const index = frame.deck.index + delta;
  const { title, src, notes } = frame.deck.slides[index];
  return { kind: 'image', title, src, ...(notes ? { notes } : {}), deck: { slides: frame.deck.slides, index } };
}

/** Whether Send Live would change anything: not while paused, and only when the staged slide is not already the one on air (or held under Blackout). */
export function canSendLive(projector) {
  const { staged, live, paused, beforeBlackout } = projector;
  if (paused || !staged || staged.kind === 'idle') return false;
  const onAir = live.kind === 'blackout' ? beforeBlackout : live;
  return frameKey(staged) !== frameKey(onAir);
}

/** Whether a frame is the Responsorial Psalm's short card with no "R." line, so the congregation would see the reference alone. */
export function missingPsalmResponse(frame) {
  return frame?.kind === 'text' && frame.headline === PSALM && !/(^|\n)R\. \S/.test(frame.text);
}

/** Whether a frame is the Responsorial Psalm's short card of the reading with this key. */
export function isPsalmCard(frame, key) {
  return frame?.kind === 'text' && frame.headline === PSALM && frame.key === key;
}

/** The psalm's short card with `response` as its "R." line, or with its reference alone when `response` is blank. */
export function psalmDraftFrame(frame, response) {
  const first = frame.text.split('\n')[0];
  const reference = first === frame.headline || first.startsWith('R. ') ? '' : first;
  return { ...frame, text: responseCardText(reference, stripResponseMark(response)) || frame.headline };
}
