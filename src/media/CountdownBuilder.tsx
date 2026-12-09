import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Play, Square, X } from 'lucide-react';
import type { MediaFrame } from '../../shared/live.js';
import { isAnyOutputLive } from '../../shared/live.js';
import {
  COUNTDOWN_DEFAULT_MINUTES,
  COUNTDOWN_DEFAULT_TITLE,
  COUNTDOWN_PRESET_MINUTES,
  COUNTDOWN_TITLE_MAX,
  countdownFrame,
  type CountdownFrame,
} from '../../shared/countdown.js';
import { NO_DRAG, TITLE_BAR_CLEARANCE } from '../components/appRegion';
import { CountdownFace } from '../output/CountdownFace';
import { dispatch, useLive } from '../live/store';
import { turnOnProjectorAndGo } from '../live/startup';
import { setUi, useUi } from '../state/ui';
import { EditedMediaRenderer } from './EditedMediaRenderer';

const PREFS_KEY = 'apccmma.media.countdown';

const readPrefs = (): { title: string; minutes: number } => {
  const fallback = { title: COUNTDOWN_DEFAULT_TITLE, minutes: COUNTDOWN_DEFAULT_MINUTES };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as { title?: unknown; minutes?: unknown } | null;
    return {
      title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title : fallback.title,
      minutes: COUNTDOWN_PRESET_MINUTES.includes(Number(raw?.minutes)) ? Number(raw?.minutes) : fallback.minutes,
    };
  } catch {
    return fallback;
  }
};

/**
 * Puts the countdown on the projector over the staged background, which goes live with it. With no output live the operator is asked to turn
 * the projector on first, as for any live launch; the clock starts when it goes up, not while the question is open.
 */
function startCountdown(title: string, minutes: number) {
  const go = () => {
    dispatch({ type: 'background/take' });
    dispatch({ type: 'projector/show', frame: countdownFrame({ title, minutes }), source: 'DIRECT_DECK' });
  };
  if (isAnyOutputLive(useLive.getState().state) || useUi.getState().projectorPromptChoice === 'skip') return go();
  setUi({
    projectorPrompt: {
      label: title,
      turnOnAndGo: () => {
        setUi({ projectorPrompt: null });
        turnOnProjectorAndGo(go);
      },
      skip: () => {
        setUi({ projectorPrompt: null, projectorPromptChoice: 'skip' });
        go();
      },
    },
  });
}

/** The background as the countdown will have it: the media with its Studio edits and this showing's dimmer. */
function Backdrop({ media }: { media: MediaFrame | null }) {
  if (!media) return null;
  return (
    <>
      <EditedMediaRenderer key={media.src} mediaType={media.mediaType} src={media.src} edit={media.edit ?? null} className="absolute inset-0" />
      <div aria-hidden className="absolute inset-0 bg-black" style={{ opacity: media.tint ?? 0 }} />
    </>
  );
}

/** A 16:9 picture of the countdown over a background. */
function CountdownPreview({ frame, background }: { frame: CountdownFrame; background: MediaFrame | null }) {
  return (
    <div className="slide-face relative aspect-video overflow-hidden rounded-md border border-line bg-black [container-type:size]">
      <Backdrop media={background} />
      <div className="absolute inset-0 flex items-center justify-center">
        <CountdownFace frame={frame} />
      </div>
    </div>
  );
}

/** The "+ New Countdown" dialog: a length, a title, a live preview over the staged background, and Start. */
export function CountdownBuilder({ onClose }: { onClose: () => void }) {
  const [prefs, setPrefs] = useState(readPrefs);
  const background = useLive((s) => s.state.projector.background);
  const onAir = useLive((s) => s.state.projector.live);
  const paused = useLive((s) => s.state.projector.paused);
  const running = onAir.kind === 'countdown';

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* the choice is simply not remembered */
    }
  }, [prefs]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The preview shows the length and title being chosen, standing still (a countdown already up is shown on the Media page): the clock only runs once it is on the projector.
  const draft = countdownFrame({ title: prefs.title, minutes: prefs.minutes });
  const still: CountdownFrame = { ...draft, endsAt: Number.MAX_SAFE_INTEGER };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="countdown-builder-title"
      style={{ top: TITLE_BAR_CLEARANCE, ...NO_DRAG }}
      className="fixed right-0 bottom-0 left-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()} className="flex max-h-full w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-xl border border-accent/40 bg-surface p-5 shadow-2xl">
        <header className="flex items-center justify-between gap-3">
          <h2 id="countdown-builder-title" className="text-lg font-bold tracking-tight text-fg">
            New Countdown
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-md border border-fg/20 text-muted hover:text-fg">
            <X size={16} aria-hidden />
          </button>
        </header>

        <div role="radiogroup" aria-label="Countdown length" className="flex gap-2">
          {COUNTDOWN_PRESET_MINUTES.map((minutes) => (
            <button
              key={minutes}
              type="button"
              role="radio"
              aria-checked={prefs.minutes === minutes}
              onClick={() => setPrefs((p) => ({ ...p, minutes }))}
              className={`h-9 flex-1 rounded-md border text-xs font-extrabold transition ${
                prefs.minutes === minutes ? 'border-accent bg-accent text-on-accent' : 'border-fg/15 bg-panel-2 text-fg/80 hover:text-fg'
              }`}
            >
              {minutes} min
            </button>
          ))}
        </div>

        <label className="flex flex-col gap-1.5 text-xs text-fg/70">
          Title
          <input
            autoFocus
            value={prefs.title}
            maxLength={COUNTDOWN_TITLE_MAX}
            placeholder={COUNTDOWN_DEFAULT_TITLE}
            onChange={(e) => setPrefs((p) => ({ ...p, title: e.target.value }))}
            className="h-9 rounded-md border border-fg/15 bg-panel-2 px-3 text-sm text-fg outline-none focus:border-accent"
          />
        </label>

        <CountdownPreview frame={still} background={background.staged ?? background.live} />

        <p className="text-[11px] leading-snug text-faint">
          {paused
            ? 'The projector is paused: the countdown waits until you resume.'
            : running
              ? 'A countdown is on the screen. Starting again replaces it.'
              : background.staged || background.live
                ? `Starts over "${(background.staged ?? background.live)!.title}". Change the background any time; the clock keeps running.`
                : 'No background is staged, so it starts on a plain screen. Stage one from the library to put it behind the clock.'}
        </p>

        <div className="flex justify-end gap-2">
          {running && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'projector/clear' })}
              className="flex h-10 items-center gap-2 rounded-md border border-fg/20 px-4 text-xs font-extrabold tracking-wider text-fg uppercase hover:bg-fg/10"
            >
              <Square size={13} aria-hidden /> Stop countdown
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              startCountdown(draft.title, prefs.minutes);
              onClose();
            }}
            className="flex h-10 items-center gap-2 rounded-md border border-danger bg-danger px-4 text-xs font-extrabold tracking-wider text-white uppercase hover:brightness-110"
          >
            <Play size={13} aria-hidden /> Start on projector
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
