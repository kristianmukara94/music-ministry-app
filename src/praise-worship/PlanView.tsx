import { useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, Clock, Languages, Plus, Trash2 } from 'lucide-react';
import { formatRunTime, readiness, totalMinutes } from '../../shared/pw.js';
import { DATE_LOCALES } from '../i18n/strings';
import { formatIsoDay, formatIsoWeekday } from '../state/region';
import { useRegion } from '../state/useRegion';
import { useUi } from '../state/ui';
import { LineupRail } from './LineupRail';
import { Library } from './Library';
import { SegmentEditor } from './SegmentEditor';
import { GoLiveTakeover } from './GoLiveTakeover';
import { useQuickLiveController } from './useQuickLiveController';
import { createSession, deleteSession, errorText, flushSave, openSession, setPwState, updateSession, usePw } from './store';
import { usePwT } from './strings';
import { TextCaseSwitch } from '../components/TextCaseSwitch';
import { PrintLineupButton, PrintLineupDialog } from '../planner/PrintLineup';
import { pickPlannerTextCase, usePlannerTextCase } from '../planner/textCase';
import { usePlannerT } from '../planner/strings';
import { usePrintSongs } from '../planner/usePrintSongs';
import { pwPrintLineup } from '../../shared/print-lineup.js';
import { PW_LANGUAGES, PW_TIME_PRESETS, sessionSchedule, songLanguageOfSession } from '../../shared/pw-session.js';
import { MAX_MASS_TIME, canonicalMassTime, normalizeMassLanguage, normalizeMassTime } from '../../shared/mass-schedule.js';
import { scheduleText } from '../planner/MassSchedule';
import type { PwSession } from './types';
import { confirmDialog } from '../components/AppDialog';

const INPUT = 'h-10 rounded-lg border border-fg/15 bg-panel-2 px-3 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent/40';
const BTN = 'inline-flex h-10 items-center justify-center gap-2 rounded-md border border-fg/15 bg-panel-2 px-4 text-sm font-semibold text-fg/85 transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40';
const BTN_ACCENT = 'inline-flex h-10 items-center justify-center gap-2 rounded-md border border-accent bg-accent px-5 text-sm font-bold text-on-accent transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40';

const isoToday = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function NewSessionForm({ onDone }: { onDone?: () => void }) {
  const t = usePwT();
  const pt = usePlannerT();
  const templates = usePw((s) => s.templates);
  const [name, setName] = useState('Praise & Worship Night');
  const [date, setDate] = useState(isoToday);
  const [templateId, setTemplateId] = useState<number | ''>(templates.find((x) => x.builtIn)?.id ?? '');
  // Both optional, as in the calendar's Create a plan. Pressing the chosen time or language again clears it.
  const [time, setTime] = useState('');
  const [language, setLanguage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await createSession({ name, liturgicalDate: date, templateId: templateId === '' ? undefined : templateId, sessionTime: time, sessionLanguage: language });
      onDone?.();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 rounded-[10px] border border-line bg-panel p-4">
      <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-muted">
        {t('sessionName')}
        <input required maxLength={120} value={name} placeholder={t('sessionNamePlaceholder')} onChange={(e) => setName(e.target.value)} className={`${INPUT} text-fg`} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        {t('date')}
        <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT} text-fg`} />
      </label>
      <label className="flex min-w-48 flex-col gap-1 text-xs text-muted">
        {t('template')}
        <select value={templateId} onChange={(e) => setTemplateId(e.target.value === '' ? '' : Number(e.target.value))} className={`${INPUT} text-fg`}>
          {templates.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex w-full flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-end gap-1.5">
          <label className="flex flex-col gap-1 text-xs text-muted">
            {pt('pwTime')}
            <input data-new-session-time maxLength={MAX_MASS_TIME} value={time} placeholder={PW_TIME_PRESETS[2]} onChange={(e) => setTime(e.target.value)} className={`${INPUT} w-44 text-fg tabular-nums`} />
          </label>
          {PW_TIME_PRESETS.map((preset) => {
            const on = canonicalMassTime(time) === preset;
            return (
              <button key={preset} type="button" aria-pressed={on} onClick={() => setTime(on ? '' : preset)} className={`${PILL} mb-1 ${on ? PILL_ON : PILL_OFF}`}>
                {preset}
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-1 text-xs text-muted">
          {pt('scheduleLanguage')}
          <div role="group" aria-label={pt('scheduleLanguage')} className="flex h-10 flex-wrap items-center gap-1.5">
            {PW_LANGUAGES.map((name) => {
              const on = language === name;
              return (
                <button key={name} type="button" data-new-session-language={name} aria-pressed={on} onClick={() => setLanguage(on ? '' : name)} className={`${PILL} ${on ? PILL_ON : PILL_OFF}`}>
                  {pt(`lang_${name}`)}
                </button>
              );
            })}
          </div>
        </div>
        <p className="w-full text-xs text-muted">{pt('pwLanguageHint')}</p>
      </div>
      <button type="submit" className={BTN_ACCENT}>{t('create')}</button>
      {onDone && (
        <button type="button" className={BTN} onClick={onDone}>
          {t('cancel')}
        </button>
      )}
      {error && <p role="alert" className="w-full text-sm text-danger">{error}</p>}
    </form>
  );
}

const PILL = 'inline-flex h-9 items-center rounded-full border px-3 text-xs font-bold tabular-nums transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none';
const PILL_ON = 'border-accent bg-accent text-on-accent';
const PILL_OFF = 'border-fg/15 bg-panel-2 text-fg/80 hover:border-accent/60 hover:text-fg';

/**
 * The open session's time and language, changed in place. A typed time is kept on Enter or on leaving the field, so saving never rewrites it
 * mid-word. Pressing the chosen time or language again clears it.
 */
function SessionScheduleControls({ session }: { session: PwSession }) {
  const pt = usePlannerT();
  const [time, setTime] = useState(session.sessionTime);
  useEffect(() => setTime(session.sessionTime), [session.id, session.sessionTime]);
  const saveTime = (value: string) => {
    const next = normalizeMassTime(value);
    setTime(next);
    if (next !== session.sessionTime) updateSession({ sessionTime: next });
  };
  const language = normalizeMassLanguage(session.sessionLanguage);

  return (
    <div data-session-schedule className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Clock size={15} className="text-accent" aria-hidden />
        <input
          data-session-time
          aria-label={pt('pwTime')}
          title={pt('pwTime')}
          maxLength={MAX_MASS_TIME}
          value={time}
          placeholder={PW_TIME_PRESETS[2]}
          onChange={(e) => setTime(e.target.value)}
          onBlur={(e) => saveTime(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && saveTime(e.currentTarget.value)}
          className={`${INPUT} !h-9 w-28 font-semibold text-fg tabular-nums`}
        />
        {PW_TIME_PRESETS.map((preset) => {
          const on = canonicalMassTime(session.sessionTime) === preset;
          return (
            <button key={preset} type="button" aria-pressed={on} onClick={() => saveTime(on ? '' : preset)} className={`${PILL} ${on ? PILL_ON : PILL_OFF}`}>
              {preset}
            </button>
          );
        })}
      </div>
      <div role="group" aria-label={pt('scheduleLanguage')} className="flex items-center gap-1.5">
        <Languages size={15} className="text-accent" aria-hidden />
        {PW_LANGUAGES.map((name) => {
          const on = language === name;
          return (
            <button
              key={name}
              type="button"
              data-session-language={name}
              aria-pressed={on}
              aria-label={pt(`lang_${name}`)}
              title={pt(`lang_${name}`)}
              onClick={() => updateSession({ sessionLanguage: on ? '' : name })}
              className={`${PILL} ${on ? PILL_ON : PILL_OFF}`}
            >
              {songLanguageOfSession({ sessionLanguage: name })}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-[10px] border border-line bg-panel px-4 py-3">
      <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">{label}</span>
      {children}
    </div>
  );
}

export function PlanView() {
  const t = usePwT();
  const session = usePw((s) => s.session);
  const sessions = usePw((s) => s.sessions);
  const [creating, setCreating] = useState(false);
  const lang = useUi((s) => s.lang);
  const region = useRegion();
  // Quick Live lives here, above the Library, so its cue song outlasts the Library stepping aside for the focus view.
  const quick = useQuickLiveController();
  const focused = usePw((s) => s.isGoLiveFocused) && quick.cue !== null;
  const hymns = usePw((s) => s.hymns);
  const prayers = usePw((s) => s.prayers);
  const pt = usePlannerT();
  // The Planner's text case (Aa / AA / aa), shared with the Holy Mass Planner: the Lineup, the lyrics drawers and the printed lineup.
  const textCase = usePlannerTextCase((s) => s.mode);
  // The toolbar pick also sets the projector case while nothing is on air (see pickPlannerTextCase).
  const setTextCase = pickPlannerTextCase;
  const [printing, setPrinting] = useState(false);
  const printSongs = usePrintSongs(session?.segments.flatMap((s) => s.content.hymnIds) ?? [], printing);

  if (!session) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-muted">{t('noSessions')}</p>
        <NewSessionForm />
      </div>
    );
  }

  const { ready, total, missingSongs } = readiness(session.segments);
  const percent = total ? Math.round((ready / total) * 100) : 0;
  const dateLabel = `${formatIsoWeekday(session.liturgicalDate, DATE_LOCALES[lang])}, ${formatIsoDay(session.liturgicalDate, region)}`;

  return (
    <div className="flex flex-col gap-5">
      {/* Go Live focus: the song's cues take the workspace. Everything below is only hidden, so closing it restores the page as it was. */}
      {focused && <GoLiveTakeover quick={quick} t={t} />}

      {/* Which session: switch, start a new one, or delete this one. */}
      <div className={`flex-wrap items-center gap-2 ${focused ? 'hidden' : 'flex'}`}>
        <label className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
          {t('session')}
          <select
            value={session.id}
            onChange={async (e) => {
              // Read the pick before the first await: React restores a controlled select to the open session as soon as the handler yields.
              const id = Number(e.target.value);
              if (id === session.id) return;
              try {
                await flushSave();
                await openSession(id);
              } catch (err) {
                setPwState({ error: errorText(err) });
              }
            }}
            className={`${INPUT} min-w-60 text-fg normal-case`}
          >
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {[s.name, s.liturgicalDate, scheduleText(pt, sessionSchedule(s))].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={BTN} aria-expanded={creating} onClick={() => setCreating((v) => !v)}>
          <Plus size={16} aria-hidden /> {t('newSession')}
        </button>
        <button
          type="button"
          className={`${BTN} hover:!border-danger/60 hover:!text-danger`}
          onClick={async () => (await confirmDialog(t('confirmDeleteSession', { name: session.name }))) && void deleteSession(session.id)}
        >
          <Trash2 size={16} aria-hidden /> {t('deleteSession')}
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <TextCaseSwitch
            size="md"
            value={textCase}
            onChange={setTextCase}
            labels={{ group: pt('textCase'), original: pt('textCaseOriginal'), uppercase: pt('textCaseUpper'), lowercase: pt('textCaseLower') }}
          />
          <PrintLineupButton onClick={() => setPrinting(true)} />
        </div>
      </div>
      {printing && (
        <PrintLineupDialog
          onClose={() => setPrinting(false)}
          // Exactly the Lineup as arranged: its groups, cards in lineup order and each card's items in play order, with each song's key and intro chords when it has them.
          lineup={pwPrintLineup(session, {
            title: session.name,
            subtitle: dateLabel,
            hymns: { ...hymns, ...printSongs },
            noteTitle: (id) => prayers.find((p) => p.id === id)?.title,
            labels: { pictures: pt('printPictures'), prayer: pt('printPrayer') },
          })}
        />
      )}
      {creating && (
        <div hidden={focused}>
          <NewSessionForm onDone={() => setCreating(false)} />
        </div>
      )}

      <header className={`flex-wrap items-start justify-between gap-5 ${focused ? 'hidden' : 'flex'}`}>
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-wider text-accent uppercase">{t('eyebrow_plan')}</p>
          <h1 className="font-display mt-1 text-4xl leading-tight font-extrabold tracking-tight text-fg xl:text-[44px]">{session.name}</h1>
          {/* The date reads as a plain label. Pressing it opens the calendar. */}
          <label className="relative mt-2 inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-fg/15 bg-panel-2 px-3 text-sm font-semibold text-fg/85 transition focus-within:ring-2 focus-within:ring-accent hover:bg-fg/10">
            <CalendarDays size={15} className="text-accent" aria-hidden />
            {dateLabel}
            <input
              type="date"
              aria-label={t('date')}
              value={session.liturgicalDate}
              onChange={(e) => e.target.value && updateSession({ liturgicalDate: e.target.value })}
              onClick={(e) => e.currentTarget.showPicker?.()}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          {/* Keyed by session, so a half-typed time never carries to another one. */}
          <SessionScheduleControls key={session.id} session={session} />
        </div>

        <div className="grid w-full grid-cols-2 gap-3 sm:w-auto sm:grid-cols-[8rem_8rem_minmax(16rem,1fr)]">
          <Stat label={t('stat_segments')}>
            <span className="font-mono text-2xl font-bold text-fg">{total}</span>
          </Stat>
          <Stat label={t('stat_runTime')}>
            <span className="font-mono text-2xl font-bold whitespace-nowrap text-fg">{formatRunTime(totalMinutes(session.segments))}</span>
          </Stat>
          <div className="col-span-2 flex min-w-0 flex-col gap-2 rounded-[10px] border border-line bg-panel px-4 py-3 sm:col-span-1">
            <div className="flex items-center justify-between gap-3">
              <span id="pw-ready-label" className="text-[11px] font-semibold tracking-wider text-muted uppercase">{t('stat_ready')}</span>
              <span className="inline-flex items-center gap-2 font-mono text-lg font-bold whitespace-nowrap text-fg">
                {ready === total && total > 0 && <span aria-hidden className="inline-flex items-center rounded-full border border-ok/40 bg-ok/15 px-2 py-0.5 text-[10px] font-bold text-ok">✓</span>}
                {ready} / {total}
              </span>
            </div>
            <div
              role="progressbar"
              aria-labelledby="pw-ready-label"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={ready}
              className="h-2 overflow-hidden rounded-full bg-fg/10"
            >
              <div className="h-full rounded-full bg-ok transition-[width]" style={{ width: `${percent}%` }} />
            </div>
            <span className={`text-xs ${missingSongs === 0 ? 'text-ok' : 'text-warn'}`}>
              {missingSongs === 0 ? t('allHaveSongs') : missingSongs === 1 ? t('stillNeedSongOne') : t('stillNeedSong', { n: missingSongs })}
            </span>
          </div>
        </div>
      </header>

      {/*
        The Library on the left; the Lineup and, under it, the segment editor on the right. The Library's column spans both rows and stretches
        to their height, so the panel inside stays pinned in view (sticky) all the way down the Lineup and the editor. Any spare height goes to
        the editor's row, never between the Lineup and the editor. Narrower than that, everything stacks with the Lineup first. Sized by the
        module's width, not the window's.
      */}
      <div className={`grid-cols-1 items-start gap-5 @4xl/pw:grid-cols-2 @4xl/pw:grid-rows-[auto_1fr] ${focused ? 'hidden' : 'grid'}`}>
        <div className="min-w-0 @4xl/pw:col-start-2 @4xl/pw:row-start-1">
          <LineupRail />
        </div>
        <div className="min-w-0 @4xl/pw:col-start-2 @4xl/pw:row-start-2">
          <SegmentEditor />
        </div>
        <div data-pw-library-column className="min-w-0 @4xl/pw:col-start-1 @4xl/pw:row-span-2 @4xl/pw:row-start-1 @4xl/pw:self-stretch">
          <Library quick={quick} focused={focused} />
        </div>
      </div>
    </div>
  );
}
