import { useEffect, useRef, useState } from 'react';
import { Repeat } from 'lucide-react';
import {
  AUTO_ADVANCE_INTERVALS,
  AUTO_ADVANCE_OFF,
  autoAdvanceDue,
  autoAdvanceNext,
  autoAdvanceReducer,
  autoAdvanceRemaining,
  type AutoAdvanceAction,
  type AutoAdvanceState,
} from '../../../shared/golive-quick.js';
import { useGoLiveT } from '../strings';

export interface AutoAdvance {
  state: AutoAdvanceState;
  /** Whole seconds to the next step while running, else null. */
  remaining: number | null;
  /** The item has two or more slides and the run is on air: the loop can run. */
  available: boolean;
  set: (seconds: number) => void;
  resume: () => void;
}

/**
 * Auto-Advance for one console: steps the item on air (`scope`) through its slides every 8, 12 or 15 seconds and loops back to its first
 * slide, for hands-free announcement or welcome rotation. A step the operator makes (any change of `index` the loop did not make) or a change of
 * item pauses it, as does the run leaving the screen (`active` false). The interval is kept, so Resume picks it up. State is the component's
 * own: leaving the console turns it off.
 */
export function useAutoAdvance({ scope, index, count, active, goTo }: { scope: string | null; index: number; count: number; active: boolean; goTo: (i: number) => void }): AutoAdvance {
  const [state, setState] = useState<AutoAdvanceState>(AUTO_ADVANCE_OFF);
  const [now, setNow] = useState(() => Date.now());
  const act = (action: AutoAdvanceAction) => setState((s) => autoAdvanceReducer(s, action, Date.now()));
  const latest = useRef({ state, index, count, active, goTo });
  latest.current = { state, index, count, active, goTo };
  // The slide the loop itself asked for, so its own step is never mistaken for the operator's.
  const expected = useRef<number | null>(null);
  const lastIndex = useRef(index);

  useEffect(() => act({ type: 'scope', scope }), [scope]);
  useEffect(() => {
    if (!active) act({ type: 'pause' });
  }, [active]);
  useEffect(() => {
    if (index === lastIndex.current) return;
    lastIndex.current = index;
    const ours = expected.current === index;
    expected.current = null;
    if (!ours) act({ type: 'manual' });
  }, [index]);

  useEffect(() => {
    if (!state.running) return;
    const id = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      const l = latest.current;
      if (!autoAdvanceDue(l.state, at)) return;
      const next = l.active ? autoAdvanceNext(l.index, l.count) : null;
      if (next === null) {
        act({ type: 'pause' });
        return;
      }
      expected.current = next;
      act({ type: 'advanced' });
      l.goTo(next);
    }, 250);
    return () => window.clearInterval(id);
  }, [state.running]);

  return {
    state,
    remaining: autoAdvanceRemaining(state, now),
    available: active && count >= 2,
    set: (seconds) => {
      setNow(Date.now());
      act({ type: 'set', seconds, scope });
    },
    resume: () => {
      setNow(Date.now());
      act({ type: 'resume', scope });
    },
  };
}

/** The transport bar's Auto-Advance toggle: Off / 8s / 12s / 15s, with the countdown, or Paused and Resume. */
export function AutoAdvanceControl({ auto }: { auto: AutoAdvance }) {
  const t = useGoLiveT();
  const { state, remaining, available } = auto;
  const paused = state.seconds > 0 && !state.running;
  return (
    <div className="flex items-center gap-1.5" data-auto-advance>
      <span className="flex items-center gap-1 text-[11px] font-semibold text-muted" title={t('autoAdvanceTip')}>
        <Repeat size={12} aria-hidden className={state.running ? 'text-accent' : ''} />
        {t('autoAdvance')}
      </span>
      <div
        role="radiogroup"
        aria-label={t('autoAdvance')}
        title={available ? t('autoAdvanceTip') : t('autoAdvanceOneSlide')}
        className="flex h-8 overflow-hidden rounded-lg border border-line text-[11px] font-bold"
      >
        {AUTO_ADVANCE_INTERVALS.map((seconds, i) => {
          const on = state.seconds === seconds;
          return (
            <button
              key={seconds}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={seconds > 0 && !available}
              onClick={() => auto.set(seconds)}
              className={`px-2 transition focus-visible:bg-accent/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40 ${i > 0 ? 'border-l border-line' : ''} ${
                on ? (seconds > 0 && paused ? 'bg-warn/15 text-warn' : 'bg-accent/20 text-accent') : 'text-muted hover:bg-fg/10'
              }`}
            >
              {seconds === 0 ? t('autoAdvanceOff') : t('autoAdvanceSeconds', { n: seconds })}
            </button>
          );
        })}
      </div>
      {state.running && remaining !== null && (
        <span className="font-mono text-[11px] text-accent tabular-nums" aria-live="off">
          {t('autoAdvanceIn', { n: remaining })}
        </span>
      )}
      {paused && (
        <button
          type="button"
          disabled={!available}
          onClick={auto.resume}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-warn/60 bg-warn/10 px-2 text-[11px] font-semibold text-warn transition hover:bg-warn/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t('autoAdvancePaused')} · {t('autoAdvanceResume')}
        </button>
      )}
    </div>
  );
}

/**
 * The toggle with its own loop, as the transport bar carries it: `scope` is the item on air, `index` and `count` its slide and how many it has,
 * `active` whether the run has the screen, and `goTo` steps it to a slide of that item.
 */
export function AutoAdvanceToggle(props: { scope: string | null; index: number; count: number; active: boolean; goTo: (i: number) => void }) {
  const auto = useAutoAdvance(props);
  return <AutoAdvanceControl auto={auto} />;
}
