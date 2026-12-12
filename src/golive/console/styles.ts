import type { OutputStatus } from '../../../shared/stage-cue.js';

// The console's look, shared by its cards. Theme tokens only (see the theme contrast engine): the accent is the console's gold, ok / warn /
// danger its emerald, amber and red.
export const CARD = 'rounded-xl border border-line bg-panel';
// Card titles sit one step above the 11px eyebrows and the 12.5px controls, at the 600 weight, so a card's name leads without shouting.
export const CARD_TITLE = 'text-base font-semibold text-fg';
export const EYEBROW = 'text-[11px] font-bold tracking-wider uppercase';
export const BTN =
  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-panel-2 px-3 text-xs font-medium text-fg/90 transition hover:border-fg/30 hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
export const BTN_PRIMARY =
  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-accent bg-accent px-3 text-xs font-bold text-on-accent transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
export const BTN_ACTIVE = `${BTN} !border-accent !bg-accent/15 !text-accent`;
export const BTN_DANGER_ACTIVE = `${BTN} !border-danger !bg-danger/20 !text-danger`;
export const BTN_DANGER = `${BTN} text-danger hover:!border-danger/60 hover:!bg-danger/10 hover:!text-danger`;

/** The status pill's colours: emerald on air, amber with the words hidden, red under Blackout, quiet off air. */
export const STATUS_TONE: Record<OutputStatus, string> = {
  onAir: 'border-ok/40 bg-ok/10 text-ok',
  hidden: 'border-warn/50 bg-warn/15 text-warn',
  blackout: 'border-danger/50 bg-danger/15 text-danger',
  offAir: 'border-line bg-panel-2 text-muted',
};

/*
 * The live consoles' grid, one for Praise & Worship and Holy Mass alike: the v1.0.108 layout, restored in v1.0.111 after v1.0.109's tighter
 * steps split a booth laptop's console into a separate full-height cue-list column. Sized by container, not by window:
 *   - CONSOLE_GRID (container `pw`, the console): the lineup (260–320 px) beside the work area from 56rem; above it, stacked, below that.
 *   - WORK_GRID (container `work`): the stage column (current and next slide, transport, cues, outputs) 2 : 1 with the editing column on its
 *     right (Quick Slide Edits, Stage Typography & Backdrop, secondary controls) from 56rem; the editing tools under the stage below that.
 * Every track is minmax(0, …) or has a fixed floor, and every column is min-w-0, so a long word or title wraps inside its card instead of
 * widening the page.
 */
export const CONSOLE_GRID = 'grid grid-cols-1 items-start gap-5 @4xl/pw:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]';
/** The console with its lineup stepped aside (the Praise & Worship focus view): the work area takes the whole width. */
export const CONSOLE_GRID_FOCUSED = 'grid grid-cols-1 items-start gap-5';
export const WORK_AREA = '@container/work min-w-0';
export const WORK_GRID = 'grid grid-cols-1 items-start gap-5 @4xl/work:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]';
export const STAGE_COLUMN = 'flex min-w-0 flex-col gap-5';
export const EDIT_COLUMN = 'flex min-w-0 flex-col gap-5';
/** The card holding the monitors, the transport and the Response Quick-Pad. */
export const STAGE_CARD = `${CARD} flex flex-col gap-4 p-4 short:gap-2.5 short:p-3`;

/** A 16:9 monitor: the slide fills it, and every size inside is a share of it. */
export const MONITOR = 'relative aspect-video w-full overflow-hidden rounded-lg border border-line bg-canvas [container-type:size]';
