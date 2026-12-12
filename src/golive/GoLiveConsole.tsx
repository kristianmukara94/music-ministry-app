import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ClipboardList, HandHeart, Loader2, Maximize2, Minimize2, Play } from 'lucide-react';
import { plannerTabTipKey, resolveMatchingPlannerTarget } from '../../shared/planner-target.js';
import { scheduleLabel } from '../../shared/mass-schedule.js';
import { plannerT } from '../../shared/planner-i18n.js';
import { bridge } from '../live/bridge';
import { useLive } from '../live/store';
import { loadPlanToQueue } from '../planner/plan-api';
import type { PlanSummary } from '../planner/types';
import { LiveView } from '../praise-worship/LiveView';
import { endSession, goLive } from '../praise-worship/live';
import { flushSave, initPw, openSession, usePw } from '../praise-worship/store';
import type { PwSessionSummary } from '../praise-worship/types';
import { formatIsoDay } from '../state/region';
import { setUi, useUi } from '../state/ui';
import { useRegion } from '../state/useRegion';
import { MassLiveView } from './MassLiveView';
import { endMassSession, goLiveMassAt, whenLive } from './massLive';
import { onAirLabel, projectorState, runOnAir } from './onAir';
import { openMatchingPlanner } from './openPlanner';
import { useGoLiveT } from './strings';
import { EdidLockBadge } from './EdidLockBadge';
import { toggleGoLiveFullscreen } from './fullscreen';
import { WatchdogBadge } from './WatchdogBadge';
import { WhiteboardCard } from './WhiteboardCard';
import { confirmDialog } from '../components/AppDialog';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const CARD = 'rounded-[10px] border border-line bg-panel';
const LABEL = 'text-[11px] font-semibold tracking-wider text-muted uppercase';
const SELECT =
  'h-10 min-w-0 rounded-lg border border-fg/15 bg-panel-2 px-3 text-sm text-fg outline-none focus:border-accent focus:ring-1 focus:ring-accent/40 disabled:opacity-50';
const BTN_GO =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-ok bg-ok px-5 text-sm font-extrabold text-canvas shadow-md transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ok/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
/** Go Live once the picked session or plan is on air: the same place and size, red, with a breathing dot. A click ends it, after a confirm. */
const BTN_LIVE =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-danger/60 bg-danger/15 px-5 text-sm font-extrabold tracking-[0.18em] text-danger uppercase shadow-[0_0_14px_color-mix(in_oklab,var(--color-danger)_35%,transparent)] transition hover:bg-danger/25 focus-visible:ring-2 focus-visible:ring-danger/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const TAB = (on: boolean) =>
  `inline-flex h-10 items-center gap-2 rounded-md px-4 text-sm font-semibold uppercase tracking-wide transition focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none ${
    on ? 'bg-accent text-on-accent' : 'text-fg/70 hover:bg-fg/10 hover:text-fg'
  }`;
const PILL = {
  on: 'border-ok/60 bg-ok/15 text-ok',
  black: 'border-warn/60 bg-warn/15 text-warn',
  off: 'border-fg/20 bg-fg/[0.06] text-muted',
} as const;

type Tab = 'pw' | 'mass';

const pad = (n: number) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** The plan or session to offer first: the one for today, else the next one coming, else the most recent. */
function pickDefault<T extends { id: number; liturgicalDate: string }>(list: T[]): number | null {
  const iso = today();
  const todays = list.find((x) => x.liturgicalDate === iso);
  if (todays) return todays.id;
  const upcoming = list.filter((x) => x.liturgicalDate > iso).sort((a, b) => a.liturgicalDate.localeCompare(b.liturgicalDate))[0];
  return upcoming?.id ?? list[0]?.id ?? null;
}

/**
 * Go Live: one console for everything that goes on the projector. Praise & Worship runs its own live screen; the Mass runs from its queue in
 * the same layout. The Planner tab opens the Planner of the run on air (or of the active tab) on its plan, without touching the projector.
 * Picking or going live never changes a plan's or session's content.
 */
export function GoLiveConsole() {
  const t = useGoLiveT();
  const region = useRegion();
  const live = useLive((s) => s.state);
  const choice = useUi((s) => s.goLiveChoice);
  const lang = useUi((s) => s.lang);
  const fullscreen = useUi((s) => s.goLiveFullscreen);
  const loaded = usePw((s) => s.session);
  const [plans, setPlans] = useState<PlanSummary[] | null>(null);
  const [sessions, setSessions] = useState<PwSessionSummary[] | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const requested = useUi.getState().goLiveTabRequest;
    if (requested) return requested;
    const s = useLive.getState().state;
    if (s.pw?.onAir) return 'pw';
    if (s.queuePlanId != null && s.projector.source === 'MASS_QUEUE') return 'mass';
    return choice?.kind === 'mass' ? 'mass' : 'pw';
  });
  const [pickedPw, setPickedPw] = useState<number | null>(null);
  const [pickedMass, setPickedMass] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The top bar's Go Live shortcut asks for the tab of the run on air (or the one it is putting back). Taken once, then cleared.
  const tabRequest = useUi((s) => s.goLiveTabRequest);
  useEffect(() => {
    if (!tabRequest) return;
    setTab(tabRequest);
    setUi({ goLiveTabRequest: null });
  }, [tabRequest]);

  // The plans and sessions to pick from, read when Go Live opens. The libraries a session's slides need are loaded with them.
  useEffect(() => {
    void initPw();
    Promise.all([bridge.plans.list(), bridge.pw.listSessions()])
      .then(([p, s]) => {
        setPlans(p);
        setSessions(s);
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  // The first choice: what is live or loaded, then the hub's choice, then today's or the next one coming.
  useEffect(() => {
    if (!sessions || pickedPw != null) return;
    const fromState = live.pw?.sessionId ?? loaded?.id ?? (choice?.kind === 'pw' ? choice.id : null);
    setPickedPw(fromState != null && sessions.some((s) => s.id === fromState) ? fromState : pickDefault(sessions));
  }, [sessions]);
  useEffect(() => {
    if (!plans || pickedMass != null) return;
    const fromState = live.queuePlanId ?? (choice?.kind === 'mass' ? choice.id : null);
    setPickedMass(fromState != null && plans.some((p) => p.id === fromState) ? fromState : pickDefault(plans));
  }, [plans]);

  const pwSession = sessions?.find((s) => s.id === pickedPw) ?? null;
  const massPlan = plans?.find((p) => p.id === pickedMass) ?? null;
  const loadedPlan = plans?.find((p) => p.id === live.queuePlanId) ?? null;
  const pwOnAirId = live.pw?.onAir ? live.pw.sessionId : null;

  // A picked session opens straight away, so its live screen is ready to check. One that is on air is never swapped out underneath the operator.
  useEffect(() => {
    if (tab !== 'pw' || pickedPw == null || loaded?.id === pickedPw) return;
    if (pwOnAirId != null && pwOnAirId !== pickedPw) return;
    void (async () => {
      try {
        await flushSave();
        await openSession(pickedPw);
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, [tab, pickedPw]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  /** Remembers the pick, so the console offers the same plan or session when it opens again. */
  const remember = (kind: 'pw' | 'mass', id: number) => setUi({ goLiveChoice: { kind, id } });

  const goLivePw = () =>
    run(async () => {
      if (!pwSession) return;
      await flushSave();
      if (usePw.getState().session?.id !== pwSession.id) await openSession(pwSession.id);
      // The module's own Go Live: it asks before taking the projector from something else, and asks to turn the projector on.
      await goLive();
    });

  const goLiveMass = () =>
    run(async () => {
      if (!massPlan) return;
      const state = useLive.getState().state;
      const other = state.outputs.projector && state.projector.live.kind !== 'idle' && state.projector.source !== 'MASS_QUEUE';
      if (other && !(await confirmDialog(t('confirmReplace', { name: massPlan.name })))) return;
      if (state.queuePlanId !== massPlan.id) {
        await loadPlanToQueue(massPlan.id);
        await whenLive((s) => s.queuePlanId === massPlan.id);
      }
      const now = useLive.getState().state;
      const resume = now.queueCursor >= 0 && !now.queue[now.queueCursor]?.stale ? now.queueCursor : now.queue.findIndex((q) => !q.stale);
      if (resume >= 0) await goLiveMassAt(resume, massPlan.name);
    });

  // The picked session or plan is the one on air: Go Live turns into the red Live button. The views' On air badges read the same runOnAir.
  const pickedOnAir = tab === 'pw' ? runOnAir(live, 'pw', pickedPw) : tab === 'mass' && runOnAir(live, 'mass', pickedMass);
  const endPicked = async () => {
    const name = (tab === 'pw' ? pwSession?.name : massPlan?.name) ?? '';
    if (!(await confirmDialog(t('confirmEndLive', { name })))) return;
    if (tab === 'pw') endSession();
    else endMassSession();
  };

  const projector = projectorState(live);
  const onAir = onAirLabel(live.projector.live);
  const pillWord = projector === 'on' ? t('projectorOnPill') : projector === 'black' ? t('projectorBlackPill') : t('projectorOffPill');
  const dateOf = (iso: string) => formatIsoDay(iso, region);

  // The Planner tab: the Planner of the run on air, else of the active tab, on its plan. It only changes the operator's view.
  const plannerTarget = resolveMatchingPlannerTarget(live, { tab, pickedPw, pickedMass, sessions, plans });
  const plannerTip = t(plannerTabTipKey(plannerTarget));

  const pwOptions = useMemo(() => sessions ?? [], [sessions]);
  const massOptions = useMemo(() => plans ?? [], [plans]);

  return (
    <div className="@container/pw flex flex-col gap-5 p-5 pb-[calc(2.5rem+var(--floating-program-h,0px))] short:gap-3 short:p-3 short:pb-[calc(1.5rem+var(--floating-program-h,0px))]">
      {/* The console bar: what to run, what is picked, and Go live. The same bar as the Praise & Worship module. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t('consoleViews')} className="flex flex-wrap gap-1 rounded-lg border border-line bg-panel p-1">
          <button type="button" aria-current={tab === 'pw' ? 'page' : undefined} onClick={() => setTab('pw')} className={TAB(tab === 'pw')}>
            <HandHeart size={15} aria-hidden /> {t('tabPw')}
          </button>
          <button type="button" aria-current={tab === 'mass' ? 'page' : undefined} onClick={() => setTab('mass')} className={TAB(tab === 'mass')}>
            <ClipboardList size={15} aria-hidden /> {t('tabMass')}
          </button>
          <button
            type="button"
            data-testid="golive-planner-tab"
            title={plannerTip}
            aria-label={`${t('tabPlanner')}: ${plannerTip}`}
            onClick={() => openMatchingPlanner(plannerTarget)}
            className={TAB(false)}
          >
            <CalendarDays size={15} aria-hidden /> {t('tabPlanner')}
          </button>
        </nav>

        {/* Fullscreen Mode: a layout switch only. The tabs, picker and Go Live stay in this bar, and the output keeps running. */}
        <button
          type="button"
          data-testid="golive-fullscreen-toggle"
          aria-pressed={fullscreen}
          title={t(fullscreen ? 'consoleExitFullscreenTip' : 'consoleFullscreenTip')}
          onClick={toggleGoLiveFullscreen}
          className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-md border px-4 text-sm font-semibold tracking-wide uppercase transition focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none ${
            fullscreen ? 'border-accent bg-accent/15 text-accent hover:bg-accent/25' : 'border-line bg-panel text-fg/80 hover:bg-fg/10 hover:text-fg'
          }`}
        >
          {fullscreen ? <Minimize2 size={15} aria-hidden /> : <Maximize2 size={15} aria-hidden />}
          {t(fullscreen ? 'consoleExitFullscreen' : 'consoleFullscreen')}
        </button>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {tab === 'pw' ? (
              <label className="flex min-w-0 items-center gap-2">
                <span className={`${LABEL} sr-only @5xl/pw:not-sr-only`}>{t('pickSession')}</span>
                <select
                  className={`${SELECT} w-[26rem] max-w-[38vw]`}
                  title={pwSession ? `${dateOf(pwSession.liturgicalDate)} · ${pwSession.name}` : undefined}
                  value={pickedPw ?? ''}
                  disabled={busy || pwOptions.length === 0}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    setPickedPw(id);
                    const s = pwOptions.find((x) => x.id === id);
                    if (s) remember('pw', id);
                  }}
                >
                  {pwOptions.length === 0 && <option value="">{t('noSessionsToPick')}</option>}
                  {pwOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {dateOf(s.liturgicalDate)} · {s.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="flex min-w-0 items-center gap-2">
                <span className={`${LABEL} sr-only @5xl/pw:not-sr-only`}>{t('pickPlan')}</span>
                <select
                  className={`${SELECT} w-[26rem] max-w-[38vw]`}
                  title={massPlan?.name}
                  value={pickedMass ?? ''}
                  disabled={busy || massOptions.length === 0}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    setPickedMass(id);
                    const p = massOptions.find((x) => x.id === id);
                    if (p) remember('mass', id);
                  }}
                >
                  {massOptions.length === 0 && <option value="">{t('noPlansToPick')}</option>}
                  {/* "<Date> · <Time> · <Language> · <name>", so the day's Holy Masses (6:00 AM English, 8:00 AM Cebuano) are never confused. */}
                  {massOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {[dateOf(p.liturgicalDate), scheduleLabel(p, { languageLabel: (name) => plannerT(lang, `lang_${name}`) }), p.name].filter(Boolean).join(' · ')}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {pickedOnAir && !busy ? (
              <button type="button" className={BTN_LIVE} title={t('liveEndTip')} aria-label={t('liveEndTip')} onClick={endPicked}>
                <span aria-hidden className="size-2.5 animate-pulse rounded-full bg-danger shadow-[0_0_6px_var(--color-danger)]" />
                {t('liveEnd')}
              </button>
            ) : (
              <button
                type="button"
                className={BTN_GO}
                disabled={busy || (tab === 'pw' ? !pwSession : !massPlan)}
                onClick={() => void (tab === 'pw' ? goLivePw() : goLiveMass())}
              >
                {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Play size={16} aria-hidden fill="currentColor" />}
                {busy ? t('goLiveBusy') : t('goLive')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* The booth's system strip: projector, display lock, watchdog and Force Failover, on their own row under the console bar. */}
      <div className="-mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel/60 px-2 py-1.5 short:-mt-1 short:gap-1.5 short:py-0.5">
        {/* The projector at a glance. What is on screen is in its tooltip and its label for screen readers. */}
        <span
          className={`inline-flex h-9 short:h-7 items-center gap-2 rounded-full border px-3 text-xs font-bold tracking-wider uppercase ${PILL[projector]}`}
          role="status"
          title={`${t('onScreen')}: ${onAir ?? t('nothingOnScreen')}`}
          aria-label={`${pillWord}. ${t('onScreen')}: ${onAir ?? t('nothingOnScreen')}`}
        >
          <span aria-hidden className={`size-2 rounded-full ${projector === 'on' ? 'bg-ok' : projector === 'black' ? 'bg-warn' : 'bg-fg/40'}`} />
          {pillWord}
        </span>

        {/* The projector's hardware lock to its physical monitor (EDID). */}
        <EdidLockBadge />

        {/* The sanctuary display watchdog, and the booth's emergency Force Failover (Ctrl+Shift+B). */}
        <WatchdogBadge />
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {tab === 'pw' &&
        (loaded ? (
          <>
            {pwOnAirId != null && pickedPw != null && pwOnAirId !== pickedPw && pwSession && (
              <p role="status" className="rounded-[10px] border border-accent bg-panel-2 px-5 py-3 text-sm">
                {t('massPickedOther', {
                  loaded: sessions?.find((s) => s.id === pwOnAirId)?.name ?? '',
                  picked: pwSession.name,
                })}
              </p>
            )}
            <LiveView />
          </>
        ) : (
          <div className={`${CARD} flex flex-col items-start gap-3 p-6`}>
            <HandHeart size={28} className="text-accent" aria-hidden />
            <h2 className="text-xl font-bold tracking-tight">{t('pwEmptyTitle')}</h2>
            <p className="text-sm text-muted">{t('pwEmptyHint')}</p>
          </div>
        ))}

      {tab === 'mass' && (
        <>
          {loadedPlan && massPlan && loadedPlan.id !== massPlan.id && (
            <p role="status" className="rounded-[10px] border border-accent bg-panel-2 px-5 py-3 text-sm">
              {t('massPickedOther', {
                loaded: loadedPlan.name,
                picked: massPlan.name,
              })}
            </p>
          )}
          <MassLiveView planName={loadedPlan?.name ?? null} planLanguage={loadedPlan?.massLanguage ?? null} />
        </>
      )}

      <WhiteboardCard t={t} />
    </div>
  );
}
