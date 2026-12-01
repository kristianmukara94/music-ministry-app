import { SHOW_STAGED_UI } from './stage-plan-row.js';

// The floating PREVIEW panel's two views: STAGED (the slides a module has staged) and LIVE (a mirror of the projector). Pure, so the panel,
// the modules' routing and the tests share one rule. Nothing here is drawn on an audience screen.

/** The views the operator can ask for. 'auto' follows what is staged: a module that stages something asks for it. */
export const PREVIEW_MODES = Object.freeze(['auto', 'staged', 'live']);

/** Whether a separate item is staged: anything but the idle placeholder. */
export function hasStagedItem(projector) {
  return Boolean(projector?.staged) && projector.staged.kind !== 'idle';
}

/**
 * The view the panel draws: 'staged' or 'live'. The staged view needs a staged item and a reason to look at it (a module staged it, or the projector is
 * paused so the audience is held); with none, it falls back to the live mirror so the panel is never blank. An explicit 'live' always wins.
 */
export function effectivePreviewMode({ requested = 'auto', stagePeek, paused, projector }) {
  if (requested === 'live') return 'live';
  return (stagePeek || paused) && hasStagedItem(projector) ? 'staged' : 'live';
}

/** The badge: STAGED PREVIEW or LIVE ON AIR, with the id the panel styles by. */
export function previewModeBadge(mode, { projectorOn = true, paused = false } = {}) {
  if (mode === 'staged') return { id: paused ? 'paused' : 'staged', label: paused ? 'Staged preview · projector paused' : 'Staged preview' };
  if (paused) return { id: 'paused', label: 'Live · projector paused' };
  return projectorOn ? { id: 'live', label: 'Live on air' } : { id: 'off', label: 'Live mirror · projector off' };
}

/** "Slide 2 of 5", or '' for a frame with no slides to count. */
export function slideCounter(position) {
  return position && position.total > 0 ? `Slide ${position.index + 1} of ${position.total}` : '';
}

/**
 * What the toggle does when pressed: the requested view, and whether the staged view should be shown at once. Choosing Staged with an item staged
 * turns the peek on; choosing Live leaves the stage alone.
 */
export function choosePreviewMode(mode, projector) {
  return { previewMode: mode, ...(mode === 'staged' && hasStagedItem(projector) ? { stagePeek: true } : {}) };
}

/** The UI state a module sets when it stages something to preview: an open panel shows the staged view and follows it; a closed panel stays closed until the operator uses the top-bar Preview toggle. */
export const REVEAL_STAGED_UI = SHOW_STAGED_UI;
