import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { dispatch, useLive } from '../live/store';
import { setUi, useUi, type ViewKey } from '../state/ui';
import { NO_DRAG } from '../components/appRegion';
import { FramePreview } from '../output/ProjectorView';
import { stepLive } from '../praise-worship/live';
import { massShowing, stepMass } from '../golive/massLive';
import { goToView } from '../golive/leaveGuard';
import { useQuickLivePreview } from '../golive/quickLiveSession';
import { useGoLiveT } from '../golive/strings';
import { useT } from '../i18n/strings';
import { BTN, BTN_DANGER_ACTIVE, BTN_PRIMARY, EYEBROW, MONITOR } from '../golive/console/styles';

/** The liturgy pages that keep the live mini screen. Go Live has its own Program monitor and floating Program. */
export const LIVE_DOCK_VIEWS: readonly ViewKey[] = ['rosary', 'lectionary', 'bible', 'lyrics', 'notes'];

const SM = '!h-7 !px-2 !text-[11px] no-drag';
/** Back, Next and Blackout: as narrow as the window buttons, but the full 36px high, since they are pressed mid-service. */
const LIVE = '!px-2 !text-[11px] no-drag';

/** Where the operator last left the dock, as its distance from the window's right and bottom edges. It reopens exactly there. */
const POSITION_KEY = 'apcc_live_dock_position';
/** Clear of the right-hand edge tabs, and of the bottom action bars of the liturgy pages (Take Live, Next, Save). */
const DEFAULT_OFFSET = { right: 64, bottom: 96 };
/** Gap kept between the dock and the window's edge, so it can never be dragged out of reach. */
const EDGE = 8;

type Offset = { right: number; bottom: number };

function loadOffset(): Offset {
  try {
    const saved = JSON.parse(localStorage.getItem(POSITION_KEY) ?? 'null') as Partial<Offset> | null;
    if (saved && Number.isFinite(saved.right) && Number.isFinite(saved.bottom)) return { right: saved.right as number, bottom: saved.bottom as number };
  } catch {
    /* an unreadable saved position falls back to the default */
  }
  return DEFAULT_OFFSET;
}

/**
 * The dock's offset, and the pointer handlers that drag it by its title bar. Dragged over a control it would cover (Clear, Take Live), the
 * operator simply moves it. The offset is clamped to the window each time, so a smaller window never strands it off-screen.
 */
function useDockPosition() {
  const [offset, setOffset] = useState<Offset>(loadOffset);
  const box = useRef<HTMLElement | null>(null);
  const drag = useRef<{ x: number; y: number; start: Offset } | null>(null);
  const clamp = (o: Offset): Offset => {
    const w = box.current?.offsetWidth ?? 356;
    const h = box.current?.offsetHeight ?? 260;
    return {
      right: Math.min(Math.max(EDGE, o.right), Math.max(EDGE, window.innerWidth - w - EDGE)),
      bottom: Math.min(Math.max(EDGE, o.bottom), Math.max(EDGE, window.innerHeight - h - EDGE)),
    };
  };
  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button') || e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, start: offset };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d) setOffset(clamp({ right: d.start.right - (e.clientX - d.x), bottom: d.start.bottom - (e.clientY - d.y) }));
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify(offset));
    } catch {
      /* the position is only a convenience */
    }
  };
  // A smaller window pulls the dock back in.
  useEffect(() => {
    const onResize = () => setOffset((o) => clamp(o));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const style: CSSProperties = { ...NO_DRAG, right: offset.right, bottom: offset.bottom };
  return { box, style, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } };
}

/** Whether a dialog (anything marked aria-modal) is open. Polled, as a dialog can open from any page without telling this component. */
function useDialogOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const read = () => setOpen(document.querySelector('[aria-modal="true"]') !== null);
    read();
    const timer = window.setInterval(read, 500);
    return () => window.clearInterval(timer);
  }, []);
  return open;
}

/** Steps whatever is on air: the Praise & Worship lineup, the Holy Mass lineup, or the projector's own slides. */
function stepLiveSlides(delta: 1 | -1) {
  const live = useLive.getState().state;
  if (live.pw?.onAir) void stepLive(delta);
  else if (massShowing(live)) void stepMass(delta);
  else dispatch({ type: 'projector/step', delta });
}

/**
 * The live mini screen on the liturgy pages (Rosary, Lectionary, Bible, Song Lyrics). Whenever something is on air it shows the slide in the
 * bottom-right corner, updating the moment TAKE LIVE is pressed, with Back, Next and Blackout under it. Clicking the screen goes to Go Live.
 * Hide folds it into a small bar, and stays folded across pages. It sits above the pages' own bottom action bars so it never covers TAKE LIVE,
 * and it steps aside for a dialog, the Quick-Live popup, the floating PREVIEW panel and the right-hand edge tabs. No-drag and no drag-scroll
 * throughout, as anything over the window is.
 */
export function LiveDock() {
  const t = useGoLiveT();
  const tNav = useT();
  const view = useUi((s) => s.view);
  const hidden = useUi((s) => s.liveDockHidden);
  const previewOpen = useUi((s) => s.previewOpen);
  const paletteOpen = useUi((s) => s.paletteOpen);
  const fullscreen = useUi((s) => s.goLiveFullscreen);
  const quickLive = useQuickLivePreview((s) => s.session !== null);
  const dialog = useDialogOpen();
  // Over the web page of Find Lyrics the dock would hide it; the top bar keeps the live controls there.
  const finding = useUi((s) => s.findLyrics?.view === s.view);
  const frame = useLive((s) => s.state.projector.live);
  const onAir = useLive((s) => {
    const live = s.state;
    return (live.outputs.projector && live.projector.live.kind !== 'idle') || live.pw?.onAir === true || massShowing(live);
  });
  const blackout = useLive((s) => s.state.projector.live.kind === 'blackout');
  const textHidden = useLive((s) => s.state.projector.textHidden === true);
  const position = useDockPosition();

  if (finding || !LIVE_DOCK_VIEWS.includes(view) || !onAir || previewOpen || quickLive || dialog || paletteOpen || fullscreen) return null;

  const place = 'no-drag fixed z-30 rounded-xl border border-line-strong bg-surface shadow-2xl';

  if (hidden) {
    return createPortal(
      <aside ref={(el) => { position.box.current = el; }} aria-label={t('consoleMiniBarLabel')} style={position.style} data-live-dock="hidden" data-no-drag-scroll className={`${place} flex items-center gap-2.5 px-3 py-2`}>
        <span className={`${EYEBROW} text-accent`}>{t('consoleMiniTitle')}</span>
        <button type="button" style={NO_DRAG} onClick={() => setUi({ liveDockHidden: false })} className={`${BTN_PRIMARY} ${SM}`}>
          {t('consoleMiniUnhide')}
        </button>
      </aside>,
      document.body,
    );
  }

  return createPortal(
    <aside
      ref={(el) => { position.box.current = el; }}
      aria-label={t('consoleMiniLabel')}
      style={position.style}
      data-live-dock="shown"
      data-no-drag-scroll
      className={`${place} flex w-[356px] max-w-[calc(100vw-6rem)] flex-col gap-2 p-3 short:w-[288px] short:gap-1.5 short:p-2`}
    >
      {/* The title bar is the handle: drag it to move the dock off whatever it covers. */}
      <div {...position.handlers} title="Drag to move" className="flex cursor-grab touch-none items-center justify-between gap-2 active:cursor-grabbing">
        <span className={`${EYEBROW} text-accent`}>{t('consoleMiniTitle')}</span>
        <button type="button" style={NO_DRAG} onClick={() => setUi({ liveDockHidden: true })} className={`${BTN} ${SM}`}>
          {t('consoleMiniHide')}
        </button>
      </div>
      <button
        type="button"
        style={NO_DRAG}
        onClick={() => goToView('goLive')}
        title={tNav('nav.goLive')}
        aria-label={tNav('nav.goLive')}
        className="block cursor-pointer rounded-lg text-left focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
      >
        <div className={`slide-face ${MONITOR}`} aria-hidden>
          <FramePreview frame={frame} />
          {blackout ? (
            <div className="absolute inset-0 z-30 grid place-items-center bg-black text-[11px] font-bold text-danger">{t('consoleBlackoutOverlay')}</div>
          ) : textHidden ? (
            <div className="absolute inset-x-0 top-0 z-30 bg-black/80 py-0.5 text-center text-[10px] font-bold text-warn">{t('consoleHiddenOverlay')}</div>
          ) : null}
        </div>
      </button>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button type="button" style={NO_DRAG} onClick={() => stepLiveSlides(-1)} className={`${BTN} ${LIVE}`}>
            {t('consoleMiniBack')}
          </button>
          <button type="button" style={NO_DRAG} onClick={() => stepLiveSlides(1)} className={`${BTN_PRIMARY} ${LIVE}`}>
            {t('consoleMiniNext')}
          </button>
        </div>
        <button
          type="button"
          style={NO_DRAG}
          aria-pressed={blackout}
          onClick={() => dispatch({ type: 'projector/blackout' })}
          className={`${blackout ? BTN_DANGER_ACTIVE : BTN} ${LIVE}`}
        >
          {t('consoleMiniBlackout')}
        </button>
      </div>
    </aside>,
    document.body,
  );
}
