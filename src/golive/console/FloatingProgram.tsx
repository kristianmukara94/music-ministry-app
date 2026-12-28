import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useLive } from '../../live/store';
import { NO_DRAG } from '../../components/appRegion';
import { miniScreenShown } from '../../../shared/stage-cue.js';
import { useQuickLivePreview } from '../quickLiveSession';
import { useGoLiveT } from '../strings';
import { consoleOutputActions } from './TransportBar';
import { BTN, BTN_DANGER_ACTIVE, BTN_PRIMARY, EYEBROW, MONITOR } from './styles';

interface Props {
  /** The two stage monitors: the mini screen docks once their bottom edge has scrolled up past the top of the window. */
  anchor: RefObject<HTMLElement | null>;
  /** The slide on air, drawn as the program monitor draws it. */
  program: ReactNode;
  /** "03 / 12", or null for an item of one slide. */
  counter: string | null;
  onBack: () => void;
  onNext: () => void;
  backDisabled: boolean;
  nextDisabled: boolean;
  /** Opens the Output Preview Editor on the slide on air. */
  onEdit: (() => void) | null;
  /** True while the console has a dialog of its own open: the mini screen steps aside. */
  suspended?: boolean;
  /** The run is on air: the title reads Program · Live. Standing by, it says so instead of claiming the screen. */
  live?: boolean;
}

const SM = '!h-7 !px-2 !text-[11px] no-drag';
/** Back, Next, Edit and Blackout: as narrow as the window buttons, but the full 36px high, since they are pressed mid-service. */
const LIVE = '!px-2 !text-[11px] no-drag';

/** Which bottom corner the mini screen sits in. Remembered between sessions, like its Hide state is not (that one resets). */
type Side = 'left' | 'right';
const SIDE_KEY = 'apcc_floating_program_side';
/** The CSS variable the console's bottom padding reads: the mini screen's height plus its margin while it is docked, else unset. */
const CLEARANCE_VAR = '--floating-program-h';
/** Docked left, the mini screen starts at the console's own left edge (past the sidebar or its rail), published here for the class below. */
const LEFT_VAR = '--floating-program-left';

function readSide(): Side {
  try {
    return localStorage.getItem(SIDE_KEY) === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}

/**
 * The floating Program mini screen. Scrolled down to Jump to Cue or the editor, the operator still sees the slide on air in the bottom-right
 * corner, with Back, Next, Edit and Blackout under it. Hide folds it into a small bar (Program · 03 / 12) with Unhide; ↑ Main Mode scrolls
 * back up to the monitors. It steps aside while a dialog or the Quick-Live popup is open. No-drag throughout, as anything over the window is.
 */
export function FloatingProgram({ anchor, program, counter, onBack, onNext, backDisabled, nextDisabled, onEdit, suspended = false, live = true }: Props) {
  const t = useGoLiveT();
  const docked = useMonitorsScrolledAway(anchor, suspended);
  const [hidden, setHidden] = useState(false);
  const [side, setSide] = useState<Side>(readSide);
  const box = useRef<HTMLElement>(null);
  const blackout = useLive((s) => s.state.projector.live.kind === 'blackout');
  const textHidden = useLive((s) => s.state.projector.textHidden === true);
  // Docks on every Live console, the Go Live tab included: once the monitors have scrolled away (to Quick Slide Edits, say) the operator still
  // sees the slide on air. The Go Live tab used to be left out, so it never showed there while editing.

  // While docked, the console keeps its own bottom padding as tall as the mini screen, so the last cards (Secondary display, Whiteboard) can
  // always be scrolled clear of it. A resize observer follows the Hide / Unhide change in height.
  useEffect(() => {
    const el = box.current;
    if (!docked || !el) return;
    const publish = () => document.documentElement.style.setProperty(CLEARANCE_VAR, `${Math.ceil(el.getBoundingClientRect().height) + 24}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty(CLEARANCE_VAR);
    };
  }, [docked, hidden]);

  // Docked left it sits at the left edge of the console pane, so it never covers the sidebar (220px, its 56px rail, or nothing in Fullscreen Mode).
  useEffect(() => {
    const pane = anchor.current?.closest('main');
    if (!docked || side !== 'left' || !pane) return;
    const publish = () => document.documentElement.style.setProperty(LEFT_VAR, `${Math.round(pane.getBoundingClientRect().left) + 16}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(pane);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty(LEFT_VAR);
    };
  }, [anchor, docked, side]);

  if (!docked) return null;
  const flip = () => {
    const next: Side = side === 'right' ? 'left' : 'right';
    setSide(next);
    try {
      localStorage.setItem(SIDE_KEY, next);
    } catch {
      /* private mode: the side just does not persist */
    }
  };
  const toMain = () => anchor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  if (hidden) {
    return createPortal(
      <aside
        ref={box}
        aria-label={t('consoleMiniBarLabel')}
        style={NO_DRAG}
        data-floating-program="hidden"
        data-dock-side={side}
        data-no-drag-scroll
        className="no-drag fixed right-4 bottom-4 data-[dock-side=left]:right-auto data-[dock-side=left]:left-[var(--floating-program-left,1rem)] z-40 flex items-center gap-2.5 rounded-xl border border-line-strong bg-surface/95 px-3 py-2 shadow-2xl backdrop-blur"
      >
        <span className="font-mono text-[11px] text-fg/85 tabular-nums">{t('consoleMiniBar', { pos: counter ?? '—' })}</span>
        <button type="button" style={NO_DRAG} onClick={() => setHidden(false)} className={`${BTN_PRIMARY} ${SM}`}>
          {t('consoleMiniUnhide')}
        </button>
        <button type="button" style={NO_DRAG} onClick={toMain} className={`${BTN} ${SM}`}>
          {t('consoleMiniMain')}
        </button>
      </aside>,
      document.body,
    );
  }

  return createPortal(
    <aside
      ref={box}
      aria-label={t('consoleMiniLabel')}
      style={NO_DRAG}
      data-floating-program="shown"
      data-dock-side={side}
      data-no-drag-scroll
      className="no-drag fixed right-4 bottom-4 data-[dock-side=left]:right-auto data-[dock-side=left]:left-[var(--floating-program-left,1rem)] z-40 flex w-[356px] max-w-[calc(100vw-2rem)] flex-col gap-2.5 rounded-xl border border-line-strong bg-surface/95 p-3 shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className={`${EYEBROW} ${live ? 'text-accent' : 'text-muted'}`}>{t(live ? 'consoleMiniTitle' : 'consoleMiniStandby')}</span>
          {counter && <span className="font-mono text-[11px] text-muted tabular-nums">{counter}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            style={NO_DRAG}
            onClick={flip}
            aria-label={t(side === 'right' ? 'consoleMiniDockLeft' : 'consoleMiniDockRight')}
            title={t(side === 'right' ? 'consoleMiniDockLeft' : 'consoleMiniDockRight')}
            data-dock-toggle
            className={`${BTN} ${SM}`}
          >
            <span aria-hidden>{side === 'right' ? '◧' : '◨'}</span>
          </button>
          <button type="button" style={NO_DRAG} onClick={() => setHidden(true)} className={`${BTN} ${SM}`}>
            {t('consoleMiniHide')}
          </button>
          <button type="button" style={NO_DRAG} onClick={toMain} className={`${BTN} ${SM}`}>
            {t('consoleMiniMain')}
          </button>
        </div>
      </div>
      <div className={`slide-face ${MONITOR}`} aria-hidden>
        {program}
        {blackout ? (
          <div className="absolute inset-0 z-30 grid place-items-center bg-black text-[11px] font-bold text-danger">{t('consoleBlackoutOverlay')}</div>
        ) : textHidden ? (
          <div className="absolute inset-x-0 top-0 z-30 bg-black/80 py-0.5 text-center text-[10px] font-bold text-warn">{t('consoleHiddenOverlay')}</div>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button type="button" style={NO_DRAG} disabled={backDisabled} onClick={onBack} className={`${BTN} ${LIVE}`}>
            {t('consoleMiniBack')}
          </button>
          <button type="button" style={NO_DRAG} disabled={nextDisabled} onClick={onNext} className={`${BTN_PRIMARY} ${LIVE}`}>
            {t('consoleMiniNext')}
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" style={NO_DRAG} disabled={!onEdit} onClick={onEdit ?? undefined} className={`${BTN} ${LIVE}`}>
            {t('consoleMiniEdit')}
          </button>
          <button type="button" style={NO_DRAG} aria-pressed={blackout} aria-keyshortcuts="B" onClick={consoleOutputActions.blackout} className={`${blackout ? BTN_DANGER_ACTIVE : BTN} ${LIVE}`}>
            {t('consoleMiniBlackout')}
          </button>
        </div>
      </div>
    </aside>,
    document.body,
  );
}

/**
 * Whether the monitors have scrolled up out of sight (their bottom edge above the dock threshold), read on every scroll of any scrolling box
 * (the console scrolls inside the operator window's main pane, not the window) and on resize. False while `suspended`, while any dialog is
 * open, and while the Quick-Live popup is up.
 */
function useMonitorsScrolledAway(anchor: RefObject<HTMLElement | null>, suspended: boolean): boolean {
  const quickLive = useQuickLivePreview((s) => s.session !== null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const read = () => {
      const el = anchor.current;
      const blocked = suspended || quickLive || document.querySelector('[aria-modal="true"]') !== null;
      setAway(el ? miniScreenShown({ monitorsBottom: el.getBoundingClientRect().bottom, blocked }) : false);
    };
    read();
    // Capture, so a scroll inside the main pane (which does not bubble) is heard too.
    window.addEventListener('scroll', read, { capture: true, passive: true });
    window.addEventListener('resize', read);
    return () => {
      window.removeEventListener('scroll', read, { capture: true });
      window.removeEventListener('resize', read);
    };
  }, [anchor, suspended, quickLive]);
  return away;
}
