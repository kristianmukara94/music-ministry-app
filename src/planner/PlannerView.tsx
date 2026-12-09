import { useCallback, useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Archive, CalendarDays, ClipboardList, Copy, Guitar, Lock } from 'lucide-react';
import { monthGrid } from '../../shared/liturgical-calendar.js';
import { DEFAULT_TEMPLATE, readiness } from '../../shared/pw.js';
import { calendarForPlan, calendarPlans, type PlannerCalendar } from '../../shared/planner-calendars.js';
import { bridge } from '../live/bridge';
import { setUi, useUi } from '../state/ui';
import { useRegion } from '../state/useRegion';
import { PraiseWorship } from '../praise-worship/PraiseWorship';
import { createSession, errorText, flushSave, openSession, readSession, refreshSessions, setPwState, usePw } from '../praise-worship/store';
import { MassPlanner, createMassPlan, reuseResponses, templateFor, todayIn } from './MassPlanner';
import { PlannerCalendarView, type CalendarMonth, type PlanKind, type PlanRef, type PwProgress } from './PlannerCalendarView';
import { PlannerSyncPill } from './PlannerSyncPill';
import { usePlannerT } from './strings';
import { openPlanInGoLive } from '../golive/goLive';
import { formatIsoDay } from '../state/region';
import { fillPlanReadings, prepareDays } from './prepareDays';
import { nextDayOf, reusableSlots } from '../../shared/planner-prep.js';
import { notifyLectionaryChanged } from '../services/lectionaryService';
import { PlanAppearanceButton } from './PlanAppearance';
import { AnnualCleanupBanner, PlannerCleanupDialog, cleanupNotice } from './PlannerCleanup';
import { annualCleanupPrompt, dismissCleanupPrompt, readDismissedYear } from '../../shared/planner-cleanup.js';
import { NO_DRAG } from '../components/appRegion';
import type { DayNotes, MassSchedule, PlanSummary, PlannerCleanupResult } from './types';
import { confirmDialog } from '../components/AppDialog';

/** localStorage, or null where it cannot be read (a private window, blocked site data). */
function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const monthOfIso = (iso: string): CalendarMonth => ({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) - 1 });

/**
 * Where the Planner is: on its calendar or in the Plan Editor, and the plan the editor has open. Kept outside the component, so leaving
 * the Planner for another module and coming back finds it where it was. Not persisted: after a restart the editor stays locked until a plan
 * is picked on the calendar.
 */
const usePlannerNav = create<{ mode: 'calendar' | 'editor'; active: PlanRef | null; month: CalendarMonth | null; calendar: PlannerCalendar }>(() => ({
  mode: 'calendar',
  active: null,
  month: null,
  // Which calendar shows: the Liturgical Calendar (Holy Mass plans) or the Praise & Worship Calendar (Praise & Worship sessions).
  calendar: 'mass',
}));
const setNav = usePlannerNav.setState;

/**
 * The Planner: one place to plan the Holy Mass and Praise & Worship. It opens on the liturgical calendar, which shows both kinds of plan on
 * each day. The Plan Editor tab stays locked until a plan is picked or created there; it then holds the Holy Mass editor (MassPlanner) or the
 * Praise & Worship module (its plan, live console and output templates).
 *
 * A Praise & Worship plan is shown under the 'praiseWorship' view, so the Go Live hub and the console's keys keep reaching it as before;
 * the sidebar marks the Planner for both views.
 */
export function PlannerView() {
  const t = usePlannerT();
  const lang = useUi((s) => s.lang);
  const view = useUi((s) => s.view);
  const plannerRequest = useUi((s) => s.plannerRequest);
  const region = useRegion();
  const today = todayIn(region.timeZone);
  const { mode, active, month: savedMonth, calendar } = usePlannerNav();
  const sessions = usePw((s) => s.sessions);
  const pwSessionId = usePw((s) => s.sessionId);
  const pwFocused = usePw((s) => s.isGoLiveFocused);
  const [massPlans, setMassPlans] = useState<PlanSummary[]>([]);
  const [dayNotes, setDayNotes] = useState<DayNotes>({});
  const [pwProgress, setPwProgress] = useState<ReadonlyMap<number, PwProgress>>(new Map());
  const [error, setError] = useState<string | null>(null);
  // Bumped when Cloud Sync has changed plans, so the Mass editor kept behind the calendar reads its plan again instead of saving over it.
  const [pulled, setPulled] = useState(0);
  // Annual Planner Cleanup: the dialog (opened on a year), the once-a-year reminder's dismissal, and the line shown after a cleanup.
  const [cleanup, setCleanup] = useState<{ year: number | null } | null>(null);
  const [dismissedYear, setDismissedYear] = useState<number | null>(() => readDismissedYear(safeStorage()));
  const [cleanupDone, setCleanupDone] = useState<string | null>(null);

  // Prepare Sundays & Solemnities: how far it is while it runs.
  const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);

  const currentYear = Number(today.slice(0, 4));
  const reminder = annualCleanupPrompt({ mass: massPlans, pw: sessions }, currentYear, dismissedYear);
  const dismissReminder = () => {
    dismissCleanupPrompt(safeStorage(), currentYear);
    setDismissedYear(currentYear);
  };

  const showPw = view === 'praiseWorship';
  const showMass = !showPw && mode === 'editor' && active?.kind === 'mass';
  const editorOpen = showPw || showMass;
  const month = savedMonth ?? monthOfIso(today);

  /** Both plan lists, read again so each day's badges are current. */
  const reloadLists = useCallback(() => {
    bridge.plans.list().then(setMassPlans).catch((err) => setError(errorText(err)));
    refreshSessions().catch((err) => setError(errorText(err)));
    bridge.calendar.getDayNotes().then(setDayNotes).catch((err) => setError(errorText(err)));
  }, []);

  /** Sets a day's own title, or with a blank one restores its Ordo name. Rejects with the reason it could not be kept. */
  const saveDayNote = useCallback(async (iso: string, note: string) => {
    const kept = note.trim() ? await bridge.calendar.saveDayNote(iso, note) : (await bridge.calendar.deleteDayNote(iso), null);
    setDayNotes((prev) => {
      const next = { ...prev };
      if (kept) next[iso] = kept;
      else delete next[iso];
      return next;
    });
  }, []);
  useEffect(reloadLists, [reloadLists]);

  // The Go Live console's Planner tab asks for a plan: its calendar on the plan's month, then the plan itself in the Plan Editor. Without a plan
  // it shows that kind's calendar. Only the operator's view changes: the projector keeps what it shows.
  useEffect(() => {
    if (plannerRequest == null) return;
    setUi({ plannerRequest: null });
    const { kind, id, date } = plannerRequest;
    setNav({ calendar: kind, ...(date ? { month: monthOfIso(date) } : {}) });
    if (id != null) void openPlan({ kind, id });
    else {
      setNav({ mode: 'calendar' });
      if (view !== 'planner') setUi({ view: 'planner' });
    }
  }, [plannerRequest]);

  // Under the 'praiseWorship' view the editor shows the session open in the Praise & Worship module: picked here, by the Go Live hub, or by the
  // module's own session list. Deleting it there returns to the calendar.
  const hadPwSession = useRef(false);
  useEffect(() => {
    if (!showPw) {
      hadPwSession.current = false;
      return;
    }
    if (pwSessionId != null) {
      hadPwSession.current = true;
      setNav({ mode: 'editor', active: { kind: 'pw', id: pwSessionId } });
    } else if (hadPwSession.current) {
      hadPwSession.current = false;
      setNav({ mode: 'calendar', active: null });
      setUi({ view: 'planner' });
    }
  }, [showPw, pwSessionId]);

  // Each Praise & Worship session on the calendar's month: how many of its slots are ready. Read while the Praise & Worship Calendar shows.
  useEffect(() => {
    if (editorOpen || calendar !== 'pw') return;
    const grid = monthGrid(month.year, month.month);
    const first = grid[0][0];
    const last = grid[grid.length - 1][6];
    const shown = sessions.filter((s) => s.liturgicalDate >= first && s.liturgicalDate <= last);
    let cancelled = false;
    Promise.all(
      shown.map((s) =>
        readSession(s.id)
          .then((full) => [s.id, readiness(full.segments)] as const)
          .catch(() => null),
      ),
    ).then((pairs) => {
      if (cancelled) return;
      setPwProgress(new Map(pairs.filter((p): p is NonNullable<typeof p> => p !== null).map(([id, r]) => [id, { ready: r.ready, total: r.total }])));
    });
    return () => {
      cancelled = true;
    };
  }, [editorOpen, calendar, sessions, month.year, month.month]);

  /** Opens a plan in the Plan Editor: a Mass plan in the Mass editor, a Praise & Worship session in its module, on its Plan tab. */
  const openPlan = async (plan: PlanRef) => {
    setError(null);
    if (plan.kind === 'mass') {
      setNav({ mode: 'editor', active: plan });
      if (view !== 'planner') setUi({ view: 'planner' });
      return;
    }
    try {
      if (usePw.getState().sessionId !== plan.id || !usePw.getState().session) {
        await flushSave();
        await openSession(plan.id);
      }
      setPwState({ tab: 'plan', isGoLiveFocused: false });
      setNav({ mode: 'editor', active: plan });
      setUi({ view: 'praiseWorship' });
    } catch (err) {
      setError(errorText(err));
    }
  };

  /** The calendar's Create a plan: makes the plan for the day, then opens it. A failure is shown in the dialog, which stays open. */
  const createPlan = async (kind: PlanKind, iso: string, name: string, schedule?: MassSchedule, anticipated = false, gloria = false, reuseFrom?: number, stay = false) => {
    setError(null);
    if (kind === 'mass') {
      // A Sunday or solemnity starts from Standard Sunday, any other day from Weekday. Opening it fills the day's readings. Its time and language
      // tell it apart from the day's other Holy Masses.
      // With the anticipated readings (a vigil, or an evening Misa de Gallo) it is built as the next day's Holy Mass, saved on this date.
      const readingsDate = anticipated ? nextDayOf(iso) : iso;
      const created = await createMassPlan({ name: name.slice(0, 120), liturgicalDate: iso, template: templateFor(readingsDate), schedule, gloria }, lang);
      // The plan exists from here on, so a failure is reported over the editor rather than rejected back to the dialog.
      let missed = false;
      let reuseError: unknown = null;
      if (reuseFrom != null) await reuseResponses(created.id, reuseFrom, reusableSlots(readingsDate, gloria)).catch((err) => (reuseError = err));
      // A plan left unopened (Create & Add Another) gets its readings here, since no editor fills them.
      let fillError: unknown = null;
      if (anticipated || stay) {
        missed = await fillPlanReadings(created.id, readingsDate).then((r) => anticipated && r.placed === 0, (err) => {
          fillError = err;
          return anticipated;
        });
        notifyLectionaryChanged();
      }
      setMassPlans(await bridge.plans.list());
      if (!stay) await openPlan({ kind: 'mass', id: created.id });
      const warning = reuseError ? t('reuseFailed', { reason: errorText(reuseError) }) : missed ? t('calVigilNoReadings') : stay && fillError ? errorText(fillError) : null;
      if (stay) return warning ?? undefined;
      if (warning) setError(warning);
      return;
    }
    // A new session starts from the built-in lineup, or with `reuseFrom` from the previous session's.
    await flushSave();
    const input = { name: name.slice(0, 120), liturgicalDate: iso, sessionTime: schedule?.massTime, sessionLanguage: schedule?.massLanguage, copyFrom: reuseFrom };
    // Create & Add Another: the session is made and left unopened.
    if (stay) {
      await bridge.pw.createSession(input);
      await refreshSessions();
      return;
    }
    const session = await createSession(input);
    setPwState({ tab: 'plan', isGoLiveFocused: false });
    setNav({ mode: 'editor', active: { kind: 'pw', id: session.id } });
    setUi({ view: 'praiseWorship' });
  };

  /**
   * Create the saved schedule: a Holy Mass with the day's readings for each time not yet taken, then the first is opened. One that fails
   * part-way is reported over the editor; none made rejects back to the dialog.
   */
  const createSchedules = async (iso: string, name: string, schedules: MassSchedule[], gloria = false, nameFor?: (schedule: MassSchedule) => string, nextDayFor?: (schedule: MassSchedule) => boolean, reuseFor?: (schedule: MassSchedule) => number | undefined) => {
    setError(null);
    const made: number[] = [];
    let failure: unknown = null;
    let missed = false;
    let reuseError: unknown = null;
    for (const schedule of schedules) {
      try {
        const nextDay = nextDayFor?.(schedule) ?? false;
        const readingsDate = nextDay ? nextDayOf(iso) : iso;
        const { id } = await createMassPlan({ name: (nameFor?.(schedule) ?? name).slice(0, 120), liturgicalDate: iso, template: templateFor(readingsDate), schedule, gloria }, lang);
        made.push(id);
        const reuseFrom = reuseFor?.(schedule);
        if (reuseFrom != null) await reuseResponses(id, reuseFrom, reusableSlots(readingsDate, gloria)).catch((err) => (reuseError ??= err));
        const { placed } = await fillPlanReadings(id, readingsDate);
        if (nextDay && placed === 0) missed = true;
      } catch (err) {
        failure ??= err;
      }
    }
    if (made.length === 0) throw failure;
    notifyLectionaryChanged();
    setMassPlans(await bridge.plans.list());
    await openPlan({ kind: 'mass', id: made[0] });
    if (failure) setError(errorText(failure));
    else if (reuseError) setError(t('reuseFailed', { reason: errorText(reuseError) }));
    else if (missed) setError(t('calVigilNoReadings'));
  };

  const goLiveFromCalendar = (id: number, name: string) => {
    setError(null);
    openPlanInGoLive(id, () => confirmDialog(t('calGoLiveReplace', { name }))).catch((err) => setError(errorText(err)));
  };

  /** Prepare Sundays & Solemnities: asks first, then makes each day's plan with its readings, and says what could not be done. */
  const prepare = async (isos: string[]) => {
    const dayNames = (list: string[]) => list.map((iso) => formatIsoDay(iso, region)).join(', ');
    if (preparing || !(await confirmDialog(t('calPrepareConfirm', { n: isos.length, days: dayNames(isos) })))) return;
    setError(null);
    setCleanupDone(null);
    setPreparing({ done: 0, total: isos.length });
    try {
      const result = await prepareDays(isos, lang, (done, total) => setPreparing({ done, total }));
      setCleanupDone(
        [t('calPrepared', { n: result.created }), result.noCbcp.length > 0 && t('calPrepareNoCbcp', { days: dayNames(result.noCbcp) })].filter(Boolean).join(' '),
      );
      if (result.failed.length > 0) setError(t('calPrepareFailed', { days: dayNames(result.failed) }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPreparing(null);
      reloadLists();
    }
  };

  const duplicatesRemoved = (ids: number[]) => {
    setCleanup(null);
    if (active?.kind === 'mass' && ids.includes(active.id)) setNav({ mode: 'calendar', active: null });
    reloadLists();
    setCleanupDone(t('dup_done', { count: ids.length }));
  };

  /**
   * Back to a calendar, on the month of the plan that was open. Without a choice it is that plan's own calendar: a Holy Mass plan returns to
   * the Liturgical Calendar, a Praise & Worship session to the Praise & Worship Calendar.
   */
  const showCalendar = (which?: PlannerCalendar) => {
    const date =
      active?.kind === 'mass'
        ? massPlans.find((p) => p.id === active.id)?.liturgicalDate
        : active?.kind === 'pw'
          ? (usePw.getState().session?.liturgicalDate ?? sessions.find((s) => s.id === active.id)?.liturgicalDate)
          : undefined;
    if (showPw) void flushSave();
    setNav({ mode: 'calendar', calendar: which ?? (active ? calendarForPlan(active) : calendar), ...(date ? { month: monthOfIso(date) } : {}) });
    if (view !== 'planner') setUi({ view: 'planner' });
    reloadLists();
  };

  /**
   * Duplicate: a copy of the open plan (its lineup and Plan Appearance) on the same day, opened in the Plan Editor. A Holy Mass copy has no
   * time yet, since two Holy Masses on one day may not share a time.
   */
  const duplicatePlan = async () => {
    if (!active) return;
    setError(null);
    try {
      if (active.kind === 'mass') {
        const copy = await bridge.plans.duplicate(active.id);
        setMassPlans(await bridge.plans.list());
        await openPlan({ kind: 'mass', id: copy.id });
      } else {
        await flushSave();
        const copy = await bridge.pw.duplicateSession(active.id);
        await refreshSessions();
        await openPlan({ kind: 'pw', id: copy.id });
      }
    } catch (err) {
      setError(errorText(err));
    }
  };

  /**
   * A cleanup has deleted plans: the calendars read again, an editor that held a deleted plan is closed (its Go Live plan was never deleted),
   * this year's reminder counts as done, and a line says what went.
   */
  const cleanupDeleted = (result: PlannerCleanupResult) => {
    setCleanup(null);
    dismissReminder();
    if (active && (active.kind === 'mass' ? result.massIds : result.pwIds).includes(active.id)) {
      if (active.kind === 'pw') setPwState({ session: null, sessionId: null });
      setNav({ mode: 'calendar', active: null });
    }
    reloadLists();
    setCleanupDone(cleanupNotice(t, lang, result));
  };

  /**
   * A Cloud Sync finished while a calendar shows: the calendars read again. When it changed plans on this laptop, the Mass editor starts
   * afresh, and a Mass plan the website deleted is no longer the open one. Praise & Worship lineups are reloaded by their own listener.
   */
  const cloudSynced = (changed: boolean) => {
    reloadLists();
    if (!changed) return;
    setPulled((n) => n + 1);
    bridge.plans
      .list()
      .then((list) => {
        const open = usePlannerNav.getState().active;
        if (open?.kind === 'mass' && !list.some((p) => p.id === open.id)) setNav({ mode: 'calendar', active: null });
      })
      .catch((err) => setError(errorText(err)));
  };

  // The open plan's name, for the Plan Appearance drawer's header.
  const pwSessionName = usePw((s) => s.session?.name);
  const activeName = active?.kind === 'mass' ? massPlans.find((p) => p.id === active.id)?.name : active?.kind === 'pw' ? pwSessionName : undefined;

  // The open plan's day is marked only on the calendar that holds it.
  const selectedDate =
    active?.kind !== calendar
      ? null
      : active.kind === 'mass'
      ? (massPlans.find((p) => p.id === active.id)?.liturgicalDate ?? null)
      : active?.kind === 'pw'
        ? (sessions.find((s) => s.id === active.id)?.liturgicalDate ?? null)
        : null;

  const title = showMass ? t('title') : showPw ? t('pwPlanTitle') : t('plannerTitle');
  const subtitle = showMass ? t('subtitle') : editorOpen ? t('plannerSubtitle') : calendar === 'pw' ? t('plannerSubtitlePw') : t('plannerSubtitleMass');
  // Each calendar holds one kind of service only, so Holy Mass plans and Praise & Worship sessions never share a day cell.
  const shown = calendarPlans(calendar, massPlans, sessions);
  const tab = 'inline-flex h-10 items-center gap-2 rounded-full border px-5 text-sm font-bold tracking-wide transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none';
  // The open tab is a raised surface with a gold edge and icon, not a solid gold fill, so Go Live stays the strongest button on screen.
  const tabTone = (on: boolean) => (on ? 'border-accent/70 bg-surface text-fg shadow-md [&>svg]:text-accent' : 'border-transparent text-fg/80 hover:bg-fg/10 hover:text-fg');

  return (
    <div className="flex flex-1 flex-col">
      {/* The Praise & Worship Go Live focus view takes the workspace, so the Planner's header steps aside for it. */}
      {!(showPw && pwFocused) && (
        // Above the calendar, whose backdrop blur would otherwise paint over the locked tab's tooltip.
        <header className="relative z-20 flex flex-wrap items-end gap-4 px-5 pt-5 pb-1">
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-wider text-accent uppercase">{t('plannerEyebrow')}</div>
            <h1 className="font-display mt-1 text-4xl leading-tight font-extrabold tracking-tight text-fg xl:text-[44px]">{title}</h1>
            <p className="mt-1 text-sm text-fg/70">{subtitle}</p>
          </div>
          {/* The open plan's own tools: its default look for every slide (Plan Appearance), and Duplicate. Both kinds of plan have them. */}
          {editorOpen && active && (
            <div className="ml-auto flex flex-wrap items-center gap-2" style={NO_DRAG}>
              <PlanAppearanceButton key={`${active.kind}:${active.id}`} kind={active.kind} planId={active.id} planName={activeName} />
              <button
                type="button"
                onClick={() => void duplicatePlan()}
                title={t('duplicate_plan_tip')}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-fg/20 bg-surface px-4 text-sm font-bold text-fg shadow-sm transition hover:border-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                <Copy size={15} aria-hidden />
                {t('duplicate_plan')}
              </button>
            </div>
          )}
          {/* Clean Up Plans: only on a calendar, so the plan open in the editor is never the one that is deleted from under it. */}
          {!editorOpen && (
            <div className="ml-auto flex flex-wrap items-center gap-2" style={NO_DRAG}>
              <PlannerSyncPill t={t} onSynced={cloudSynced} />
              <button
                type="button"
                onClick={() => setCleanup({ year: null })}
                title={t('cleanup_button_tip')}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-fg/20 bg-surface px-4 text-sm font-bold text-fg shadow-sm transition hover:border-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                <Archive size={15} aria-hidden />
                {t('cleanup_button')}
              </button>
            </div>
          )}
          <div role="group" aria-label={t('viewSwitch')} className={`${editorOpen && active ? '' : editorOpen ? 'ml-auto ' : ''}flex rounded-full border border-fg/15 bg-panel-2 p-1 shadow-inner shadow-black/20 backdrop-blur`}>
            <button
              type="button"
              aria-pressed={!editorOpen && calendar === 'mass'}
              onClick={() => showCalendar('mass')}
              className={`${tab} ${tabTone(!editorOpen && calendar === 'mass')}`}
            >
              <CalendarDays size={16} aria-hidden />
              {t('viewCalendar')}
            </button>
            <button
              type="button"
              aria-pressed={!editorOpen && calendar === 'pw'}
              onClick={() => showCalendar('pw')}
              className={`${tab} ${tabTone(!editorOpen && calendar === 'pw')}`}
            >
              <Guitar size={16} aria-hidden />
              {t('viewPwCalendar')}
            </button>
            {/* Locked until a plan is picked or created on the calendar. A disabled button takes no pointer events, so its wrapper shows the tooltip. */}
            <span className={`group relative inline-flex ${active ? '' : 'cursor-not-allowed'}`}>
              <button
                type="button"
                disabled={!active}
                aria-pressed={editorOpen}
                aria-describedby={active ? undefined : 'plan-editor-locked'}
                onClick={() => active && void openPlan(active)}
                className={`${tab} disabled:pointer-events-none disabled:opacity-45 ${tabTone(editorOpen)}`}
              >
                {active ? <ClipboardList size={16} aria-hidden /> : <Lock size={15} aria-hidden />}
                {t('viewEditor')}
              </button>
              {!active && (
                <span
                  id="plan-editor-locked"
                  role="tooltip"
                  className="pointer-events-none absolute top-full right-0 z-40 mt-2 w-72 rounded-lg border border-fg/15 bg-surface-2 px-3 py-2 text-sm leading-snug font-medium text-fg opacity-0 shadow-xl shadow-black/40 backdrop-blur transition-opacity duration-150 group-hover:opacity-100"
                >
                  {t('editorLocked')}
                </span>
              )}
            </span>
          </div>
        </header>
      )}

      {error && <div role="alert" className="mx-5 mt-3 rounded-lg border border-danger/50 bg-danger/10 px-4 py-2 text-sm text-danger">{error}</div>}

      {!editorOpen && reminder.show && cleanup == null && (
        <AnnualCleanupBanner t={t} count={reminder.count} beforeYear={currentYear} onReview={() => setCleanup({ year: reminder.year })} onDismiss={dismissReminder} />
      )}
      {cleanupDone && (
        <div role="status" style={NO_DRAG} className="mx-5 mt-3 flex items-center gap-3 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-sm font-semibold text-fg">
          <span className="min-w-0 flex-1">{cleanupDone}</span>
          <button type="button" style={NO_DRAG} onClick={() => setCleanupDone(null)} className="text-xs font-bold text-accent hover:underline">
            {t('cleanup_close')}
          </button>
        </div>
      )}

      {!editorOpen && (
        <div key="calendar" className="planner-view-in px-5 pt-3 pb-6">
          <PlannerCalendarView
            key={calendar}
            kind={calendar}
            t={t}
            lang={lang}
            today={today}
            month={month}
            onMonthChange={(next) => setNav({ month: next })}
            selectedDate={selectedDate}
            massPlans={shown.mass}
            pwSessions={shown.pw}
            dayNotes={dayNotes}
            onSaveDayNote={saveDayNote}
            pwProgress={pwProgress}
            pwSlotCount={DEFAULT_TEMPLATE.segments.length}
            onOpen={(plan) => void openPlan(plan)}
            onCreate={createPlan}
            onCreateSchedules={createSchedules}
            onGoLive={goLiveFromCalendar}
            onPrepare={(isos) => void prepare(isos)}
            preparing={preparing}
          />
        </div>
      )}

      {/* The Mass editor stays mounted behind the calendar while its plan is the open one, so its library search and tab are kept. */}
      {!showPw && active?.kind === 'mass' && (
        <div key={`mass-editor:${pulled}`} className={showMass ? 'planner-view-in flex flex-1 flex-col pt-3' : 'hidden'}>
          <MassPlanner
            planId={active.id}
            onPlanChange={(id) => {
              if (id == null) {
                setNav({ mode: 'calendar', active: null });
                reloadLists();
              } else {
                setNav({ active: { kind: 'mass', id } });
              }
            }}
            onShowCalendar={() => showCalendar()}
            onAddSchedule={async (iso, name, schedule) => void (await createPlan('mass', iso, name, schedule))}
          />
        </div>
      )}

      {showPw && (
        <div key="pw-editor" className="planner-view-in flex flex-1 flex-col">
          <PraiseWorship />
        </div>
      )}

      {cleanup && (
        <PlannerCleanupDialog
          t={t}
          lang={lang}
          massPlans={massPlans}
          pwSessions={sessions}
          initialYear={cleanup.year}
          currentYear={currentYear}
          onClose={() => setCleanup(null)}
          onDeleted={cleanupDeleted}
          onDuplicatesRemoved={duplicatesRemoved}
        />
      )}
    </div>
  );
}
