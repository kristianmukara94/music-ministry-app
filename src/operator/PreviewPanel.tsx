import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Eye, Lock, Minus, Send, SlidersHorizontal, Unlock, X } from 'lucide-react';
import { dispatch, useLive } from '../live/store';
import { liveLyrics } from '../live/liveSongEdits';
import { turnOnProjectorAndGo } from '../live/startup';
import { setUi, useUi } from '../state/ui';
import { ProjectorView } from '../output/ProjectorView';
import { frameKey, lyricsStanzaFrame, mirrorSource } from '../../shared/stage-plan-row.js';
import { canSendLive, missingPsalmResponse, previewLabel, previewPosition, stagedSteps, steppedFrame } from '../../shared/preview-bar.js';
import { choosePreviewMode, effectivePreviewMode, hasStagedItem, previewModeBadge, slideCounter, type PreviewMode } from '../../shared/preview-mode.js';
import { usePreviewOwner } from '../live/previewChannel';
import { stepLive } from '../praise-worship/live';
import { isAnyOutputLive, type Frame } from '../../shared/live.js';
import { slotById } from '../../shared/mass-slots.js';
import { lyricsPositionLabel } from '../../shared/lyrics-live.js';

const ICON = 'grid size-7 place-items-center rounded-lg p-1 text-muted transition hover:bg-fg/10 hover:text-fg';

/** The pinned lock: a gold outline and fill, so it is clear the header is held open. */
const PINNED_ICON = 'grid size-7 place-items-center rounded-lg border border-accent/50 bg-accent/20 p-1 text-accent transition hover:bg-accent/30';

/** Where the panel was last left, and how big it was, so it reopens exactly the same. */
const POSITION_KEY = 'apcc_preview_position';
const SIZE_KEY = 'apcc_preview_size';
const DEFAULT_SIZE = { width: 480, height: 310 };
/** The gap kept between the panel and the edge of the screen, so it is never cut off. */
const EDGE = 16;

/** The footer's buttons: Prev, Next and Send Live are pressed mid-service, so they are the full 36px high. */
const STEP = 'inline-flex h-9 items-center gap-1 rounded-md border border-line px-2 text-[11px] font-bold text-fg transition hover:bg-fg/10 disabled:cursor-default disabled:opacity-40';

/** The frame one step on or back. A song's stanzas are read from the library. */
async function steppedTarget(frame: Frame, delta: 1 | -1): Promise<Frame | null> {
  const hymnId = frame.kind === 'lyrics' ? frame.song?.hymnId : frame.kind === 'pw' ? frame.massSong?.hymnId : undefined;
  if (hymnId == null) return steppedFrame(frame, delta);
  const hymn = await liveLyrics.getHymn(hymnId);
  const at = frame.kind === 'lyrics' ? (frame.song?.position ?? 0) + delta : 0;
  return hymn ? lyricsStanzaFrame(hymn, at) : null;
}

/**
 * Prev / Next. A module that owns the slide moves its own state (its step counter, its slide index), which restages and, when it has the screen,
 * updates the projector. Otherwise the staged view moves the staged slide only, and the Live view moves the one on air.
 */
async function stepPreview(frame: Frame, delta: 1 | -1, mode: 'staged' | 'live') {
  const owner = usePreviewOwner.getState().owner?.impl();
  if (owner?.step && owner.owns?.(frame)) return owner.step(delta);
  if (mode === 'live') {
    if (useLive.getState().state.pw?.onAir) return void stepLive(delta);
    const next = await steppedTarget(frame, delta);
    if (!next) return;
    dispatch({ type: 'projector/stage', frame: next });
    dispatch({ type: 'projector/take' });
    return;
  }
  const next = await steppedTarget(frame, delta);
  if (next) dispatch({ type: 'projector/stage', frame: next });
}

/** Takes the staged slide on air. With no output live it asks to turn the projector on first, as playing a queue row does. */
function sendLive(label: string, shown: Frame) {
  // A module that owns the slide sends it its own way (its own live state follows), and the panel then shows the live view.
  const owner = usePreviewOwner.getState().owner?.impl();
  if (owner?.sendLive && owner.owns?.(shown)) {
    owner.sendLive();
    setUi({ stagePeek: false });
    return;
  }
  const state = useLive.getState().state;
  const frame = state.projector.staged;
  // A row staged from the Mass Queue is taken as the queue's, so the queue keeps its CURRENT row.
  const source = state.queueCursor >= 0 ? 'MASS_QUEUE' : 'DIRECT_DECK';
  const take = () => dispatch({ type: 'projector/take', source });
  if (isAnyOutputLive(state) || useUi.getState().projectorPromptChoice === 'skip') return take();
  // The startup screen of a projector just turned on replaces the staged slide, so it is staged again before the take.
  const stageAndTake = () => {
    dispatch({ type: 'projector/stage', frame });
    take();
  };
  setUi({
    projectorPrompt: {
      label,
      turnOnAndGo: () => {
        setUi({ projectorPrompt: null });
        turnOnProjectorAndGo(stageAndTake);
      },
      skip: () => {
        setUi({ projectorPrompt: null, projectorPromptChoice: 'skip' });
        stageAndTake();
      },
    },
  });
}

function readJson(key: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: object) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: the position lasts for this session */
  }
}

/** The panel's rectangle on screen, in pixels: where its top left corner is, and its width and height. */
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Corner = 'nw' | 'ne' | 'sw' | 'se';

/** The panel can be resized, but not so small the header breaks, nor so large it covers the whole screen. */
const MIN_W = 360;
const MIN_H = 240;
const maxW = () => window.innerWidth * 0.8;
const maxH = () => window.innerHeight * 0.8;

/** The size, kept within the panel's limits for the window as it is now. */
const fitSize = (w: number, h: number) => ({
  w: Math.min(Math.max(w, MIN_W), maxW()),
  h: Math.min(Math.max(h, MIN_H), maxH()),
});

/**
 * A position kept on screen. The stored position is pulled back in when the window has shrunk or the saved spot
 * would now be off screen.
 */
const clampToScreen = (x: number, y: number, w: number, h: number) => ({
  x: Math.max(EDGE, Math.min(x, window.innerWidth - w - EDGE)),
  y: Math.max(EDGE, Math.min(y, window.innerHeight - h - EDGE)),
});

/** The rectangle the panel opens at: the saved position and size, or the defaults, always on screen. */
function savedRect(): Rect {
  const size = readJson(SIZE_KEY);
  const position = readJson(POSITION_KEY);
  const { w, h } = fitSize(
    typeof size?.width === 'number' ? size.width : DEFAULT_SIZE.width,
    typeof size?.height === 'number' ? size.height : DEFAULT_SIZE.height,
  );
  const x = typeof position?.x === 'number' ? position.x : window.innerWidth - 500;
  const y = typeof position?.y === 'number' ? position.y : 70;
  return { ...clampToScreen(x, y, w, h), w, h };
}

/** Saves the position and size, so the panel reopens exactly as it was left. */
function saveRect(r: Rect) {
  writeJson(POSITION_KEY, { x: r.x, y: r.y });
  writeJson(SIZE_KEY, { width: r.w, height: r.h });
}

/**
 * The rectangle after a drag from one corner. The two edges that corner does not hold stay where they are, and the
 * size is clamped to the limits, so the held edge moves with the pointer and the opposite one stays put.
 */
function resizedRect(start: Rect, corner: Corner, dx: number, dy: number): Rect {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;
  if (corner.includes('w')) left += dx;
  else right += dx;
  if (corner.includes('n')) top += dy;
  else bottom += dy;

  const w = Math.min(Math.max(right - left, MIN_W), maxW());
  const h = Math.min(Math.max(bottom - top, MIN_H), maxH());
  if (corner.includes('w')) left = right - w;
  else right = left + w;
  if (corner.includes('n')) top = bottom - h;
  else bottom = top + h;
  return { x: Math.max(0, left), y: Math.max(0, top), w, h };
}

/** One corner's grip: a small bracket that shows on hover, with the diagonal cursor for its direction. */
function Grip({ corner, onDown, onMove, onUp }: {
  corner: Corner;
  onDown: (corner: Corner, e: PointerEvent<HTMLSpanElement>) => void;
  onMove: (e: PointerEvent<HTMLSpanElement>) => void;
  onUp: () => void;
}) {
  const place = { nw: 'left-0 top-0', ne: 'right-0 top-0', sw: 'left-0 bottom-0', se: 'right-0 bottom-0' }[corner];
  const cursor = corner === 'nw' || corner === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize';
  // Each bracket points into the panel from its corner.
  const flip = { nw: 'rotate(0)', ne: 'rotate(90)', se: 'rotate(180)', sw: 'rotate(270)' }[corner];
  return (
    <span
      role="presentation"
      onPointerDown={(e) => onDown(corner, e)}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      className={`absolute z-30 grid size-5 place-items-center text-faint opacity-0 transition-[opacity,color] group-hover:opacity-100 hover:text-accent ${place} ${cursor}`}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" style={{ transform: flip }} aria-hidden>
        <path d="M1 9 L1 1 L9 1" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/**
 * The floating live preview: what the congregation screen shows, with no frame inside the panel. The picture is
 * always live. Blackout is the one exception: the audience screens go black, this window keeps drawing the slide, and a BLACKOUT badge in the
 * header says so. The header names the state, the slot and the slide; the footer steps a staged slide and sends it live. The
 * panel can be dragged by its header and resized from any corner.
 */
export function PreviewPanel() {
  const projectorOn = useLive((s) => s.state.outputs.projector);
  const paused = useLive((s) => s.state.projector.paused);
  const blackout = useLive((s) => s.state.projector.live.kind === 'blackout');
  // The live frame's content, as text: the state arrives as new objects on every update, so only a real change of picture may end a staged peek.
  const liveKey = useLive((s) => frameKey(s.state.projector.live));
  const stagePeek = useUi((s) => s.stagePeek);
  const requested = useUi((s) => s.previewMode);
  const projector = useLive((s) => s.state.projector);
  // STAGED shows what a module staged; LIVE mirrors the projector. With nothing separate staged the panel falls back to LIVE, so it is never blank.
  const mode = effectivePreviewMode({ requested, stagePeek, paused, projector });
  const staging = mode === 'staged';
  const badge = previewModeBadge(mode, { projectorOn, paused });
  const songPosition = useLive((s) => lyricsPositionLabel(s.state.projector));
  // The frame the picture below is drawing: the staged one while it is being previewed, else the one on air.
  const shown = mirrorSource(projector, { mirror: true, peek: stagePeek, ignoreBlackout: staging, forceLive: !staging });
  const rowName = useLive((s) => {
    const row = s.state.queue[s.state.queueCursor];
    return row ? slotById(row.slot)?.name ?? row.label : '';
  });
  const slotLabel = previewLabel(shown, rowName);
  const position = previewPosition(shown);
  const counter = (!staging && songPosition) || slideCounter(position);
  const owner = usePreviewOwner((s) => s.owner);
  const ownerImpl = owner?.impl();
  const owned = Boolean(ownerImpl?.owns?.(shown));
  const styleControls = owned ? ownerImpl?.style?.() : null;
  const [styleOpen, setStyleOpen] = useState(false);
  // Prev and Next step the staged slide in the STAGED view, and the one on air in the LIVE view. A module that owns the slide steps itself.
  const lineupOnAir = useLive((s) => Boolean(s.state.pw?.onAir));
  const steps =
    owned && ownerImpl?.step
      ? { back: position ? position.index > 0 : true, next: position ? position.index < position.total - 1 : true }
      : lineupOnAir && !staging
        ? { back: true, next: true }
        : stagedSteps(shown);
  const sendable = staging && canSendLive(projector);
  // A row staged from the planner shows here until something else goes live, so it never lingers as a stale preview.
  const firstKey = useRef(liveKey);
  useEffect(() => {
    if (liveKey !== firstKey.current) setUi({ stagePeek: false });
    firstKey.current = liveKey;
  }, [liveKey]);
  const pickMode = (next: PreviewMode) => setUi(choosePreviewMode(next, useLive.getState().state.projector));
  // The lock pins the header open. It does not freeze the picture, which keeps following the output.
  const [headerPinned, setHeaderPinned] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [rect, setRect] = useState<Rect>(savedRect);
  // The latest rectangle, read when a drag or resize ends, so the saved value is the one on screen.
  const latest = useRef(rect);  // The drag and resize in progress: where the pointer started, and the rectangle at that moment.
  const drag = useRef<{ px: number; py: number; start: Rect } | null>(null);
  const resize = useRef<{ corner: Corner; px: number; py: number; start: Rect } | null>(null);

  /** Starts a drag from the header, unless the press was on one of its buttons. */
  const startDrag = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { px: e.clientX, py: e.clientY, start: rect };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  /** Moves the panel with the pointer, kept on screen so its header can always be reached. */
  const moveDrag = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const x = d.start.x + e.clientX - d.px;
    const y = d.start.y + e.clientY - d.py;
    const next = {
      ...d.start,
      x: Math.min(Math.max(x, 0), window.innerWidth - 120),
      y: Math.min(Math.max(y, 0), window.innerHeight - 48),
    };
    latest.current = next;
    setRect(next);
  };

  const endDrag = () => {
    if (drag.current) saveRect(latest.current);
    drag.current = null;
  };

  const startResize = (corner: Corner, e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    resize.current = { corner, px: e.clientX, py: e.clientY, start: rect };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveResize = (e: PointerEvent<HTMLSpanElement>) => {
    const r = resize.current;
    if (!r) return;
    const next = resizedRect(r.start, r.corner, e.clientX - r.px, e.clientY - r.py);
    latest.current = next;
    setRect(next);
  };

  const endResize = () => {
    if (resize.current) saveRect(latest.current);
    resize.current = null;
  };

  // The window can change size while the panel is open: the panel is kept on screen, and not larger than the window allows.
  useEffect(() => {
    const onWindowResize = () =>
      setRect((r) => {
        const { w, h } = fitSize(r.w, r.h);
        return { ...clampToScreen(r.x, r.y, w, h), w, h };
      });
    window.addEventListener('resize', onWindowResize);
    return () => window.removeEventListener('resize', onWindowResize);
  }, []);

  const frame: CSSProperties = { left: rect.x, top: rect.y, width: rect.w, height: rect.h };

  return (
    <section
      aria-label="Live preview"
      style={frame}
      className="group fixed z-50 flex flex-col overflow-hidden rounded-xl border border-[rgba(255,255,255,0.12)] bg-surface shadow-[0_24px_60px_rgba(0,0,0,0.78)]"
    >
      {/* The header is a band of its own, above the picture, so the picture (and its text) never sits under it. */}
      <header
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="flex h-14 shrink-0 @container cursor-move select-none items-center justify-between gap-3 border-b border-line bg-panel px-3"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Eye size={16} className="shrink-0 text-accent" aria-hidden />
          {/* In a narrow panel the title gives its room to the badges and the slot. Screen readers still hear it. */}
          <div className="flex min-w-0 flex-col @max-[640px]:sr-only">
            <h2 className="text-[11px] font-semibold tracking-wider text-fg/70 uppercase">Preview</h2>
            <span className="text-[11px] text-muted">{staging ? 'Staged' : 'Live'}</span>
          </div>
          {/* The status: a breathing gold badge while the output is live, a steady one while staged or paused, a muted one while it is off.
              While the projector is paused, the audience keeps the frame on air; edits show here only, until it resumes. */}
          <span
            role="status"
            title={badge.label}
            className={`inline-flex min-w-0 items-center truncate rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider uppercase ${
              badge.id === 'live'
                ? 'live-breathe border-accent/50 bg-accent/20 text-accent shadow-lg shadow-black/50'
                : badge.id === 'off'
                  ? 'border-line bg-panel-2/80 text-faint'
                  : badge.id === 'paused'
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-info/50 bg-info/15 text-info'
            }`}
          >
            {badge.id === 'live' && (
              <span className="relative mr-1.5 inline-flex size-2 shrink-0 items-center justify-center" aria-hidden>
                <span className="absolute size-2 animate-ping rounded-full bg-accent" />
                <span className="relative size-2 rounded-full bg-accent" />
              </span>
            )}
            {badge.label}
          </span>
          {/* STAGED shows what a module staged; LIVE mirrors the projector. Staged is unavailable while nothing is staged. */}
          <div role="group" aria-label="Preview view" className="inline-flex shrink-0 overflow-hidden rounded-md border border-line text-[10px] font-extrabold tracking-wider uppercase">
            <button
              type="button"
              aria-pressed={staging}
              disabled={!hasStagedItem(projector)}
              onClick={() => pickMode('staged')}
              title={hasStagedItem(projector) ? 'Show the staged slides' : 'Nothing is staged'}
              className={`focus-inset px-2 py-1 transition disabled:cursor-default disabled:opacity-40 ${staging ? 'bg-info/20 text-info' : 'text-muted hover:bg-fg/10'}`}
            >
              Staged
            </button>
            <button
              type="button"
              aria-pressed={!staging}
              onClick={() => pickMode('live')}
              title="Mirror the live projector"
              className={`focus-inset border-l border-line px-2 py-1 transition ${!staging ? 'bg-accent/20 text-accent' : 'text-muted hover:bg-fg/10'}`}
            >
              Live
            </button>
          </div>
          {blackout && !staging && (
            <span
              role="status"
              title="The audience screens are black."
              className="inline-flex shrink-0 items-center rounded-full border border-white/70 bg-crimson px-2.5 py-0.5 text-xs font-extrabold tracking-wider text-white uppercase"
            >
              Blackout
            </span>
          )}
        </div>

        <div className="flex min-w-0 items-center gap-2">
          {/* The slot or item the picture belongs to, and where it is in its slides. */}
          {slotLabel && (
            <span className="flex min-w-0 items-center gap-1 text-[11px] font-bold text-fg/80" title={slotLabel}>
              <span className="truncate">{slotLabel}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => setHeaderPinned((pinned) => !pinned)}
            aria-pressed={headerPinned}
            aria-label="Pin the header"
            title="The header stays above the picture"
            className={headerPinned ? PINNED_ICON : ICON}
          >
            {headerPinned ? <Lock size={15} aria-hidden /> : <Unlock size={15} aria-hidden />}
          </button>
          <button type="button" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? 'Show preview' : 'Hide preview'} title={collapsed ? 'Show preview' : 'Hide preview'} className={ICON}>
            <Minus size={15} aria-hidden />
          </button>
          <button type="button" onClick={() => setUi({ previewOpen: false })} aria-label="Close preview" title="Close preview" className={ICON}>
            <X size={15} aria-hidden />
          </button>
        </div>
      </header>

      {/* The picture sits under the header and keeps its 16:9 shape, centred. It is the projector itself, live, so it matches the output,
          except under Blackout, where it keeps the slide on show for the operator. */}
      {!collapsed && (
        <div className="relative flex min-h-0 flex-1 items-center justify-center [container-type:size]">
          <div className="relative overflow-hidden" style={{ width: 'min(100cqw, calc(100cqh * 16 / 9))', height: 'min(100cqh, calc(100cqw * 9 / 16))' }}>
            <ProjectorView mirror embedded forceLive={!staging} ignoreBlackout={staging} />
            {/* Hairlines over the stage's top and bottom, so a dark slide stands apart from the window. Laid over it, so the picture keeps its size. */}
            <span aria-hidden className="pointer-events-none absolute inset-0 z-30 border-y border-[rgba(255,255,255,0.12)]" />
          </div>
        </div>
      )}

      {!collapsed && (
        <footer className="flex h-12 shrink-0 items-center justify-between gap-2 border-t border-line bg-panel px-6">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => void stepPreview(shown, -1, mode)} disabled={!steps.back} title={staging ? 'Previous staged slide' : 'Previous live slide'} className={STEP}>
              <ChevronLeft size={13} aria-hidden />
              Prev
            </button>
            <button type="button" onClick={() => void stepPreview(shown, 1, mode)} disabled={!steps.next} title={staging ? 'Next staged slide' : 'Next live slide'} className={STEP}>
              Next
              <ChevronRight size={13} aria-hidden />
            </button>
          </div>
          <span role="status" className="min-w-0 truncate font-mono text-[11px] text-muted tabular-nums">{counter}</span>
          <div className="flex items-center gap-1.5">
            {styleControls && (
              <button type="button" onClick={() => setStyleOpen((open) => !open)} aria-expanded={styleOpen} title="Slide style" className={STEP}>
                <SlidersHorizontal size={13} aria-hidden />
                Style
              </button>
            )}
          <button
            type="button"
            onClick={() => sendLive(slotLabel, shown)}
            disabled={!sendable}
            title={paused ? 'The projector is paused' : staging ? 'Put the staged slide on air' : 'Already live'}
            className={`${STEP} border-accent/50 bg-accent/20`}
          >
            <Send size={13} aria-hidden />
            Send Live
          </button>
          </div>
        </footer>
      )}
      {!collapsed && styleOpen && styleControls && (
        <div className="flex max-h-[40%] shrink-0 flex-col gap-3 overflow-y-auto border-t border-line bg-panel p-3">{styleControls}</div>
      )}

      {/* For the operator only: this panel is not part of any audience output. */}
      {!collapsed && missingPsalmResponse(shown) && (
        <p role="status" className="flex shrink-0 items-center justify-center gap-1.5 border-t border-warn/40 bg-warn/10 px-6 py-1 text-[11px] font-bold text-warn">
          <AlertTriangle size={12} aria-hidden className="shrink-0" />
          <span className="truncate">No R. response saved — add in Planner card</span>
        </p>
      )}

      {/* One grip per corner: each resizes from that corner, with the edges opposite it held in place. */}
      {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
        <Grip key={corner} corner={corner} onDown={startResize} onMove={moveResize} onUp={endResize} />
      ))}
    </section>
  );
}
