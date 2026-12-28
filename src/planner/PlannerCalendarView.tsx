import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, Church, Guitar, Loader2, PenLine, Play, Plus, RotateCcw, X } from 'lucide-react';
import { calendarDayOf, isoOfDate, monthDedicationKey, monthGrid, planStatusOf, requiredSlotsFor, seasonsOfMonth, shortDayName, type LiturgicalColor } from '../../shared/liturgical-calendar.js';
import type { Season } from '../../shared/liturgical-season.js';
import { massBadgeLabel, nextDayOf, findUntimedTwin, hasPlanTag, isSimbangGabiWindow, lastSundayPlan, reusableSlots, needsHolyMass, requiredDateOf, simbangGabiDay, simbangNovenaOf, simbangTakesNextDay, togglePlanTag, unplannedHolyDays, vigilOf } from '../../shared/planner-prep.js';
import { ordoDay } from '../services/lectionaryService';
import type { PwSessionSummary } from '../praise-worship/types';
import { NO_DRAG } from '../components/appRegion';
import { cellScheduleBadges, compareMassSchedules, hasSchedule, massDayAction, parseMassTime, scheduleLabel, planLanguageForSchedule, scheduleLanguageForPlan } from '../../shared/mass-schedule.js';
import { massLanguageOf } from '../../shared/mass-language.js';
import { PW_LANGUAGES, PW_NAME_PRESETS, PW_TIME_PRESETS, matchesPresetName, previousPwSessions, sessionSchedule, withoutCopySuffix } from '../../shared/pw-session.js';
import { forgetWeekdaySlot, isEveryDaySlot, rememberWeekdaySlots, weekdaySlots } from '../../shared/service-schedule.js';
import { dateOfIso, sundayCycleOf } from '../../shared/liturgical-day.js';
import { seasonOf } from '../../shared/liturgical-season.js';
import { setUi, useUi } from '../state/ui';
import { DaySchedulesDialog, EMPTY_SCHEDULE, ScheduleFields, TimeConflictBanner, scheduleLanguageLabel, scheduleText, timeConflictOf, errorMessage } from './MassSchedule';
import type { PlannerT } from './strings';
import type { DayNotes, MassSchedule, PlanSummary } from './types';
import { confirmDialog } from '../components/AppDialog';

/** The two kinds of plan the Planner holds. */
export type PlanKind = 'mass' | 'pw';
/** One saved plan: a Holy Mass plan or a Praise & Worship session. */
export interface PlanRef {
  kind: PlanKind;
  id: number;
}
/** A Praise & Worship session's ready slots, out of its lineup. */
export interface PwProgress {
  ready: number;
  total: number;
}

/** The ribbon, dot and swatch of each liturgical colour. White is drawn as a pale gold with a gold ring, so it reads on every theme. */
const COLOR_SWATCH: Record<LiturgicalColor, string> = {
  green: 'bg-emerald-500',
  violet: 'bg-violet-500',
  white: 'bg-amber-100 ring-1 ring-amber-400/80',
  red: 'bg-red-500',
  rose: 'bg-pink-400',
};
/** A pill tinted in the day's liturgical colour: Create a plan's season and Sunday cycle. */
const COLOR_PILL: Record<LiturgicalColor, string> = {
  green: 'border-emerald-400/70 bg-emerald-500/20',
  violet: 'border-violet-400/70 bg-violet-500/20',
  white: 'border-amber-400/70 bg-amber-300/20',
  red: 'border-red-400/70 bg-red-500/20',
  rose: 'border-pink-400/70 bg-pink-400/20',
};
/** The Mass badge's left edge, in the day's liturgical colour. */
const COLOR_EDGE: Record<LiturgicalColor, string> = {
  green: 'border-l-emerald-500',
  violet: 'border-l-violet-500',
  white: 'border-l-amber-200',
  red: 'border-l-red-500',
  rose: 'border-l-pink-400',
};
const COLORS: LiturgicalColor[] = ['green', 'violet', 'white', 'red', 'rose'];

/** A season's badge, in the colour the season wears. */
const SEASON_BADGE: Record<Season, string> = {
  advent: 'border-violet-400/70 bg-violet-500/20',
  christmas: 'border-amber-300/70 bg-amber-200/15',
  'ordinary-time': 'border-emerald-400/70 bg-emerald-500/20',
  lent: 'border-violet-400/70 bg-violet-500/20',
  'holy-week': 'border-red-400/70 bg-red-500/20',
  easter: 'border-amber-300/70 bg-amber-200/15',
  pentecost: 'border-red-400/70 bg-red-500/20',
};
const SEASON_DOT: Record<Season, LiturgicalColor> = {
  advent: 'violet',
  christmas: 'white',
  'ordinary-time': 'green',
  lent: 'violet',
  'holy-week': 'red',
  easter: 'white',
  pentecost: 'red',
};

/** Month and weekday names follow the app language; a language the browser has no names for falls back to English. */
const LOCALE: Record<string, string> = { en: 'en-US', tl: 'fil-PH', ceb: 'ceb-PH' };
/** Badges shown in one day's cell; the rest are counted as "+n more" and listed by the day's popover. */
const MAX_BADGES = 3;
/** The longest day title: the main process keeps no more (MAX_DAY_NOTE in electron/calendar-notes.js). */
const MAX_NOTE = 120;

/**
 * A day title's size and clamp, by its length: the longer the title, the smaller its type and the more lines it may take, so a title of
 * up to MAX_NOTE characters stays inside the cell's body and never pushes the badges out. The cell's tooltip carries the whole title.
 */
function dayTitleFit(length: number): string {
  if (length > 50) return 'text-[10px] leading-snug line-clamp-3';
  if (length > 30) return 'text-[11px] leading-snug line-clamp-2';
  return 'text-xs leading-snug line-clamp-2';
}

// The calendar's own surface: the colours are set on .planner-cal in styles.css (dark glass, or light on a light theme).
const SURFACE = 'bg-[var(--cal-surface)]';
const TEXT = 'text-[var(--cal-text)]';
const MUTED = 'text-[var(--cal-muted)]';
const GOLD = 'text-[var(--cal-gold)]';
const DONE = 'text-[var(--cal-done)]';
const ROUND_BTN = `grid size-10 place-items-center rounded-full border border-[var(--cal-border-hover)] ${TEXT} transition hover:border-[var(--cal-gold)] hover:text-[var(--cal-gold)] focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none`;

export interface CalendarMonth {
  year: number;
  /** 0 for January. */
  month: number;
}

interface DayPlan extends PlanRef {
  name: string;
}

interface Props {
  /**
   * Which calendar this is: 'mass' is the Liturgical Calendar (Holy Mass plans only), 'pw' the Praise & Worship Calendar (Praise & Worship
   * sessions only). The Planner passes each calendar only its own plans (shared/planner-calendars.js); this sets the hint, the legend and the
   * kind of plan Create a plan makes.
   */
  kind: PlanKind;
  t: PlannerT;
  lang: 'en' | 'tl' | 'ceb';
  /** Today, as "YYYY-MM-DD" in the parish's region. */
  today: string;
  month: CalendarMonth;
  onMonthChange: (month: CalendarMonth) => void;
  /** The day of the plan the Planner has open: marked in the grid. */
  selectedDate: string | null;
  massPlans: PlanSummary[];
  pwSessions: PwSessionSummary[];
  /** The parish's own day titles ("Youth Sunday"), shown in place of the Ordo name. A day without one shows its Ordo name. */
  dayNotes: DayNotes;
  /** Sets a day's own title; a blank one restores its Ordo name. Rejects with the reason it could not be kept. */
  onSaveDayNote: (iso: string, note: string) => Promise<void>;
  /** Each Praise & Worship session's ready slots, once read. */
  pwProgress: ReadonlyMap<number, PwProgress>;
  /** Slots in the built-in Praise & Worship lineup a new session starts from. */
  pwSlotCount: number;
  /** A plan was picked: open it in the Plan Editor. */
  onOpen: (plan: PlanRef) => void;
  /** Create a plan of this kind for the day (a Holy Mass with its time and language), then open it. Rejects with the reason it could not be made. */
  /** `anticipated`: a vigil or an evening Misa de Gallo, which takes the next day's readings. */
  onCreate: (kind: PlanKind, iso: string, name: string, schedule?: MassSchedule, anticipated?: boolean, gloria?: boolean, reuseFrom?: number, stay?: boolean) => Promise<string | void>;
  /** With `stay`, a Holy Mass is made with its readings and left unopened; resolves with what could not be done, if anything. */
  /** Makes a Holy Mass for each saved time and language of the day, then opens the first. Rejects when none could be made. */
  onCreateSchedules: (iso: string, name: string, schedules: MassSchedule[], gloria?: boolean, nameFor?: (schedule: MassSchedule) => string, nextDayFor?: (schedule: MassSchedule) => boolean, reuseFor?: (schedule: MassSchedule) => number | undefined) => Promise<void>;
  /** Loads a Holy Mass plan into the Go Live console. Nothing goes on screen. */
  onGoLive: (id: number, name: string) => void;
  /** Prepare Sundays & Solemnities: plans the days given. */
  onPrepare: (isos: string[]) => void;
  /** How far a running Prepare is, or null. */
  preparing: { done: number; total: number } | null;
}

/**
 * The Planner's landing view: a month of the liturgical calendar, Sunday to Saturday, under a banner naming the month's devotion and the
 * seasons it falls in. Each day shows its Ordo name, its liturgical colour as a ribbon and its rank, and a badge for each plan saved for it:
 * Holy Mass plans on the Liturgical Calendar, Praise & Worship sessions on the Praise & Worship Calendar (`kind`). Picking a day with one plan
 * opens it; a day with several asks which; a day with none offers to create a plan of the calendar's kind. On the Liturgical Calendar a day
 * with any Holy Mass lists its Available Holy Mass Schedules (time and language, in the order they are celebrated) with Add Another Holy
 * Mass Schedule, so a second or third Holy Mass on the day is one click away.
 */
export function PlannerCalendarView({ kind, t, lang, today, month, onMonthChange, selectedDate, massPlans, pwSessions, dayNotes, onSaveDayNote, pwProgress, pwSlotCount, onOpen, onCreate, onCreateSchedules, onGoLive, onPrepare, preparing }: Props) {
  const locale = LOCALE[lang] ?? 'en-US';
  const weeks = useMemo(() => monthGrid(month.year, month.month), [month.year, month.month]);
  const seasons = useMemo(() => seasonsOfMonth(month.year, month.month), [month.year, month.month]);
  // Each shown day's colour, rank and Ordo name, worked out once per month.
  const days = useMemo(
    () => new Map(weeks.flat().map((iso) => [iso, { ...calendarDayOf(iso), name: ordoDay(iso).name, required: requiredSlotsFor(iso) }])),
    [weeks],
  );
  // Each day's Holy Masses in the order they are celebrated (shared/mass-schedule.js).
  const massByDate = useMemo(() => {
    const byDate = groupByDate(massPlans);
    for (const list of byDate.values()) list.sort(compareMassSchedules);
    return byDate;
  }, [massPlans]);
  // A day's sessions in the order they are held, as Holy Masses are.
  const pwByDate = useMemo(() => {
    const byDate = groupByDate(pwSessions);
    for (const list of byDate.values()) list.sort((a, b) => compareMassSchedules(sessionSchedule(a), sessionSchedule(b)));
    return byDate;
  }, [pwSessions]);
  const plansOn = (iso: string): DayPlan[] => [
    ...(massByDate.get(iso) ?? []).map((p) => ({ kind: 'mass' as const, id: p.id, name: p.name })),
    // A session's time and language go with its name, so two of one name on a day are told apart.
    ...(pwByDate.get(iso) ?? []).map((s) => ({ kind: 'pw' as const, id: s.id, name: [scheduleText(t, sessionSchedule(s)), s.name].filter(Boolean).join(' · ') })),
  ];

  // The day whose plans are listed in the popover, and where it opens.
  const [popover, setPopover] = useState<{ iso: string; top: number; left: number } | null>(null);
  // The day the Create a plan dialog is open for.
  const [createFor, setCreateFor] = useState<string | null>(null);
  // The day whose Create a plan dialog was opened by + Vigil Holy Mass, so it starts with an evening time and the vigil's name.
  const [vigilFor, setVigilFor] = useState<string | null>(null);
  const vigil = createFor !== null && vigilFor === createFor;
  const vigilName = (iso: string) => {
    if (vigilOf(iso) === 'christmas') return t('calChristmasVigilName');
    const next = new Date(`${iso}T12:00:00`);
    next.setDate(next.getDate() + 1);
    return t('calVigilName', { name: ordoDay(isoOfDate(next)).name }).slice(0, 120);
  };
  // The month's Sundays and solemnities still to come with no Holy Mass.
  const unplannedDays = useMemo(() => (kind === 'mass' ? unplannedHolyDays(month.year, month.month, massPlans, today) : []), [kind, month.year, month.month, massPlans, today]);
  // The day whose Available Holy Mass Schedules are listed.
  const [schedulesFor, setSchedulesFor] = useState<string | null>(null);
  // The day whose own title is being edited.
  const [noteFor, setNoteFor] = useState<string | null>(null);
  /** The parish's own title for the day, or null when it shows its Ordo name. */
  const customNoteOf = (iso: string) => {
    const note = dayNotes[iso];
    return note && note.trim() !== '' ? note : null;
  };

  const monthName = new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(month.year, month.month, 1));
  const weekdayNames = weeks[0].map((iso) => new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(`${iso}T12:00:00`)));
  const weekdayLong = weeks[0].map((iso) => new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(`${iso}T12:00:00`)));
  const weekdayLongOf = (iso: string) => new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(`${iso}T12:00:00`));
  const longDate = (iso: string) => new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${iso}T12:00:00`));
  const shift = (delta: number) => {
    const next = new Date(month.year, month.month + delta, 1);
    onMonthChange({ year: next.getFullYear(), month: next.getMonth() });
  };
  const [todayYear, todayMonth] = today.split('-').map(Number);
  const onTodayMonth = month.year === todayYear && month.month === todayMonth - 1;

  /** A day's cell: its one plan opens; several are offered in a popover by the cell; none opens Create a plan. */
  const pickDay = (iso: string, cell: HTMLElement) => {
    // The Liturgical Calendar: an empty day opens the new Holy Mass form; a day with any Holy Mass lists its schedules.
    if (kind === 'mass') {
      if (massDayAction(massByDate.get(iso)) === 'create') setCreateFor(iso);
      else setSchedulesFor(iso);
      return;
    }
    const onDay = plansOn(iso);
    if (onDay.length === 0) {
      setCreateFor(iso);
      return;
    }
    if (onDay.length === 1) {
      onOpen(onDay[0]);
      return;
    }
    const box = cell.getBoundingClientRect();
    const width = 288;
    // Below the day's number, kept inside the window.
    setPopover({ iso, top: Math.max(8, Math.min(box.top + 40, window.innerHeight - 300)), left: Math.max(8, Math.min(box.left + 8, window.innerWidth - width - 8)) });
  };

  /** A chip's second line: how far the plan is, as a bar and a fraction. Gold while in progress, emerald when complete. */
  const progressLine = (done: number, total: number, complete: boolean) => (
    <span className={`flex items-center gap-1.5 ${complete ? DONE : GOLD}`}>
      <span aria-hidden className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--cal-border-hover)]">
        <span className="block h-full rounded-full bg-current" style={{ width: `${total > 0 ? Math.round((done / total) * 100) : 0}%` }} />
      </span>
      <span className="shrink-0 font-mono text-[10px] leading-none tabular-nums">{done}/{total}</span>
    </span>
  );

  /** The Mass badge: its name or time, and how many of the slots the day needs are filled, edged in the day's colour. */
  const massBadge = (iso: string, plan: PlanSummary) => {
    const day = days.get(iso)!;
    const filled = new Set(plan.filledSlots ?? []);
    const countedOn = requiredDateOf(iso, plan.filledSlots, plan);
    const required = countedOn === iso ? day.required : requiredSlotsFor(countedOn);
    // A Gloria sung where none is required (Simbang Gabi in Advent) still counts.
    const counted = filled.has('gloria') && !required.includes('gloria') ? [...required, 'gloria'] : required;
    const done = counted.filter((id) => filled.has(id)).length;
    const ready = planStatusOf(countedOn, plan.filledSlots) === 'ready';
    // The badge names the Holy Mass's time and language, so a day's Holy Masses are told apart (massBadgeLabel).
    const label = massBadgeLabel(plan, massByDate.get(iso) ?? [plan], (code, n) => (n ? t('calPillMassN', { n, code }) : t('calPillMass', { code })));
    const schedule = hasSchedule(plan);
    return (
      <div key={`mass:${plan.id}`} className="group/badge relative flex min-w-0 flex-col">
      <button
        type="button"
        onClick={() => onOpen({ kind: 'mass', id: plan.id })}
        aria-label={`${schedule ? t('calOpenSchedule', { schedule: scheduleText(t, plan) }) : t('calOpenMass')}: ${plan.name}`}
        title={schedule ? `${scheduleText(t, plan)}\n${plan.name}` : plan.name}
        className={`pointer-events-auto z-10 flex w-full min-w-0 flex-col items-stretch gap-1 overflow-hidden rounded-md border border-l-[3px] px-1.5 py-1 text-left text-[11px] font-bold transition focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none ${COLOR_EDGE[day.color]} ${
          ready ? `border-[var(--cal-done)]/60 bg-[var(--cal-done)]/15 ${DONE} hover:bg-[var(--cal-done)]/25` : `border-[var(--cal-border-hover)] bg-[var(--cal-badge)] ${TEXT} hover:border-[var(--cal-gold)]`
        }`}
      >
        <span className="flex w-full min-w-0 items-center gap-1.5">
          {ready ? <Check size={12} strokeWidth={3} className="shrink-0" aria-hidden /> : <Church size={12} className="shrink-0" aria-hidden />}
          <span className="min-w-0 flex-1 truncate">{label}</span>
        </span>
        {progressLine(done, counted.length, ready)}
      </button>
      <button
        type="button"
        onClick={() => onGoLive(plan.id, plan.name)}
        aria-label={`${t('calGoLive')}: ${plan.name}`}
        title={t('calGoLiveTip')}
        className="pointer-events-auto absolute right-0.5 bottom-0.5 z-20 inline-flex items-center gap-1 rounded bg-[var(--cal-gold)] px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-[var(--cal-on-gold)] uppercase opacity-0 shadow group-hover/badge:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none"
      >
        <Play size={10} fill="currentColor" aria-hidden /> {t('calGoLive')}
      </button>
      </div>
    );
  };

  /** The Praise & Worship badge: gold while in progress, emerald when ready, with how many of its slots are ready. */
  const pwBadge = (session: PwSessionSummary) => {
    const progress = pwProgress.get(session.id);
    const ready = progress !== undefined && progress.total > 0 && progress.ready === progress.total;
    // The time and language, when the session has them, tell a day's sessions apart.
    const schedule = sessionSchedule(session);
    const label = scheduleLabel(schedule, { short: true });
    const tip = [scheduleText(t, schedule), session.name].filter(Boolean).join('\n');
    return (
      <button
        key={`pw:${session.id}`}
        type="button"
        onClick={() => onOpen({ kind: 'pw', id: session.id })}
        aria-label={`${t('calOpenPw')}: ${[session.name, scheduleText(t, schedule)].filter(Boolean).join(', ')}`}
        title={tip}
        className={`pointer-events-auto z-10 flex w-full min-w-0 flex-col items-stretch gap-1 overflow-hidden rounded-md border px-1.5 py-1 text-left text-[11px] font-bold transition focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none ${
          ready ? `border-[var(--cal-done)]/60 bg-[var(--cal-done)]/15 ${DONE} hover:bg-[var(--cal-done)]/25` : `border-[var(--cal-gold)]/60 bg-[var(--cal-gold)]/15 ${GOLD} hover:bg-[var(--cal-gold)]/25`
        }`}
      >
        <span className="flex w-full min-w-0 items-center gap-1.5">
          {ready ? <Check size={12} strokeWidth={3} className="shrink-0" aria-hidden /> : <Guitar size={12} className="shrink-0" aria-hidden />}
          <span className="min-w-0 flex-1 truncate">{label || (ready ? t('calPwReady') : t('calBadgePw'))}</span>
          {/* Until the session has been read, only its slot count is known. */}
          {!progress && <span className="ml-auto shrink-0 font-mono tabular-nums opacity-90">{session.segmentCount}</span>}
        </span>
        {progress && progressLine(progress.ready, progress.total, ready)}
      </button>
    );
  };

  return (
    <section aria-labelledby="planner-calendar-title" className={`planner-cal overflow-hidden rounded-[14px] border border-[var(--cal-border)] ${SURFACE} shadow-xl shadow-black/30 backdrop-blur-md`}>
      {/* ── Banner: the month, its devotion and its seasons ── */}
      <div className="relative border-b border-[var(--cal-border)] bg-gradient-to-br from-[var(--cal-gold)]/15 via-[var(--cal-gold)]/5 to-transparent px-5 pt-4 pb-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => shift(-1)} aria-label={t('calPrev')} title={t('calPrev')} className={ROUND_BTN}>
              <ChevronLeft size={20} aria-hidden />
            </button>
            <h2 id="planner-calendar-title" aria-live="polite" className="min-w-[13ch] px-2 text-center font-serif text-3xl leading-none font-bold tracking-tight text-[var(--cal-date)] capitalize xl:text-4xl">
              {monthName} <span className={GOLD}>{month.year}</span>
            </h2>
            <button type="button" onClick={() => shift(1)} aria-label={t('calNext')} title={t('calNext')} className={ROUND_BTN}>
              <ChevronRight size={20} aria-hidden />
            </button>
          </div>
          <button
            type="button"
            onClick={() => onMonthChange({ year: todayYear, month: todayMonth - 1 })}
            disabled={onTodayMonth}
            className={`inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--cal-gold)]/70 bg-[var(--cal-gold)]/15 px-4 text-xs font-extrabold tracking-wider uppercase ${GOLD} transition hover:bg-[var(--cal-gold)]/25 disabled:opacity-40`}
          >
            <CalendarDays size={15} aria-hidden />
            {t('calToday')}
          </button>
          {unplannedDays.length > 0 && (
            <>
              <button
                type="button"
                data-testid="planner-unplanned"
                onClick={() => setCreateFor(unplannedDays[0])}
                title={t('calUnplannedTip')}
                className={`inline-flex min-h-9 items-center rounded-full border border-dashed border-[var(--cal-gold)]/70 px-3 py-1 text-xs font-bold ${TEXT} transition hover:bg-[var(--cal-gold)]/20 focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none`}
              >
                {unplannedDays.length === 1 ? t('calUnplannedOne') : t('calUnplanned', { n: unplannedDays.length })}
              </button>
              <button
                type="button"
                onClick={() => onPrepare(unplannedDays)}
                disabled={preparing !== null}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--cal-gold)]/70 bg-[var(--cal-gold)]/15 px-3 py-1 text-xs font-extrabold ${GOLD} transition hover:bg-[var(--cal-gold)]/25 focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none disabled:cursor-wait disabled:opacity-60`}
              >
                {preparing ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <CalendarPlus size={14} aria-hidden />}
                {preparing ? t('calPreparing', { done: preparing.done, total: preparing.total }) : t('calPrepare')}
              </button>
            </>
          )}
          <div className="ml-auto flex flex-wrap gap-1.5">
            {seasons.map((season) => (
              <span key={season} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold tracking-wider uppercase ${TEXT} ${SEASON_BADGE[season]}`}>
                <span aria-hidden className={`size-2.5 rounded-full ${COLOR_SWATCH[SEASON_DOT[season]]}`} />
                {t(`calSeason_${season}`)}
              </span>
            ))}
          </div>
        </div>
        <p className={`mt-3 font-serif text-xl italic xl:text-2xl ${TEXT}`}>{t(monthDedicationKey(month.month))}</p>
        <p className={`mt-1 text-sm ${MUTED}`}>{kind === 'pw' ? t('calHintPw') : t('calHintMass')}</p>
      </div>

      {/* ── The month ── */}
      <div className="overflow-x-auto">
        <div role="grid" aria-labelledby="planner-calendar-title" className="min-w-[47rem] p-3">
          <div role="row" className="grid grid-cols-7 gap-1.5 pb-1.5">
            {weekdayNames.map((name, i) => (
              <div key={name} role="columnheader" aria-label={weekdayLong[i]} className={`px-2 text-xs font-extrabold tracking-widest uppercase ${i === 0 ? 'rounded-md bg-[var(--cal-gold)]/20 py-1 text-[var(--cal-date)]' : MUTED}`}>
                {name}
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            {weeks.map((week) => (
              <div key={week[0]} role="row" className="grid grid-cols-7 gap-1.5">
                {week.map((iso) => {
                  const day = days.get(iso)!;
                  const massOnDay = massByDate.get(iso) ?? [];
                  const pwOnDay = pwByDate.get(iso) ?? [];
                  const count = massOnDay.length + pwOnDay.length;
                  // Holy Masses: up to two badges, then "+N more" (the day's schedule list shows them all). Praise & Worship: up to MAX_BADGES.
                  const massCell = cellScheduleBadges(massOnDay);
                  const badges = [...massCell.shown.map((p) => massBadge(iso, p)), ...pwOnDay.map(pwBadge)];
                  const shownBadges = kind === 'mass' ? badges : badges.slice(0, MAX_BADGES);
                  const moreCount = kind === 'mass' ? massCell.more : Math.max(0, count - MAX_BADGES);
                  const inMonth = Number(iso.slice(5, 7)) - 1 === month.month;
                  const isToday = iso === today;
                  const selected = iso === selectedDate;
                  const festive = day.rank !== 'weekday';
                  const solemnity = day.rank === 'solemnity';
                  // A Sunday or solemnity of this month with no Holy Mass planned yet is flagged, and its create button reads Add Mass.
                  const unplanned = kind === 'mass' && inMonth && count === 0 && needsHolyMass(iso);
                  const simbang = kind === 'mass' ? simbangGabiDay(iso) : null;
                  const hasVigil = kind === 'mass' && inMonth && vigilOf(iso) !== null;
                  // The parish's own title replaces the Ordo name in the cell; the Ordo name stays in the tooltip and the label.
                  const defaultOrdoTitle = day.rank === 'weekday' ? shortDayName(day.name) : day.name;
                  const customNote = customNoteOf(iso);
                  const isOverridden = customNote !== null;
                  const displayTitle = customNote ?? defaultOrdoTitle;
                  const dayLabel = isOverridden ? `${customNote} (${t('calNoteOrdo', { name: day.name })})` : day.name;
                  // The hover tooltip carries the whole title, however the cell clamps it, and the Ordo name under a parish title.
                  const dayTooltip = isOverridden ? `${customNote}\n${t('calNoteOrdo', { name: day.name })}` : day.name;
                  const planNames = plansOn(iso).map((p) => p.name).join(', ');
                  return (
                    <div
                      key={iso}
                      role="gridcell"
                      aria-selected={selected}
                      className={`group relative flex min-h-[10rem] flex-col overflow-hidden rounded-lg border transition ${
                        selected
                          ? 'border-[var(--cal-gold)] bg-[var(--cal-gold)]/10 ring-1 ring-[var(--cal-gold)]'
                          : solemnity
                            ? 'border-[var(--cal-border)] bg-[var(--cal-solemnity)] hover:border-[var(--cal-border-hover)] hover:bg-[var(--cal-solemnity-hover)]'
                            : 'border-[var(--cal-border)] bg-[var(--cal-cell)] hover:border-[var(--cal-border-hover)] hover:bg-[var(--cal-cell-hover)]'
                      } ${inMonth ? '' : 'opacity-40'}`}
                    >
                      {/* The whole cell picks the day; the badges and the create button sit above it as their own buttons. */}
                      <button
                        type="button"
                        onClick={(e) => pickDay(iso, e.currentTarget)}
                        aria-haspopup={kind === 'mass' ? 'dialog' : count > 1 ? 'menu' : count === 0 ? 'dialog' : undefined}
                        aria-label={`${longDate(iso)}: ${dayLabel}. ${t(`color_${day.color}`)}. ${count === 0 ? t('calNoPlan') : planNames}`}
                        title={dayTooltip}
                        className="absolute inset-0 z-0 rounded-lg focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:ring-inset focus-visible:outline-none"
                      />
                      {/* The liturgical colour: a bold ribbon down the cell's left edge. */}
                      <span aria-hidden className={`pointer-events-none absolute inset-y-0 left-0 w-1 ${COLOR_SWATCH[day.color]}`} />
                      {/* Header: the date, the rank and the edit pencil. Body: the title, clamped. Footer: the badges, pinned to the cell's foot. */}
                      <div className="pointer-events-none relative flex flex-none items-start gap-1.5 pt-2 pr-2 pl-3">
                        <span
                          className={`grid size-8 shrink-0 place-items-center rounded-full font-mono text-lg leading-none font-black tabular-nums ${
                            isToday
                              ? 'bg-[var(--cal-gold)] text-[var(--cal-on-gold)] shadow-[0_0_12px_var(--cal-gold)]'
                              : day.rank === 'sunday' || day.rank === 'solemnity'
                                ? GOLD
                                : 'text-[var(--cal-date)]'
                          }`}
                        >
                          {Number(iso.slice(8))}
                        </span>
                        <div className="mt-1 ml-auto flex min-w-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setNoteFor(iso)}
                            aria-haspopup="dialog"
                            aria-label={`${t('calNoteEdit')}: ${longDate(iso)}`}
                            title={t('calNoteEdit')}
                            className={`pointer-events-auto z-10 grid size-6 shrink-0 place-items-center rounded-full border transition hover:border-[var(--cal-gold)] hover:text-[var(--cal-gold)] focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none ${
                              isOverridden
                                ? `border-[var(--cal-gold)]/70 bg-[var(--cal-gold)]/15 ${GOLD}`
                                : `border-[var(--cal-border-hover)] ${TEXT} opacity-0 group-focus-within:opacity-100 group-hover:opacity-100`
                            }`}
                          >
                            <PenLine size={12} aria-hidden />
                          </button>
                        </div>
                      </div>
                      <div className="pointer-events-none relative flex-auto px-3 pt-1 max-[1099px]:pr-1 max-[1099px]:pl-2.5">
                        {(day.rank === 'solemnity' || day.rank === 'feast') && (
                          <span
                            data-rank-pill
                            className={`mb-1 inline-block max-w-full rounded-md border px-1.5 py-0.5 text-[10px] leading-tight font-extrabold tracking-wide break-words uppercase max-[1099px]:px-1 max-[1099px]:tracking-normal ${
                              day.rank === 'solemnity'
                                ? `border-[var(--cal-gold)]/70 bg-[var(--cal-gold)]/20 ${GOLD}`
                                : `border-[var(--cal-border-hover)] bg-[var(--cal-badge)] ${TEXT}`
                            }`}
                          >
                            {t(`calRank_${day.rank}`)}
                          </span>
                        )}
                        {simbang !== null && <p className={`mb-1 text-[10px] leading-tight font-bold ${GOLD}`}>{t('calSimbang', { n: simbang })}</p>}
                        <p
                          className={`text-left break-words whitespace-normal [overflow-wrap:anywhere] ${dayTitleFit(displayTitle.length)} ${
                            isOverridden ? `font-bold ${GOLD}` : festive ? `font-bold ${TEXT}` : `font-medium ${MUTED}`
                          }`}
                        >
                          {isOverridden && <span className="sr-only">{t('calNoteCustom')}: </span>}
                          {displayTitle}
                        </p>
                      </div>
                      <div className="pointer-events-none relative mt-auto flex flex-none flex-col gap-1 px-1.5 pt-2 pb-1.5 pl-2.5">
                        {shownBadges}
                        {moreCount > 0 && <span className={`px-1 text-[11px] font-bold ${MUTED}`}>{t('calMore', { n: moreCount })}</span>}
                        <div className="grid">
                          {unplanned && (
                            <span
                              aria-hidden
                              className={`self-center justify-self-start rounded-full border border-dashed border-[var(--cal-border-hover)] px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase [grid-area:1/1] ${MUTED} ${selected ? 'opacity-0' : 'group-focus-within:opacity-0 group-hover:opacity-0'}`}
                            >
                              {t('calNoPlanShort')}
                            </span>
                          )}
                          {/* Create and, on a vigil day, + Vigil Holy Mass share this row, so the day is no taller than its neighbours. */}
                          <div className="flex min-w-0 gap-0.5 [grid-area:1/1]">
                            <button
                              type="button"
                              onClick={() => setCreateFor(iso)}
                              aria-label={kind === 'mass' && massOnDay.length > 0 ? `${t('addSchedule')}: ${longDate(iso)}` : t('calCreateFor', { date: longDate(iso) })}
                              title={unplanned ? t('calAddMass') : t('calCreatePlan')}
                              className={`pointer-events-auto z-10 inline-flex min-w-0 items-center justify-center gap-1 rounded-md border border-dashed border-[var(--cal-gold)]/70 py-1 text-[11px] font-extrabold tracking-wide uppercase ${hasVigil ? 'w-5 shrink-0' : 'flex-1 px-1.5'} ${GOLD} transition hover:border-solid hover:bg-[var(--cal-gold)] hover:text-[var(--cal-on-gold)] focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none ${
                                count === 0 && selected ? 'opacity-100' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
                              }`}
                            >
                              <Plus size={12} strokeWidth={3} className="shrink-0" aria-hidden />
                              {!hasVigil && <span className="truncate">{unplanned ? t('calAddMass') : t('calCreatePlan')}</span>}
                            </button>
                            {hasVigil && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVigilFor(iso);
                                  setCreateFor(iso);
                                }}
                                aria-label={`${t('calVigil')}: ${longDate(iso)}`}
                                title={t('calVigil')}
                                className={`pointer-events-auto z-10 inline-flex min-w-0 flex-1 items-center justify-center gap-0.5 rounded-md border border-dashed border-[var(--cal-border-hover)] py-1 text-[10px] font-bold tracking-tight ${TEXT} opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:border-[var(--cal-gold)] focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none`}
                              >
                                <Plus size={11} strokeWidth={3} className="shrink-0" aria-hidden />
                                <span className="truncate">{t('calVigil')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Legend ── */}
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--cal-border)] px-5 py-3 text-xs ${TEXT}`}>
        <span className={`font-extrabold tracking-wider uppercase ${MUTED}`}>{t('calLegend')}</span>
        {COLORS.map((color) => (
          <span key={color} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`h-3.5 w-1 rounded-sm ${COLOR_SWATCH[color]}`} />
            {t(`color_${color}`)}
          </span>
        ))}
        <span className="ml-auto inline-flex flex-wrap items-center gap-3 font-semibold">
          {kind === 'mass' && <span className="inline-flex items-center gap-1"><Church size={13} aria-hidden /> {t('calBadgeMass')}</span>}
          {kind === 'pw' && <span className={`inline-flex items-center gap-1 ${GOLD}`}><Guitar size={13} aria-hidden /> {t('calBadgePw')}</span>}
          <span className={`inline-flex items-center gap-1 ${DONE}`}><Check size={13} strokeWidth={3} aria-hidden /> {t('calReady')}</span>
        </span>
      </div>

      {/* The popover and the dialog go to the body: the calendar's backdrop blur would otherwise make it their frame, not the window. */}
      {popover && createPortal(
        <DayPlansPopover
          t={t}
          title={t('calPickTitle', { date: longDate(popover.iso) })}
          plans={plansOn(popover.iso)}
          top={popover.top}
          left={popover.left}
          onOpen={(plan) => {
            setPopover(null);
            onOpen(plan);
          }}
          onCreate={() => {
            setCreateFor(popover.iso);
            setPopover(null);
          }}
          onClose={() => setPopover(null)}
        />,
        document.body,
      )}

      {schedulesFor && createPortal(
        <DaySchedulesDialog
          key={schedulesFor}
          t={t}
          iso={schedulesFor}
          dateLabel={longDate(schedulesFor)}
          plans={massByDate.get(schedulesFor) ?? []}
          onOpen={(id) => {
            setSchedulesFor(null);
            onOpen({ kind: 'mass', id });
          }}
          onAdd={() => {
            setCreateFor(schedulesFor);
            setSchedulesFor(null);
          }}
          onClose={() => setSchedulesFor(null)}
        />,
        document.body,
      )}

      {createFor && createPortal(
        <CreatePlanDialog
          key={`${createFor}:${vigil}`}
          t={t}
          dateLabel={longDate(createFor)}
          weekdayName={weekdayLongOf(createFor)}
          onCreateSchedules={(name, schedules, gloria, nameFor, nextDayFor, reuseFor) => onCreateSchedules(createFor, name, schedules, gloria, nameFor, nextDayFor, reuseFor)}
          allPlans={massPlans}
          defaultLanguage={scheduleLanguageForPlan(massLanguageOf(lang))}
          ordoName={days.get(createFor)?.name ?? ordoDay(createFor).name}
          // A Praise & Worship session is named for itself, not for the day's feast, which stays in the subtitle.
          suggestedName={kind === 'pw' ? t('pwSessionName', { day: weekdayLongOf(createFor), kind: t('pwPreset_praise') }) : vigil ? vigilName(createFor) : (customNoteOf(createFor) ?? days.get(createFor)?.name ?? ordoDay(createFor).name)}
          pwSessions={pwSessions}
          shortDate={(day) => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${day}T12:00:00`))}
          initialSchedule={vigil ? { ...EMPTY_SCHEDULE, massTime: vigilOf(createFor) === 'christmas' ? '8:00 PM' : '5:00 PM' } : undefined}
          vigil={vigil}
          color={(days.get(createFor) ?? calendarDayOf(createFor)).color}
          pwSlotCount={pwSlotCount}
          kinds={[kind]}
          iso={createFor}
          dayPlans={massByDate.get(createFor) ?? []}
          onOpenExisting={(id) => {
            setCreateFor(null);
            onOpen({ kind: 'mass', id });
            setVigilFor(null);
          }}
          onCreate={(made, name, schedule, anticipated, gloria, reuseFrom, stay) => onCreate(made, createFor, name, schedule, anticipated, gloria, reuseFrom, stay)}
          onClose={() => {
            setVigilFor(null);
            setCreateFor(null);
          }}
        />,
        document.body,
      )}

      {noteFor && createPortal(
        <DayNoteDialog
          key={noteFor}
          t={t}
          dateLabel={longDate(noteFor)}
          ordoName={days.get(noteFor)?.name ?? ordoDay(noteFor).name}
          current={customNoteOf(noteFor)}
          color={(days.get(noteFor) ?? calendarDayOf(noteFor)).color}
          onSave={(note) => onSaveDayNote(noteFor, note)}
          onClose={() => setNoteFor(null)}
        />,
        document.body,
      )}
    </section>
  );
}

function groupByDate<T extends { liturgicalDate: string }>(rows: T[]) {
  const out = new Map<string, T[]>();
  for (const row of rows) out.set(row.liturgicalDate, [...(out.get(row.liturgicalDate) ?? []), row]);
  return out;
}

/** Closes on Escape and on a press outside `ref`. */
function useDismiss(ref: React.RefObject<HTMLElement | null>, onClose: () => void, outside = true) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (outside && ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [ref, onClose, outside]);
}

/** A day with more than one plan: which to open, or make another. */
function DayPlansPopover({ t, title, plans, top, left, onOpen, onCreate, onClose }: {
  t: PlannerT; title: string; plans: DayPlan[]; top: number; left: number;
  onOpen: (plan: PlanRef) => void; onCreate: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose);
  useEffect(() => ref.current?.querySelector<HTMLButtonElement>('button')?.focus(), []);
  const item = 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none';
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={title}
      style={{ top, left }}
      className={`planner-cal fixed z-50 w-72 rounded-xl border border-[var(--cal-border-hover)] ${SURFACE} p-1.5 shadow-2xl shadow-black/50`}
    >
      <p className={`px-3 pt-1.5 pb-2 text-[11px] font-extrabold tracking-wider uppercase ${MUTED}`}>{title}</p>
      {plans.map((plan) => (
        <button key={`${plan.kind}:${plan.id}`} type="button" role="menuitem" onClick={() => onOpen(plan)}
          className={`${item} ${plan.kind === 'pw' ? GOLD : TEXT} hover:bg-[var(--cal-cell-hover)]`}>
          {plan.kind === 'mass' ? <Church size={16} className="shrink-0" aria-hidden /> : <Guitar size={16} className="shrink-0" aria-hidden />}
          <span className="min-w-0 flex-1">
            <span className="block">{plan.kind === 'mass' ? t('calOpenMass') : t('calOpenPw')}</span>
            <span className={`block truncate text-xs font-medium ${MUTED}`}>{plan.name}</span>
          </span>
        </button>
      ))}
      <div className="my-1 h-px bg-[var(--cal-border-hover)]" aria-hidden />
      <button type="button" role="menuitem" onClick={onCreate} className={`${item} ${GOLD} hover:bg-[var(--cal-gold)]/15`}>
        <Plus size={16} className="shrink-0" aria-hidden /> {t('calAddPlan')}
      </button>
    </div>
  );
}

/** Create a plan for a day: a Holy Mass plan (its four parts, with the day's readings) or a Praise & Worship session (the built-in lineup). */
function CreatePlanDialog({ t, iso, weekdayName, onCreateSchedules, dateLabel, ordoName, suggestedName, color, pwSlotCount, kinds, dayPlans, onOpenExisting, onCreate, onClose, initialSchedule, vigil, defaultLanguage, allPlans, pwSessions, shortDate }: {
  /** Every Praise & Worship session, to find the previous one. */
  pwSessions: readonly PwSessionSummary[]; shortDate: (iso: string) => string;
  /** Every Holy Mass plan, to find last Sunday's. */
  allPlans: readonly PlanSummary[];
  /** The schedule language chosen when the dialog opens: the app language's. */
  defaultLanguage: string;
  /** For + Vigil Holy Mass: the evening time it starts with, and the choice of the next day's readings. */
  initialSchedule?: MassSchedule; vigil?: boolean;
  t: PlannerT; iso: string; dateLabel: string; weekdayName: string; onCreateSchedules: (name: string, schedules: MassSchedule[], gloria?: boolean, nameFor?: (schedule: MassSchedule) => string, nextDayFor?: (schedule: MassSchedule) => boolean, reuseFor?: (schedule: MassSchedule) => number | undefined) => Promise<void>; ordoName: string; suggestedName: string; color: LiturgicalColor; pwSlotCount: number;
  /** The kinds of plan offered: the calendar's own kind, so each calendar only makes its own plans. */
  kinds: readonly PlanKind[];
  /** The day's Holy Mass plans, for the taken-time warning, and Open Existing beside it. */
  dayPlans: readonly PlanSummary[]; onOpenExisting: (id: number) => void;
  onCreate: (kind: PlanKind, name: string, schedule?: MassSchedule, anticipated?: boolean, gloria?: boolean, reuseFrom?: number, stay?: boolean) => Promise<string | void>; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // The plan is named after the day's own title when it has one, else its Ordo name.
  const [name, setName] = useState(suggestedName.slice(0, 120));
  // The time and language: a Holy Mass's, or a Praise & Worship session's.
  // On a Sunday it opens on the first saved Holy Mass the day does not have yet, in its saved language.
  const [schedule, setSchedule] = useState<MassSchedule>(() => {
    const saved = !initialSchedule && !vigil && kinds.includes('mass') && dateOfIso(iso).getDay() === 0
      ? weekdaySlots(useUi.getState().massTimes, 0).find((slot) => !timeConflictOf(dayPlans, iso, slot.massTime))
      : undefined;
    const start = initialSchedule ?? saved;
    // Praise & Worship starts with no language, since a chosen one narrows its song library.
    return { ...EMPTY_SCHEDULE, ...start, massLanguage: start?.massLanguage || (kinds.includes('pw') ? '' : defaultLanguage) };
  });
  const [reuse, setReuse] = useState(false);
  // The sessions whose lineup may be copied, as they stood when the dialog opened, so Create & Add Another never offers its own new one.
  const [candidates] = useState(() => (kinds.includes('pw') ? previousPwSessions(pwSessions, iso) : []));
  const [copyFromId, setCopyFromId] = useState(() => candidates[0]?.id);
  const previous = candidates.find((s) => s.id === copyFromId) ?? null;
  // Each choice as listed: name, date, then time and language. Choices that would read the same are numbered.
  const copyChoices = candidates.map((s, i) => {
    const label = (c: PwSessionSummary) => [withoutCopySuffix(c.name), shortDate(c.liturgicalDate), scheduleText(t, sessionSchedule(c), true)].filter(Boolean).join(' · ');
    const own = label(s);
    const earlier = candidates.slice(0, i).filter((c) => label(c) === own).length;
    return { id: s.id, label: earlier ? `${own} (${earlier + 1})` : own };
  });
  const [copyLineup, setCopyLineup] = useState(false);
  // The Copy from list already names its session and date, so the line under it does not repeat them.
  const showCopyList = copyLineup || candidates.length > 1;
  const [anticipated, setAnticipated] = useState(true);
  const [busy, setBusy] = useState<PlanKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The Holy Mass Create & Add Another last made.
  const [added, setAdded] = useState<string | null>(null);
  // While a plan is being made, Escape and a click outside do nothing: the dialog closes when the editor opens.
  useDismiss(panel, () => {
    if (!busy) onClose();
  });
  // A Holy Mass at a time the day already has is not made: the form says so, with Open Existing.
  const conflict = kinds.includes('mass') ? timeConflictOf(dayPlans, iso, schedule.massTime) : null;

  // The parish's weekly Holy Mass times (Settings, Church Profile). A vigil takes its own readings, so it neither saves nor uses them.
  const parishTimes = useUi((s) => s.massTimes);
  const weekday = new Date(`${iso}T12:00:00`).getDay();
  const weekly = kinds.includes('mass') && !vigil;
  const savedSlots = weekly ? weekdaySlots(parishTimes, weekday) : [];
  const openSlots = savedSlots.filter((slot) => !timeConflictOf(dayPlans, iso, slot.massTime));
  const forgetSlot = async (massTime: string, label: string) => {
    const times = useUi.getState().massTimes;
    if (isEveryDaySlot(times, weekday, massTime) && !(await confirmDialog(t('savedRemoveEveryDay', { slot: label })))) return;
    // Read again: the question no longer blocks the page, so the saved times may have moved on while it was up.
    setUi({ massTimes: forgetWeekdaySlot(useUi.getState().massTimes, weekday, massTime) });
  };
  const [remember, setRemember] = useState(false);
  const canRemember = parseMassTime(schedule.massTime) != null;
  // Simbang Gabi's dawn times are for nine days only: they are never saved as the parish's weekly times.
  const offerRemember = weekly && !isSimbangGabiWindow(iso);
  // A vigil is its own Holy Mass (December 24 evening is Christmas), so it takes no novena day.
  const novenaAt = (massTime: string) => (kinds.includes('mass') && !vigil ? simbangNovenaOf(iso, massTime) : null);
  const tagAt = (massTime: string) => {
    const at = novenaAt(massTime);
    return at ? t('calSimbang', { n: at.day }) : '';
  };
  const novena = novenaAt(schedule.massTime);
  const simbangTag = tagAt(schedule.massTime);
  // Read from the name itself, so editing the name by hand cannot leave the chip out of step.
  const tagged = novena !== null && hasPlanTag(name, simbangTag);
  // A tagged name follows the time to its novena day (adjusted while rendering, so no frame shows the old day).
  const [shownTag, setShownTag] = useState(simbangTag);
  if (shownTag !== simbangTag) {
    setShownTag(simbangTag);
    if (shownTag && hasPlanTag(name, shownTag)) setName(name.replace(shownTag, simbangTag));
  }
  const nameAt = (massTime: string) => (tagged ? name.replace(simbangTag, tagAt(massTime)) : name);
  // A tagged evening Misa de Gallo is the next day's Holy Mass, saved on this date.
  const nextDayAt = (massTime: string) => tagged && simbangTakesNextDay(iso, massTime);
  const scheduleSummary = scheduleText(t, schedule);
  // Last Sunday's Holy Mass in the same language, whose sung responses the new one may reuse. A vigil takes none.
  const reuseSource = (slot: MassSchedule) => {
    if (!weekly) return null;
    const sung = reusableSlots(nextDayAt(slot.massTime) ? nextDayOf(iso) : iso, tagged);
    return lastSundayPlan(allPlans, iso, slot, planLanguageForSchedule(defaultLanguage) ?? undefined, sung);
  };
  const reusable = reuseSource(schedule);
  // The season and Sunday cycle pill, on Sundays.
  const sunday = weekday === 0 ? { season: seasonOf(dateOfIso(iso)), cycle: sundayCycleOf(dateOfIso(iso)) } : null;
  const twin = kinds.includes('mass') && !conflict ? findUntimedTwin(dayPlans, { name, ...schedule }) : null;

  const createSaved = async () => {
    if (busy || !name.trim()) return;
    setBusy('mass');
    setError(null);
    try {
      await onCreateSchedules(name.trim(), openSlots, tagged, (slot) => nameAt(slot.massTime).trim(), (slot) => nextDayAt(slot.massTime), reuse && reusable ? (slot) => reuseSource(slot)?.id : undefined);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  // `stay`: Create & Add Another, which keeps the dialog open for the day's next time.
  const create = async (kind: PlanKind, stay = false) => {
    if (busy || !name.trim() || (kind === 'mass' && conflict)) return;
    setBusy(kind);
    setError(null);
    setAdded(null);
    try {
      // A Praise & Worship session's `reuseFrom` is the previous session, whose lineup it takes.
      const warning = kind === 'pw'
        ? await onCreate(kind, name.trim(), schedule, false, false, copyLineup ? previous?.id : undefined, stay)
        : await onCreate(kind, name.trim(), kind === 'mass' ? schedule : undefined, kind === 'mass' && ((vigil && anticipated) || nextDayAt(schedule.massTime)), kind === 'mass' && tagged, kind === 'mass' && reuse ? reusable?.id : undefined, stay);
      // Saved only once the plan exists: this one and the day's timed Holy Masses, less any anticipated vigil (it has the next day's readings).
      if (kind === 'mass' && offerRemember && remember && canRemember) {
        setUi({ massTimes: rememberWeekdaySlots(useUi.getState().massTimes, weekday, [...dayPlans.filter((p) => requiredDateOf(iso, p.filledSlots) === iso), schedule]) });
      }
      if (stay) {
        setAdded(kind === 'mass' ? scheduleSummary : [name.trim(), scheduleSummary].filter(Boolean).join(' · '));
        setError(warning || null);
        setSchedule((current) => ({ ...current, massTime: '' }));
        setBusy(null);
      }
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void create(kinds[0] ?? 'mass');
  };

  const option = 'flex w-full items-start gap-3 rounded-xl border-2 p-4 text-left transition focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none disabled:cursor-wait disabled:opacity-60';
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 pt-title-bar backdrop-blur-sm" style={NO_DRAG}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-plan-title"
        style={NO_DRAG}
        className={`planner-cal relative max-h-dialog w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--cal-border-hover)] ${SURFACE} shadow-2xl shadow-black/60`}
      >
        <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${COLOR_SWATCH[color]}`} />
        <form onSubmit={submit} className="flex flex-col gap-4 p-6 pl-7">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-extrabold tracking-wider uppercase ${GOLD}`}>{t('createTitle')}</p>
              <h2 id="create-plan-title" className="mt-1 text-2xl leading-tight font-extrabold text-[var(--cal-date)]">{dateLabel}</h2>
              <p className={`mt-1 font-serif text-base italic ${TEXT}`}>{ordoName}</p>
              {sunday && (
                <p data-season-badge className={`mt-2 mr-1.5 inline-flex rounded-full border ${COLOR_PILL[color]} px-2.5 py-0.5 text-[11px] font-extrabold tracking-wider uppercase ${TEXT}`}>
                  {t(`calSeason_${sunday.season}`)} · {t('sundayYear', { c: sunday.cycle })}
                </p>
              )}
              {novena && (
                <p data-simbang-badge className={`mt-2 inline-flex rounded-full border border-[var(--cal-gold)]/60 bg-[var(--cal-gold)]/15 px-2.5 py-0.5 text-[11px] font-extrabold tracking-wider uppercase ${GOLD}`}>
                  {t(novena.anticipated ? 'simbangBadgeAnticipated' : 'simbangBadge', { n: novena.day })}
                </p>
              )}
            </div>
            <button type="button" onClick={onClose} disabled={busy !== null} aria-label={t('cancel')} title={t('cancel')} className={`${ROUND_BTN} size-9 shrink-0`}>
              <X size={18} aria-hidden />
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="create-plan-name" className={`text-xs font-bold tracking-wide uppercase ${MUTED}`}>{t('createName')}</label>
              {novena && (
                <button
                  type="button"
                  data-simbang-chip
                  aria-pressed={tagged}
                  disabled={busy !== null}
                  title={t('simbangChipHint')}
                  onClick={() => setName(togglePlanTag(name, simbangTag))}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none ${tagged ? `border-[var(--cal-gold)] bg-[var(--cal-gold)]/20 ${GOLD}` : `border-[var(--cal-border-hover)] bg-[var(--cal-cell)] ${TEXT} hover:border-[var(--cal-gold)]`}`}
                >
                  {tagged && <Check size={12} strokeWidth={3} aria-hidden />}
                  {t('simbangChip')}
                </button>
              )}
            </div>
            <input
              id="create-plan-name"
              autoFocus
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`h-11 rounded-lg border border-[var(--cal-border-hover)] bg-[var(--cal-cell)] px-3 text-base font-semibold normal-case tracking-normal ${TEXT} outline-none focus:border-[var(--cal-gold)] focus:ring-1 focus:ring-[var(--cal-gold)]`}
            />
            {novena && <p className={`text-xs font-medium ${MUTED}`}>{t('simbangChipHint')}</p>}
            {kinds.includes('pw') && (
              <div role="group" aria-label={t('pwPresets')} className="flex flex-wrap gap-1.5">
                {PW_NAME_PRESETS.map((id) => {
                  const preset = t(`pwPreset_${id}`);
                  // Lit only while the plan name is this preset's own name; the "<Weekday> <preset>" default the dialog opens with lights none.
                  const on = matchesPresetName(name, preset);
                  return (
                    <button
                      key={id}
                      type="button"
                      data-pw-preset={id}
                      aria-pressed={on}
                      disabled={busy !== null}
                      onClick={() => setName(preset)}
                      className={`inline-flex h-7 items-center rounded-full border px-3 text-xs font-bold transition focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none ${on ? `border-[var(--cal-gold)] bg-[var(--cal-gold)]/20 ${GOLD}` : `border-[var(--cal-border-hover)] bg-[var(--cal-cell)] ${TEXT} hover:border-[var(--cal-gold)]`}`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {kinds.includes('mass') && (
            <ScheduleFields
              t={t}
              iso={iso}
              value={schedule}
              onChange={setSchedule}
              taken={(time) => timeConflictOf(dayPlans, iso, time) !== null}
              timeHint={conflict ? <TimeConflictBanner t={t} conflict={conflict} onOpenExisting={onOpenExisting} /> : twin && (
                <p role="status" data-untimed-twin className="-mt-2 flex items-start gap-2 rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-2 text-sm font-semibold text-[var(--cal-date)]">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-500" aria-hidden />
                  {t('untimedTwin')}
                </p>
              )}
            />
          )}
          {kinds.includes('pw') && (
            <ScheduleFields
              t={t}
              value={schedule}
              onChange={setSchedule}
              timeLabel={t('pwTime')}
              presets={PW_TIME_PRESETS}
              example={t('massTimeExample', { times: '3:00 PM, 6:00 PM, 7:30 PM' })}
              languages={PW_LANGUAGES}
              allowOther={false}
              languageHint={t('pwLanguageHint')}
            />
          )}
          {previous && (
            <div className="flex flex-col gap-1">
              <label className={`flex items-center gap-2.5 text-sm font-bold ${TEXT}`}>
                <input type="checkbox" data-copy-lineup checked={copyLineup} disabled={busy !== null} onChange={(e) => setCopyLineup(e.target.checked)} className="size-4 shrink-0 accent-[var(--cal-gold)]" />
                {t('pwCopyLineup')}
              </label>
              {showCopyList && (
                <select
                  data-copy-source
                  aria-label={t('pwCopyFrom')}
                  title={t('pwCopyFrom')}
                  value={previous.id}
                  disabled={busy !== null}
                  // Picking a session is asking to copy it.
                  onChange={(e) => {
                    setCopyFromId(Number(e.target.value));
                    setCopyLineup(true);
                  }}
                  className={`h-9 w-full rounded-lg border border-[var(--cal-border-hover)] bg-[var(--cal-cell)] px-2.5 text-sm font-semibold ${TEXT} outline-none focus:border-[var(--cal-gold)] focus:ring-1 focus:ring-[var(--cal-gold)]`}
                >
                  {copyChoices.map((choice) => (
                    <option key={choice.id} value={choice.id} className="bg-[var(--cal-surface)]">{choice.label}</option>
                  ))}
                </select>
              )}
              <p className={`text-xs font-medium ${MUTED}`}>{showCopyList ? t('pwCopyLineupInto') : t('pwCopyLineupHint', { name: withoutCopySuffix(previous.name), date: shortDate(previous.liturgicalDate) })}</p>
            </div>
          )}
          {offerRemember && (
            <div className="flex flex-col gap-1">
              <label className={`flex items-center gap-2.5 text-sm font-bold ${TEXT} ${canRemember ? '' : 'opacity-50'}`}>
                <input type="checkbox" checked={remember && canRemember} disabled={!canRemember || busy !== null} onChange={(e) => setRemember(e.target.checked)} className="size-4 shrink-0 accent-[var(--cal-gold)]" />
                {t('rememberSchedule', { day: weekdayName })}
              </label>
              <p className={`text-xs font-medium ${MUTED}`}>{t('rememberScheduleHint')}</p>
            </div>
          )}
          {reusable && (
            <div className="flex flex-col gap-1">
              <label className={`flex items-center gap-2.5 text-sm font-bold ${TEXT}`}>
                <input type="checkbox" data-reuse-responses checked={reuse} disabled={busy !== null} onChange={(e) => setReuse(e.target.checked)} className="size-4 shrink-0 accent-[var(--cal-gold)]" />
                {t('reuseResponses')}
              </label>
              <p className={`text-xs font-medium ${MUTED}`}>{t('reuseResponsesHint', { name: [reusable.name, scheduleText(t, { ...EMPTY_SCHEDULE, massTime: reusable.massTime ?? '', massLanguage: reusable.massLanguage ?? '' })].filter(Boolean).join(' · ') })}</p>
            </div>
          )}
          {nextDayAt(schedule.massTime) && <p className={`text-sm font-semibold ${GOLD}`}>{t('calVigilHintNext')}</p>}
          {vigil && (
            <div className="flex flex-col gap-1.5">
              <label className={`flex items-center gap-2.5 text-sm font-bold ${TEXT}`}>
                <input type="checkbox" checked={anticipated} disabled={busy !== null} onChange={(e) => setAnticipated(e.target.checked)} className="size-4 shrink-0 accent-[var(--cal-gold)]" />
                {t('calVigilAnticipated')}
              </label>
              <p className={`text-sm font-semibold ${GOLD}`}>{t(anticipated ? 'calVigilHintNext' : 'calVigilHint')}</p>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            {kinds.includes('mass') && (
            <button type="submit" disabled={busy !== null || !name.trim() || conflict !== null} className={`${option} border-[var(--cal-border-hover)] bg-[var(--cal-cell)] hover:border-[var(--cal-date)]`}>
              <span className={`grid size-11 shrink-0 place-items-center rounded-lg border-l-4 bg-[var(--cal-badge)] ${COLOR_EDGE[color]} ${TEXT}`}>
                {busy === 'mass' ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Church size={20} aria-hidden />}
              </span>
              <span className="min-w-0">
                <span className="block text-base font-extrabold text-[var(--cal-date)]">{busy === 'mass' ? t('createBusy') : t('calCreate')}</span>
                <span className={`mt-0.5 block text-sm ${MUTED}`}>{tagged
                    ? t(reuse && reusable ? 'createMassSimbangReuseSub' : 'createMassSimbangSub', { tag: simbangTag })
                    : t(reuse && reusable ? 'createMassReuseSub' : 'createMassSub')}</span>
              </span>
              {scheduleSummary && (
                <span data-schedule-summary className={`ml-auto max-w-[45%] shrink-0 self-center truncate rounded-full border border-[var(--cal-gold)]/60 bg-[var(--cal-gold)]/15 px-2.5 py-1 text-xs font-extrabold tabular-nums ${GOLD}`}>
                  {scheduleSummary}
                </span>
              )}
            </button>
            )}
            {kinds.includes('mass') && !vigil && !conflict && parseMassTime(schedule.massTime) != null && (
              <button
                type="button"
                data-create-another
                onClick={() => void create('mass', true)}
                disabled={busy !== null || !name.trim()}
                className={`inline-flex h-9 items-center gap-1.5 self-end rounded-full border border-[var(--cal-border-hover)] px-3.5 text-xs font-bold ${TEXT} transition hover:border-[var(--cal-gold)] focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none disabled:cursor-wait disabled:opacity-60`}
              >
                <CalendarPlus size={14} aria-hidden /> {t('createAnother')}
              </button>
            )}
            {added && kinds.includes('mass') && <p role="status" data-created-another className={`text-sm font-semibold ${DONE}`}>{t('createdAnother', { schedule: added })}</p>}
            {savedSlots.length > 0 && (
              <div data-saved-schedule className="flex flex-col gap-2 rounded-xl border-2 border-[var(--cal-gold)]/50 bg-[var(--cal-gold)]/10 p-2">
                {openSlots.length > 0 ? (
                  <button type="button" onClick={() => void createSaved()} disabled={busy !== null || !name.trim()} className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition hover:bg-[var(--cal-gold)]/10 focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none disabled:cursor-wait disabled:opacity-60">
                    <span className={`grid size-11 shrink-0 place-items-center rounded-lg bg-[var(--cal-gold)]/20 ${GOLD}`}>
                      <CalendarPlus size={20} aria-hidden />
                    </span>
                    <span className={`block text-base font-extrabold ${GOLD}`}>{t('createSavedSchedule', { day: weekdayName, n: openSlots.length })}</span>
                  </button>
                ) : (
                  <p className={`px-2 pt-1 text-sm font-extrabold ${GOLD}`}>{t('savedSchedule', { day: weekdayName })}</p>
                )}
                <ul className="flex flex-wrap gap-1.5 px-2 pb-1">
                  {savedSlots.map((slot) => {
                    const label = scheduleLabel(slot, { languageLabel: scheduleLanguageLabel(t) });
                    const used = !openSlots.includes(slot);
                    return (
                      <li key={slot.massTime} className={`inline-flex items-center gap-1 rounded-full border border-[var(--cal-border-hover)] bg-[var(--cal-cell)] py-0.5 pr-0.5 pl-2.5 text-xs font-bold tabular-nums ${used ? MUTED : TEXT}`}>
                        {used && <Check size={12} strokeWidth={3} className="text-ok" role="img" aria-label={t('timeTaken')} />}
                        {label}
                        <button type="button" onClick={() => forgetSlot(slot.massTime, label)} disabled={busy !== null} aria-label={t('savedRemove', { slot: label })} title={t('savedRemove', { slot: label })} className="grid size-6 place-items-center rounded-full transition hover:bg-danger/20 hover:text-danger focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none disabled:opacity-50">
                          <X size={12} strokeWidth={3} aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {kinds.includes('pw') && (
            <button type={kinds[0] === 'pw' ? 'submit' : 'button'} onClick={(e) => { e.preventDefault(); void create('pw'); }} disabled={busy !== null || !name.trim()} className={`${option} border-[var(--cal-gold)]/50 bg-[var(--cal-gold)]/10 hover:border-[var(--cal-gold)]`}>
              <span className={`grid size-11 shrink-0 place-items-center rounded-lg bg-[var(--cal-gold)]/20 ${GOLD}`}>
                {busy === 'pw' ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Guitar size={20} aria-hidden />}
              </span>
              <span className="min-w-0">
                <span className={`block text-base font-extrabold ${GOLD}`}>{busy === 'pw' ? t('createBusy') : t('createPw')}</span>
                <span className={`mt-0.5 block text-sm ${MUTED}`}>{copyLineup && previous ? t('pwCreateCopySub', { name: withoutCopySuffix(previous.name) }) : t('createPwSub', { n: pwSlotCount })}</span>
              </span>
              {scheduleSummary && (
                <span data-schedule-summary className={`ml-auto max-w-[45%] shrink-0 self-center truncate rounded-full border border-[var(--cal-gold)]/60 bg-[var(--cal-gold)]/15 px-2.5 py-1 text-xs font-extrabold tabular-nums ${GOLD}`}>
                  {scheduleSummary}
                </span>
              )}
            </button>
            )}
            {kinds.includes('pw') && (
              <button
                type="button"
                data-create-another-pw
                onClick={() => void create('pw', true)}
                disabled={busy !== null || !name.trim()}
                className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl border-2 border-[var(--cal-border-hover)] px-4 text-sm font-bold ${TEXT} transition hover:border-[var(--cal-gold)] focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none disabled:cursor-wait disabled:opacity-60`}
              >
                <CalendarPlus size={16} aria-hidden /> {t('createAnother')}
              </button>
            )}
            {added && kinds.includes('pw') && <p role="status" data-created-another className={`text-sm font-semibold ${DONE}`}>{t('pwCreatedAnother', { name: added })}</p>}
          </div>

          {error && <p role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        </form>
      </div>
    </div>
  );
}

/** A day's own title: shown on the calendar in place of its Ordo name. Saving a blank title, or Restore, shows the Ordo name again. */
function DayNoteDialog({ t, dateLabel, ordoName, current, color, onSave, onClose }: {
  t: PlannerT; dateLabel: string; ordoName: string; current: string | null; color: LiturgicalColor;
  onSave: (note: string) => Promise<void>; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useDismiss(panel, () => {
    if (!busy) onClose();
  });

  const save = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(value);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(note);
  };

  const button = 'inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-extrabold transition focus-visible:ring-2 focus-visible:ring-[var(--cal-gold)] focus-visible:outline-none disabled:cursor-wait disabled:opacity-60';
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 pt-title-bar backdrop-blur-sm">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="day-note-title"
        className={`planner-cal relative w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--cal-border-hover)] ${SURFACE} shadow-2xl shadow-black/60`}
      >
        <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${COLOR_SWATCH[color]}`} />
        <form onSubmit={submit} className="flex flex-col gap-4 p-6 pl-7">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-extrabold tracking-wider uppercase ${GOLD}`}>{t('calNoteTitle')}</p>
              <h2 id="day-note-title" className="mt-1 text-2xl leading-tight font-extrabold text-[var(--cal-date)]">{dateLabel}</h2>
              <p className={`mt-1 font-serif text-base italic ${TEXT}`}>{t('calNoteOrdo', { name: ordoName })}</p>
            </div>
            <button type="button" onClick={onClose} disabled={busy} aria-label={t('cancel')} title={t('cancel')} className={`${ROUND_BTN} size-9 shrink-0`}>
              <X size={18} aria-hidden />
            </button>
          </div>

          <label className={`flex flex-col gap-1.5 text-xs font-bold tracking-wide uppercase ${MUTED}`}>
            {t('calNoteLabel')}
            {/* A wrapping box so a long title can be read whole while it is written. The title is kept as one line (the main process
                folds line breaks too), so Enter saves and pasted line breaks become spaces. */}
            <textarea
              autoFocus
              rows={3}
              maxLength={MAX_NOTE}
              value={note}
              placeholder={t('calNotePlaceholder')}
              onChange={(e) => setNote(e.target.value.replace(/[\r\n]+/g, ' '))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              className={`resize-none rounded-lg border border-[var(--cal-border-hover)] bg-[var(--cal-cell)] px-3 py-2.5 text-base leading-snug font-semibold normal-case tracking-normal break-words whitespace-normal [overflow-wrap:anywhere] ${TEXT} outline-none focus:border-[var(--cal-gold)] focus:ring-1 focus:ring-[var(--cal-gold)]`}
            />
            <span className="flex items-baseline gap-3 text-xs font-medium normal-case tracking-normal">
              {t('calNoteHint')}
              <span aria-hidden className="ml-auto shrink-0 font-mono tabular-nums">{note.length}/{MAX_NOTE}</span>
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {current !== null && (
              <button type="button" onClick={() => void save('')} disabled={busy} className={`${button} border border-[var(--cal-border-hover)] ${TEXT} hover:border-[var(--cal-gold)]`}>
                <RotateCcw size={15} aria-hidden /> {t('calNoteReset')}
              </button>
            )}
            <button type="button" onClick={onClose} disabled={busy} className={`${button} ml-auto ${MUTED} hover:text-[var(--cal-date)]`}>
              {t('cancel')}
            </button>
            <button type="submit" disabled={busy || (current === null && !note.trim())} className={`${button} bg-[var(--cal-gold)] text-[var(--cal-on-gold)] hover:brightness-110`}>
              {busy ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Check size={15} strokeWidth={3} aria-hidden />}
              {busy ? t('calNoteSaving') : t('calNoteSave')}
            </button>
          </div>

          {error && <p role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        </form>
      </div>
    </div>
  );
}
