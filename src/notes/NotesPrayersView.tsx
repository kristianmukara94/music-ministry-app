import { useMemo, useEffect, useRef, useState } from 'react';
import {
  BookOpenText, ChevronDown, ChevronLeft, ChevronRight, Church, FileText, Lock, Megaphone, MonitorPlay, MonitorX, PanelBottom, Pencil, Plus, Presentation,
  Search, Copy, ListPlus, Trash2, Eye, type LucideIcon,
} from 'lucide-react';
import {
  NOTE_CATEGORIES, NOTE_LANGUAGES, duplicateInput, matchesLanguage, noteCategoryLabel, noteLanguage, planItemOfNote, sectionOfCategory, stripLanguage, typeOfSection, withLanguage,
  type NoteSection,
} from '../../shared/notes.js';
import { defaultPlanId, plansByDate } from '../../shared/bible-screen.js';
import { scheduleLabel } from '../../shared/mass-schedule.js';
import { BACKGROUND_COLORS, sanitizeTextStyle, type TextStyle } from '../../shared/text-style.js';
import { bridge } from '../live/bridge';
import { ColorField, StyleToolbar } from '../announcements/StyleControls';
import { SlidePreview } from '../announcements/TextSlideModal';
import { LowerThirdStage } from '../output/LowerThirdView';
import { appendToPlan } from '../planner/plan-api';
import { BLOCKS, type LiturgicalBlock, type PlanSummary } from '../planner/types';
import { usePreviewSeat } from '../live/previewChannel';
import { usePlannerT } from '../planner/strings';
import { lowerThirdOf, prayerOfKey, prayerRemovedWhileLive, refreshLivePrayer, slideFrameOf, stagePrayer, takePrayer } from './present';
import { fitsScreen, normalizeSplit, placeBreak, screenPagesOf, splitSummaryOf, type PrayerSplit } from '../../shared/prayer-screen.js';
import { dispatch, useLive } from '../live/store';
import { useUi } from '../state/ui';
import type { Note, NoteDisplay, NoteInput } from './types';
import { useNotesChanged } from './useNotes';
import { isGoLiveCopy } from './slideCopies';
import { slotById } from '../../shared/mass-slots.js';
import { AddSlotNotePrayerModal } from '../golive/AddSlotNotePrayerModal';
import { useGoLiveT } from '../golive/strings';
import { confirmDialog } from '../components/AppDialog';

/** "Slot 12 · Prayers of the Faithful" for a note written for a Holy Mass slot in Go Live, or null. */
const slotTag = (note: Note) => {
  const slot = slotById(note.slot);
  return slot ? `Slot ${slot.position} · ${slot.name}` : null;
};

const api = bridge.notes;

/** True on a laptop-height window (1366x768 at 100% or 125% Windows scaling): the Hub then locks to the viewport and scrolls inside its cards. */
const LAPTOP_QUERY = '(max-height: 860px)';
function useLaptopHeight() {
  const [lap, setLap] = useState(() => typeof window !== 'undefined' && window.matchMedia(LAPTOP_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(LAPTOP_QUERY);
    const on = () => setLap(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return lap;
}

/** The Hub's three content sections. A note's section follows from its category (shared/notes.js). */
const SECTIONS: { id: NoteSection; label: string; hint: string; icon: LucideIcon; empty: string }[] = [
  { id: 'prayers', label: 'Prayers & Intentions', hint: 'Novenas, consecrations, intercessions, Holy Mass intentions', icon: BookOpenText, empty: 'No prayers or intentions yet.' },
  { id: 'massFlow', label: 'Holy Mass Flow & Ordinaries', hint: 'Creed, Gloria, Kyrie, Sanctus, Agnus Dei, Prefaces', icon: Church, empty: 'No Holy Mass flow texts yet.' },
  { id: 'announcements', label: 'Public Announcements & Notices', hint: 'Pastoral notices, bulletin, events, emergencies', icon: Megaphone, empty: 'No announcements yet.' },
];

/** Who can see an entry: everything, what the congregation sees, or what stays in the booth. */
type Visibility = 'all' | 'public' | 'operator';
const VISIBILITY: { id: Visibility; label: string }[] = [
  { id: 'all', label: 'All Items' },
  { id: 'public', label: 'Public Projection' },
  { id: 'operator', label: 'Operator Booth Cues' },
];
const visibleTo = (note: Note, v: Visibility) => v === 'all' || (v === 'operator' ? note.display === 'operator' : note.display !== 'operator');

const DISPLAY_LABEL: Record<NoteDisplay, string> = {
  operator: 'Booth cue',
  full: 'Full screen',
  lower: 'Lower 3rd',
};

/**
 * One-click looks for a full-screen slide. Each sets only the background and text colours, so a font or size the operator chose stays.
 * A note with neither colour set looks like Standard Dark on the projector.
 */
const THEMES: { id: string; label: string; bg: string; fg: string }[] = [
  { id: 'standard', label: 'Standard Dark', bg: '#000000', fg: '#FFFFFF' },
  { id: 'gold', label: 'Litho Gold', bg: '#1F1806', fg: '#ECC98A' },
  { id: 'crimson', label: 'Liturgical Crimson', bg: '#4A0E14', fg: '#FAF6E9' },
];
const themeOf = (style: TextStyle | null) =>
  THEMES.find((th) => (style?.bgColor ?? '#000000') === th.bg && (style?.textColor ?? '#FFFFFF') === th.fg)?.id ?? null;

// The same surfaces as the dashboard: cards on the panel colour, hairline borders, dark ghost buttons, an accent focus ring.
const CARD = 'rounded-[10px] border border-line bg-panel';
const LABEL = 'text-[11px] font-semibold tracking-wider text-muted uppercase';
const PILL =
  'flex h-9 shrink-0 whitespace-nowrap items-center gap-2 rounded-md border border-fg/15 bg-panel-2 px-3 text-xs font-semibold tracking-wide text-fg/85 uppercase transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40';
const ICON =
  'grid size-8 shrink-0 place-items-center rounded-md border border-fg/15 bg-panel-2 text-fg/80 transition hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-40';
// The Hub's own gold, fixed so the add button reads the same on every theme.
const ADD_BUTTON =
  'flex h-10 shrink-0 items-center gap-2 rounded-md border border-[#ecc98a] bg-[#ecc98a] px-4 text-xs font-extrabold tracking-wider text-[#1a1408] uppercase shadow-md shadow-black/20 transition hover:brightness-110';
const LIVE_BUTTON =
  'flex h-10 shrink-0 whitespace-nowrap items-center gap-2 rounded-md border border-[#10b981] bg-[#10b981] px-5 text-xs font-extrabold tracking-wider text-[#04140d] uppercase shadow-md transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40';
const FIELD =
  'h-10 w-full rounded-lg border border-fg/15 bg-panel-2 px-3 text-sm text-fg outline-none placeholder:text-faint focus:border-accent focus:ring-1 focus:ring-accent/40';
const KBD = 'rounded border border-current/30 px-1 py-px font-mono text-[9px] font-semibold tracking-normal normal-case opacity-75';
// On the green Take live button the shortcut is a solid dark chip with light text, so it stays legible.
const LIVE_KBD = 'rounded bg-[#04140d] px-1.5 py-px font-mono text-[10px] font-bold tracking-normal text-[#d1fae5] normal-case';

/** "6 Dec" for a plan this year, "6 Dec 2027" for another. */
const planDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(y === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const LANGUAGE_FILTERS: [string, string][] = [['', 'All'], ...NOTE_LANGUAGES.map((l): [string, string] => [l, l])];
const LANGUAGE_TAGS: [string, string][] = [['', 'None'], ...NOTE_LANGUAGES.map((l): [string, string] => [l, l])];

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The fields a quick save (style, split, default display) sends back unchanged. The slot is left out, so the note keeps it. */
/** The text to show for a note. A sealed Holy Mass intention this laptop cannot read says why, instead of looking empty. */
const bodyText = (note: Note) =>
  note.sealed === 'locked'
    ? 'Locked. Enter the parish passphrase in Settings, Backup & restore, to read this Holy Mass intention.'
    : note.sealed === 'damaged'
      ? 'This Holy Mass intention failed its integrity check and cannot be shown. Rewrite it or delete it.'
      : note.body || 'No text yet.';

const inputOf = (note: Note): NoteInput => ({ id: note.id, title: note.title, category: note.category, body: note.body, display: note.display, style: note.style, split: note.split });

/**
 * The Liturgical Content Hub: the one place prayers, Mass flow texts and parish announcements are written, kept and projected. Everything is a
 * row in the notes table, so the Liturgical Plan's library and Go Live read the same entries (and hear notes:changed when one is saved).
 */
export function NotesPrayersView() {
  const lap = useLaptopHeight();
  const pt = usePlannerT();
  const tGoLive = useGoLiveT();
  const [notes, setNotes] = useState<Note[]>([]);
  const [section, setSection] = useState<NoteSection>('prayers');
  const [visibility, setVisibility] = useState<Visibility>('all');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Note | 'new' | null>(null);
  const [block, setBlock] = useState<LiturgicalBlock>('word');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The plan ADD TO PLAN appends to: the one loaded in the queue when it is today or later, else the nearest upcoming Holy Mass.
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [pickedPlan, setPlanId] = useState<number | null>(null);
  const queuePlanId = useLive((s) => s.state.queuePlanId);
  const planId = plans.some((p) => p.id === pickedPlan) ? pickedPlan : defaultPlanId(plans, localToday(), queuePlanId);

  /** Reloads every note. `preferId` selects one afterwards; omit it to keep the current selection. */
  const reload = (preferId?: number | null) =>
    api
      .list()
      .then((list) => {
        // The Hub shows its own entries only. Go Live's per-plan copies stay in their plans and are never listed or edited here.
        setNotes(list.filter((n) => !isGoLiveCopy(n)));
        if (preferId !== undefined) setSelectedId(preferId);
      })
      .catch((err) => setError(errorText(err)));

  useEffect(() => {
    void reload();
    bridge.plans
      .list()
      .then((list) => setPlans(plansByDate(list)))
      .catch(() => undefined);
  }, []);
  // An entry written or edited elsewhere (Go Live, another window) shows here straight away. The selection stays.
  useNotesChanged(() => void reload());

  const inSection = useMemo(() => notes.filter((n) => sectionOfCategory(n.category) === section), [notes, section]);
  const sectionCategories = useMemo(() => NOTE_CATEGORIES.filter((c) => sectionOfCategory(c) === section), [section]);
  useEffect(() => setCategory(''), [section]);

  // Real-time filter: visibility, category, and title, category or text as the operator types.
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inSection.filter(
      (n) => visibleTo(n, visibility) && (!category || n.category === category) && matchesLanguage(n.title, language) && (!q || `${n.title} ${n.category} ${noteCategoryLabel(n.category)} ${n.body}`.toLowerCase().includes(q)),
    );
  }, [inSection, visibility, query, category, language]);

  const current = visible.find((n) => n.id === selectedId) ?? visible[0] ?? null;
  const projectable = current !== null && current.display !== 'operator';

  // The output this entry goes to on the next Stage or Take live. It starts on the entry's default and can be switched on the fly without
  // saving; "Make default" saves it.
  const [target, setTarget] = useState<Exclude<NoteDisplay, 'operator'>>('full');
  useEffect(() => {
    if (current && current.display !== 'operator') setTarget(current.display);
  }, [current?.id, current?.display]);
  const outgoing = useMemo<Note | null>(() => (current && projectable ? { ...current, display: target } : null), [current, projectable, target]);

  // A full-screen entry is shown slide by slide. Previous and Next move the screen too, when this entry is the one on it.
  const onAir = useLive((s) => s.state.projector.live);
  const bannerLive = useLive((s) => s.state.lowerThird.live);
  const staged = useLive((s) => s.state.projector.staged);
  const isOnScreen = (n: Note) => (onAir.kind === 'text' && prayerOfKey(onAir.key)?.id === n.id) || (bannerLive !== null && bannerLive.line1 === n.title);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [current?.id]);
  const screen = useMemo(() => (outgoing && outgoing.display === 'full' ? screenPagesOf(outgoing) : []), [outgoing]);
  const shown = Math.min(page, Math.max(screen.length - 1, 0));
  const slideLive = current !== null && onAir.kind === 'text' && onAir.key === `prayer:${current.id}` && onAir.page !== undefined;
  const tooLong = outgoing !== null && screen.some((p) => !fitsScreen(p.text, outgoing.title, p.fontPx));
  // This entry is the one in the PREVIEW panel's staged view: a change of slide, style or theme restages it silently, so the panel never shows old slides.
  const stagedHere = current !== null && staged.kind === 'text' && prayerOfKey(staged.key)?.id === current.id && !slideLive;
  const goTo = (index: number) => {
    if (!outgoing) return;
    setPage(index);
    if (slideLive && outgoing.display === 'full') takePrayer(outgoing, undefined, index);
    else if (stagedHere && outgoing.display === 'full') reveal(slideFrameOf(outgoing, index));
  };

  // The Hub's seat on the floating PREVIEW panel: its Prev / Next move this slide and its Send Live takes the slide shown, as TAKE LIVE does.
  const reveal = usePreviewSeat('hub', {
    step: (delta) => goTo(Math.min(Math.max(shown + delta, 0), Math.max(screen.length - 1, 0))),
    sendLive: () => takeLive(),
    owns: (f) => f.kind === 'text' && prayerOfKey(f.key) !== null,
  });
  const stage = () => {
    if (!outgoing) return;
    if (outgoing.display === 'full') reveal(slideFrameOf(outgoing, shown));
    else stagePrayer(outgoing, shown);
    setNotice(`"${outgoing.title}" is staged in the preview. Take live to show it.`);
  };
  const takeLive = () => {
    if (!outgoing) return;
    takePrayer(outgoing, undefined, shown);
    setNotice(null);
  };

  useEffect(() => {
    if (stagedHere && outgoing && outgoing.display === 'full') reveal(slideFrameOf(outgoing, shown));
    // Style, theme and the text change what is staged; `stagedHere` keeps this from staging anything the operator did not.
  }, [outgoing?.style, outgoing?.split, outgoing?.body, outgoing?.title, screen, shown]);
  // A change that leaves fewer slides pulls the chosen slide back inside them.
  useEffect(() => {
    if (page !== shown) setPage(shown);
  }, [page, shown]);

  // Ctrl+Shift+S stages and Ctrl+Enter takes the chosen entry live. Not while a dialog or the command palette is open, or while typing text.
  const keys = useRef({ stage, takeLive, step: (_d: number) => {}, row: (_d: number) => {} });
  keys.current = { stage, takeLive, row: (d: number) => {
      const at = visible.findIndex((n) => n.id === current?.id);
      const next = visible[Math.min(Math.max((at < 0 ? 0 : at) + d, 0), visible.length - 1)];
      if (next) setSelectedId(next.id);
    }, step: (d) => goTo(Math.min(Math.max(shown + d, 0), Math.max(screen.length - 1, 0))) };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Up and Down step through the list; Left and Right step through the slides. Neither while typing, in a menu or under a dialog.
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const ui = useUi.getState();
        if (ui.capturingHotkey || ui.paletteOpen || document.querySelector('[aria-modal="true"]')) return;
        if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, summary, [contenteditable="true"], [role="radio"]')) return;
        e.preventDefault();
        keys.current.row(e.key === 'ArrowUp' ? -1 : 1);
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const ui = useUi.getState();
        if (ui.capturingHotkey || ui.paletteOpen || document.querySelector('[aria-modal="true"]')) return;
        if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
        e.preventDefault();
        keys.current.step(e.key === 'ArrowLeft' ? -1 : 1);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.repeat) return;
      const ui = useUi.getState();
      if (ui.capturingHotkey || ui.paletteOpen || document.querySelector('[aria-modal="true"]')) return;
      if ((e.target as HTMLElement | null)?.closest?.('textarea, [contenteditable="true"]')) return;
      if (e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        keys.current.stage();
      } else if (!e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        keys.current.takeLive();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Saves a change made in place (style, split, default display). The editor dialog saves the rest. */
  const quickSave = async (input: NoteInput) => {
    setError(null);
    try {
      const saved = await api.save(input);
      refreshLivePrayer(saved);
      await reload(saved.id);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const remove = async (note: Note) => {
    if (!(await confirmDialog(`Delete "${note.title}"? This cannot be undone.`))) return;
    try {
      prayerRemovedWhileLive(note);
      await api.remove(note.id);
      await reload(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  /** A style change is saved on the note, so the next stage or take uses it. */
  const changeStyle = (note: Note, patch: TextStyle) => void quickSave({ ...inputOf(note), style: sanitizeTextStyle({ ...note.style, ...patch }) ?? null });

  /** The split is saved on the note, so the next stage or take uses it. */
  const changeSplit = (note: Note, split: PrayerSplit | null) => void quickSave({ ...inputOf(note), split });

  /** Adds the entry, whole, to the chosen plan's block. The queue follows when that plan is the one loaded (appendToPlan). */
  const addToPlan = async (note: Note) => {
    if (planId === null) return;
    setError(null);
    try {
      await appendToPlan(planId, [planItemOfNote(note, block)]);
      const name = plans.find((p) => p.id === planId)?.name ?? '';
      setNotice(`"${note.title}" added to ${name || 'the plan'}.`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  /** Saves a copy for translating or a seasonal edit, and selects it. Category, where it shows, style and slide breaks come across. */
  const duplicate = async (note: Note) => {
    setError(null);
    try {
      const saved = await api.save(duplicateInput(note));
      setNotice(`"${saved.title}" created. Edit it to translate or update it.`);
      setLanguage('');
      setQuery('');
      await reload(saved.id);
    } catch (err) {
      setError(errorText(err));
    }
  };

  /** Tags the entry's title with its language (or clears the tag). */
  const tagLanguage = (note: Note, lang: string) => void quickSave({ ...inputOf(note), title: withLanguage(note.title, lang) });

  /** After the editor saves: the entry is shown in its section, with any filter that would hide it cleared. */
  const afterSave = (message: string, saved: Note) => {
    setEditing(null);
    setNotice(message);
    refreshLivePrayer(saved);
    setSection(sectionOfCategory(saved.category));
    if (!visibleTo(saved, visibility)) setVisibility('all');
    setQuery('');
    void reload(saved.id);
  };

  const counts = Object.fromEntries(SECTIONS.map((s) => [s.id, notes.filter((n) => sectionOfCategory(n.category) === s.id).length])) as Record<NoteSection, number>;
  const sectionInfo = SECTIONS.find((s) => s.id === section)!;
  const themeRow = current !== null && target === 'full' ? (
    <>
                      <div role="radiogroup" aria-label="Slide theme" className="flex flex-wrap gap-1.5">
                        {THEMES.map((th) => {
                          const on = themeOf(current.style) === th.id;
                          return (
                            <button
                              key={th.id}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              onClick={() => changeStyle(current, { bgColor: th.bg, textColor: th.fg })}
                              className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                                on ? 'border-accent bg-accent/15 text-fg' : 'border-fg/15 bg-panel-2 text-fg/75 hover:border-fg/30 hover:text-fg'
                              }`}
                            >
                              <span aria-hidden className="grid size-4 place-items-center rounded-sm border border-fg/20 text-[9px] font-black" style={{ background: th.bg, color: th.fg }}>
                                A
                              </span>
                              {th.label}
                            </button>
                          );
                        })}
                      </div>
                    
    </>
  ) : null;
  const sectionTabs = (
    <div role="tablist" aria-label="Content section" className={lap ? 'flex min-w-0 flex-1 gap-1 rounded-lg border border-line bg-panel p-1' : 'grid gap-2 md:grid-cols-3'}>
          {SECTIONS.map(({ id, label, hint, icon: Icon }) => {
            const on = section === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setSection(id)}
                title={lap ? `${label}: ${hint}` : undefined}
                className={`flex min-w-0 items-center text-left transition ${lap ? 'flex-1 justify-center gap-2 rounded-md border px-2 py-1.5' : 'gap-3 rounded-[10px] border px-4 py-3'} ${
                  on ? (lap ? 'border-accent bg-accent/15' : 'border-accent bg-gradient-to-br from-accent/20 to-accent/5') : lap ? 'border-transparent hover:bg-fg/[0.06]' : 'border-line bg-panel hover:border-fg/25 hover:bg-fg/[0.04]'
                }`}
              >
                <span className={`${lap ? 'hidden' : 'grid'} size-9 shrink-0 place-items-center rounded-lg border ${on ? 'border-accent/60 text-accent' : 'border-line text-muted'}`}>
                  <Icon size={18} aria-hidden />
                </span>
                <span className={lap ? 'flex min-w-0 flex-col' : 'flex min-w-0 flex-1 flex-col'}>
                  <span className={`truncate ${lap ? 'text-[11px]' : 'text-xs'} font-extrabold tracking-wider uppercase ${on ? 'text-accent' : 'text-fg/85'}`}>{label}</span>
                  {!lap && <span className="truncate text-[11px] text-faint">{hint}</span>}
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] tabular-nums ${on ? 'bg-accent text-on-accent' : 'bg-fg/10 text-fg/70'}`}>{counts[id]}</span>
              </button>
            );
          })}
        </div>
  );
  const live = current !== null && isOnScreen(current);
  // The chosen row stays in view as the arrow keys move it down the list.
  useEffect(() => {
    document.querySelector('[data-hub-row][aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current?.id]);

  return (
    <section aria-labelledby="hub-heading" className={lap ? 'flex min-h-0 w-full min-w-0 max-w-full flex-1 flex-col gap-2 overflow-hidden px-4 pb-2' : 'flex min-h-full w-full min-w-0 max-w-full flex-col gap-5 p-5 pb-6'}>
      {/* On a laptop-height window the title, the three sections with their counts and Add new entry share one line. */}
      <header className={lap ? 'flex min-w-0 shrink-0 items-center gap-3' : 'flex min-w-0 flex-wrap items-end justify-between gap-4'}>
        <div className="min-w-0">
          <h1 id="hub-heading" className={lap ? 'font-display text-lg leading-tight font-extrabold tracking-tight whitespace-nowrap text-fg' : 'font-display text-4xl leading-tight font-extrabold tracking-tight text-fg xl:text-[44px]'}>Liturgical Content Hub</h1>
          {!lap && <p className="mt-1 max-w-3xl text-sm text-fg/70">Central database for creating, managing, and projecting prayers, Holy Mass flow sequences, and parish announcements.</p>}
        </div>
        {lap && sectionTabs}
        <button type="button" onClick={() => setEditing('new')} className={`${ADD_BUTTON} shrink-0 ${lap ? 'ml-auto h-9 px-3' : ''}`}>
          <Plus size={15} aria-hidden /> {lap ? 'Add new entry' : 'Add new entry'}
        </button>
      </header>

      {error && <div role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-4 py-2 text-sm text-danger">{error}</div>}
      {notice && !error && <div role="status" className="rounded-lg border border-ok/50 bg-ok/10 px-4 py-2 text-sm text-ok">{notice}</div>}

      {!lap && sectionTabs}

      {/* Filter bar: who sees it, then search and category. */}
      <div className={`flex min-w-0 flex-wrap items-center ${lap ? 'shrink-0 gap-2' : 'gap-3'}`}>
        <div role="radiogroup" aria-label="Visibility" className="flex gap-1 rounded-lg border border-line bg-panel p-1">
          {VISIBILITY.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={visibility === id}
              onClick={() => setVisibility(id)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap uppercase transition ${
                visibility === id ? 'bg-accent text-on-accent' : 'text-fg/70 hover:bg-fg/10 hover:text-fg'
              }`}
            >
              {id === 'public' && <Eye size={12} aria-hidden />}
              {id === 'operator' && <Lock size={12} aria-hidden />}
              {label}
            </button>
          ))}
        </div>
        <label className={`relative flex-1 ${lap ? 'min-w-[10rem]' : 'min-w-[14rem]'}`}>
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, category or text" aria-label="Search entries" className={`${FIELD} pl-9`} />
        </label>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
          className="h-10 min-w-0 max-w-full shrink basis-44 rounded-lg border border-fg/15 bg-panel-2 px-3 text-sm text-fg outline-none focus:border-accent focus:ring-1 focus:ring-accent/40"
        >
          <option value="">All categories</option>
          {sectionCategories.map((c) => (
            <option key={c} value={c}>{noteCategoryLabel(c)}</option>
          ))}
        </select>
        <div role="radiogroup" aria-label="Language" className="flex gap-1 rounded-lg border border-line bg-panel p-1">
          {LANGUAGE_FILTERS.map(([id, label]) => (
            <button
              key={id || 'all'}
              type="button"
              role="radio"
              aria-checked={language === id}
              onClick={() => setLanguage(id)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap uppercase transition ${language === id ? 'bg-accent text-on-accent' : 'text-fg/70 hover:bg-fg/10 hover:text-fg'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className={lap ? 'grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(11rem,13rem)_minmax(0,1fr)_minmax(0,24rem)] gap-3' : 'grid min-h-0 min-w-0 flex-1 items-start gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]'}>
        {/* The list. Each row shows what the entry is, where it goes, and whether it is on screen now. */}
        <ul aria-label={sectionInfo.label} className={`${CARD} flex min-h-48 min-w-0 flex-col gap-1 overflow-x-hidden overflow-y-auto p-2 ${lap ? 'min-h-0 self-stretch' : 'max-h-[calc(100vh-22rem)]'}`}>
          {visible.length === 0 && (
            <li className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <span className="grid size-11 place-items-center rounded-[10px] border border-line text-faint">
                <FileText size={20} aria-hidden />
              </span>
              <p className="text-sm text-fg/70">{query || category || language || visibility !== 'all' ? 'Nothing matches these filters.' : sectionInfo.empty}</p>
              {!query && !category && !language && visibility === 'all' && (
                <button type="button" onClick={() => setEditing('new')} className={PILL}>
                  <Plus size={13} aria-hidden /> Add one
                </button>
              )}
            </li>
          )}
          {visible.map((n) => {
            const active = current?.id === n.id;
            return (
              <li key={n.id} className="min-w-0">
                <button
                  type="button"
                  data-hub-row
                  onClick={() => setSelectedId(n.id)}
                  aria-current={active ? 'true' : undefined}
                  className={`flex w-full min-w-0 flex-col gap-1 overflow-hidden rounded-lg border-l-[3px] text-left transition ${lap ? 'p-2' : 'p-3'} ${
                    active ? 'border-accent bg-gradient-to-r from-accent/20 to-accent/5' : 'border-transparent hover:bg-fg/[0.06]'
                  }`}
                >
                  <span className="flex w-full min-w-0 items-center justify-between gap-2 overflow-hidden">
                    <span className={`min-w-0 flex-1 truncate text-sm font-semibold ${active ? 'text-accent' : 'text-fg'}`}>{stripLanguage(n.title)}{noteLanguage(n.title) && <span className="ml-1.5 rounded border border-fg/20 px-1 py-px align-middle font-mono text-[9px] text-muted">{noteLanguage(n.title)}</span>}</span>
                    {isOnScreen(n) ? (
                      <span className="flex shrink-0 items-center gap-1 rounded-full border border-ok/60 bg-ok/15 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-ok uppercase">
                        <span className="size-1.5 animate-pulse rounded-full bg-ok" aria-hidden />
                        Live
                      </span>
                    ) : (
                      <span
                        className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          n.display === 'operator' ? 'border-cyan-500/50 bg-cyan-500/10 text-fg/75' : 'border-fg/20 bg-fg/[0.06] text-muted'
                        }`}
                      >
                        {n.display === 'operator' && <Lock size={9} aria-hidden />}
                        {DISPLAY_LABEL[n.display]}
                      </span>
                    )}
                  </span>
                  <span className="block w-full min-w-0 truncate text-[11px] font-semibold tracking-wider text-muted uppercase">
                    {noteCategoryLabel(n.category)}
                    {slotTag(n) && <span className="text-accent/80"> · {slotTag(n)}</span>}
                  </span>
                  {(n.body || n.sealed) && <span className="line-clamp-2 w-full min-w-0 text-xs break-words text-muted [overflow-wrap:anywhere]">{bodyText(n)}</span>}
                </button>
              </li>
            );
          })}
        </ul>

        {/* The detail: the entry, its editing controls, and for projectable entries the projection engine. */}
        {current === null ? (
          <div className={`grid min-h-48 place-items-center rounded-[10px] border-2 border-dashed border-fg/20 p-8 text-center text-sm text-muted ${lap ? 'col-span-2' : ''}`}>
            Choose an entry on the left, or add a new one.
          </div>
        ) : (
          <article className={`${CARD} flex min-w-0 flex-col ${lap ? 'col-span-2 min-h-0 gap-2 p-3' : 'gap-5 p-5'}`}>
            <div className={`flex flex-wrap items-start justify-between gap-3 border-b border-line ${lap ? 'shrink-0 pb-2' : 'pb-4'}`}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-accent uppercase">{noteCategoryLabel(current.category)}</span>
                  {slotTag(current) && (
                    <span className="rounded-full border border-fg/20 bg-fg/[0.06] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-fg/70 uppercase">{slotTag(current)}</span>
                  )}
                  {live && (
                    <span className="flex items-center gap-1.5 rounded-full border border-ok/60 bg-ok/15 px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider text-ok uppercase">
                      <span className="size-1.5 animate-pulse rounded-full bg-ok" aria-hidden />
                      Live
                    </span>
                  )}
                </div>
                <h2 className={`font-bold tracking-tight break-words text-fg ${lap ? 'mt-1 text-lg leading-snug' : 'mt-2 text-2xl'}`}>{current.title}</h2>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <div role="radiogroup" aria-label="Language tag" className="flex h-9 items-center gap-1 rounded-md border border-fg/15 bg-panel-2 px-1.5">
                  <span className="mr-1 text-[10px] font-bold tracking-wider text-muted uppercase">Language</span>
                  {LANGUAGE_TAGS.map(([id, label]) => (
                    <button
                      key={id || 'none'}
                      type="button"
                      role="radio"
                      aria-checked={(noteLanguage(current.title) ?? '') === id}
                      onClick={() => tagLanguage(current, id)}
                      className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase transition ${
                        (noteLanguage(current.title) ?? '') === id ? 'border-accent bg-accent/15 text-accent' : 'border-transparent text-fg/70 hover:border-fg/30 hover:text-fg'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => setEditing(current)} className={PILL}>
                  <Pencil size={13} aria-hidden /> Edit
                </button>
                <button type="button" onClick={() => void duplicate(current)} className={PILL} aria-label={`Duplicate ${current.title}`} title="Copies this entry, with its category, projection mode, theme and slide breaks">
                  <Copy size={13} aria-hidden /> Duplicate
                </button>
                <button type="button" onClick={() => remove(current)} className={`${PILL} hover:!border-danger/60 hover:!text-danger`} aria-label={`Delete ${current.title}`}>
                  <Trash2 size={13} aria-hidden /> Delete
                </button>
              </div>
            </div>

            {!projectable || !outgoing ? (
              <div className="flex flex-col gap-3">
                <p className="flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-fg/80 uppercase">
                  <Lock size={13} aria-hidden /> Operator booth cue. Never sent to the projector.
                </p>
                <p className="rounded-lg border border-line bg-panel-2 p-4 text-base leading-relaxed whitespace-pre-line text-fg/90">{bodyText(current)}</p>
              </div>
            ) : (
              <>
                <div className={lap ? 'grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(15rem,1.25fr)] gap-3' : 'grid items-start gap-5 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]'}>
                  {/* The text and its controls. The text is edited in the dialog; the style and the breaks fold away. */}
                  <div className={`flex min-w-0 flex-col gap-3 ${lap ? 'min-h-0 gap-2 overflow-y-auto' : ''}`}>
                    <span className={LABEL}>Content</span>
                    <ScrollFadeBox text={bodyText(current)} key={current.id} fill={lap} />

                    <details className="group rounded-lg border border-line bg-fg/[0.03]">
                      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                        <span className={LABEL}>Slide style</span>
                        <ChevronDown size={16} className="text-muted transition group-open:rotate-180" aria-hidden />
                      </summary>
                      <div className="flex flex-col gap-3 border-t border-line p-3">
                        <StyleToolbar style={current.style ?? {}} onChange={(patch) => changeStyle(current, patch)} />
                        <ColorField
                          label="Background colour"
                          value={current.style?.bgColor}
                          presets={BACKGROUND_COLORS}
                          onChange={(hex) => changeStyle(current, { bgColor: hex })}
                          clearLabel="No colour"
                        />
                      </div>
                    </details>

                    {target === 'full' && <SlideSplit note={current} onSplit={(split) => changeSplit(current, split)} onSplitText={(body, split) => void quickSave({ ...inputOf(current), body, split })} />}
                  </div>

                  {/* The live sanctuary projection engine: output target, theme, the 16:9 canvas and its slides. */}
                  <div className={`flex min-w-0 flex-col gap-3 ${lap ? 'min-h-0 gap-2 overflow-y-auto' : '2xl:sticky 2xl:top-5 2xl:max-h-[calc(100vh-9rem)] 2xl:overflow-y-auto'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={LABEL}>Sanctuary projection</span>
                      <div role="radiogroup" aria-label="Output target" className="flex gap-1 rounded-lg border border-line bg-panel-2 p-0.5">
                        {(
                          [
                            ['full', MonitorPlay, 'Full Screen Slide', 'Congregation projector'],
                            ['lower', PanelBottom, 'Lower 3rd Banner', 'Live stream / confidence monitor'],
                          ] as const
                        ).map(([id, Icon, label, title]) => (
                          <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={target === id}
                            onClick={() => setTarget(id)}
                            title={title}
                            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-bold whitespace-nowrap uppercase transition ${
                              target === id ? 'bg-accent text-on-accent' : 'text-fg/70 hover:bg-fg/10 hover:text-fg'
                            }`}
                          >
                            <Icon size={13} aria-hidden /> {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {target !== current.display && (
                      <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                        This take only. The default is {DISPLAY_LABEL[current.display].toLowerCase()}.
                        <button type="button" onClick={() => void quickSave({ ...inputOf(current), display: target })} className="font-semibold text-accent underline-offset-2 hover:underline">
                          Make default
                        </button>
                      </p>
                    )}

                    {!lap && themeRow}

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-faint">{target === 'full' ? 'Congregation projector · 16:9' : 'Live stream / confidence monitor · 16:9'}</span>
                      {target === 'full' && screen.length > 0 && <span className="font-mono text-xs text-muted tabular-nums">{shown + 1} / {screen.length}</span>}
                    </div>
                    {target === 'full' ? (
                      <SlidePreview
                        text={screen[shown]?.text ?? current.body}
                        headline={current.title}
                        top={screen[shown]?.top ?? null}
                        bgSrc={null}
                        style={{ ...sanitizeTextStyle(current.style), fontSize: screen[shown]?.fontPx }}
                        className={`aspect-video w-full rounded-[10px] border normal-case ${slideLive ? 'border-ok ring-2 ring-ok/40' : 'border-fg/15'}`}
                      />
                    ) : (
                      <div className={`slide-face relative aspect-video w-full overflow-hidden rounded-[10px] border bg-black [container-type:inline-size] ${live ? 'border-ok ring-2 ring-ok/40' : 'border-fg/15'}`}>
                        <LowerThirdStage value={lowerThirdOf(current)} />
                      </div>
                    )}
                    {target === 'full' && screen.length > 1 && (
                      <div className="flex items-center justify-center gap-2">
                        <button type="button" onClick={() => goTo(shown - 1)} disabled={shown === 0} aria-label="Previous slide" className={ICON}>
                          <ChevronLeft size={14} aria-hidden />
                        </button>
                        <div role="group" aria-label="Slides" className="flex flex-wrap justify-center gap-1.5">
                          {screen.map((_, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => goTo(i)}
                              aria-current={i === shown ? 'true' : undefined}
                              className={`grid size-8 place-items-center rounded-md border font-mono text-xs font-bold tabular-nums transition ${
                                i === shown ? 'border-accent bg-accent text-on-accent' : 'border-fg/15 bg-panel-2 text-fg/75 hover:border-accent/50 hover:text-accent'
                              }`}
                            >
                              {i + 1}
                            </button>
                          ))}
                        </div>
                        <button type="button" onClick={() => goTo(shown + 1)} disabled={shown >= screen.length - 1} aria-label="Next slide" className={ICON}>
                          <ChevronRight size={14} aria-hidden />
                        </button>
                        <span className="ml-1 hidden font-mono text-[10px] text-faint 2xl:inline" aria-hidden>← / →</span>
                      </div>
                    )}
                    {lap && themeRow}
                    {target === 'full' && tooLong && <p role="alert" className="text-sm text-danger">A slide is too long for the screen, even at the smallest size. Split it further.</p>}
                  </div>
                </div>

                {/* The sanctuary dock stays at the bottom of the window while the page scrolls, so Stage and Take live are never below the fold. */}
                <div className={lap ? 'z-10 flex shrink-0 flex-nowrap items-center gap-2 border-t border-line bg-panel pt-2' : 'sticky bottom-0 z-10 -mx-5 -mb-5 mt-1 flex flex-nowrap items-center gap-3 rounded-b-[10px] border-t border-line bg-panel px-5 py-3'}>
                  <label className="flex min-w-0 shrink-[2] items-center gap-2 text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
                    {tGoLive('blockLabel')}
                    <select value={block} onChange={(e) => setBlock(e.target.value as LiturgicalBlock)} className="h-9 min-w-[5rem] flex-1 truncate rounded-md border border-fg/15 bg-panel-2 px-2 text-sm text-fg normal-case outline-none focus:border-accent">
                      {BLOCKS.map((b) => (
                        <option key={b.id} value={b.id}>{pt(b.titleKey)}</option>
                      ))}
                    </select>
                  </label>
                  <label className={`flex flex-1 items-center gap-2 ${lap ? 'min-w-0' : 'min-w-[14rem] max-w-[28rem]'} text-[10px] font-bold tracking-[0.14em] text-muted uppercase`}>
                    Plan
                    <select
                      value={planId ?? ''}
                      onChange={(e) => setPlanId(Number(e.target.value))}
                      disabled={plans.length === 0}
                      className="h-9 min-w-0 flex-1 truncate rounded-md border border-fg/15 bg-panel-2 px-2 text-sm text-fg normal-case outline-none focus:border-accent"
                    >
                      {plans.length === 0 && <option value="">No plan yet</option>}
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>{[planDay(p.liturgicalDate), scheduleLabel(p, { short: true }), p.name].filter(Boolean).join(' · ')}</option>
                      ))}
                    </select>
                  </label>
                  <button type="button" onClick={() => void addToPlan(current)} disabled={planId === null} className={`${PILL} !border-[#ecc98a] !border-2 !bg-[#ecc98a]/10 !font-extrabold !text-fg hover:!bg-[#ecc98a]/25`} title="Adds this entry to the chosen plan, in the chosen block">
                    <ListPlus size={13} aria-hidden /> Add to plan
                  </button>
                  {/* Stage and Take live wrap as one group, so Take live never sits alone on a line of its own. */}
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    {live && (
                      <button
                        type="button"
                        onClick={() => dispatch({ type: target === 'full' ? 'projector/clear' : 'lowerThird/clear' })}
                        className={`${PILL} h-10 px-4`}
                        title="Clears this entry from the screen"
                      >
                        <MonitorX size={14} aria-hidden /> CLEAR SCREEN
                      </button>
                    )}
                    <button type="button" onClick={stage} className={`${PILL} h-10 px-4`} title="Preloads the slide into the operator preview. Nothing shows on the screen yet. (Ctrl+Shift+S)">
                      Stage <kbd className={`${KBD} hidden min-[1500px]:inline`}>Ctrl+Shift+S</kbd>
                    </button>
                    <button type="button" onClick={takeLive} className={LIVE_BUTTON} title="Shows it on the sanctuary screens now (Ctrl+Enter)">
                      <Presentation size={14} aria-hidden /> Take live <kbd className={`${LIVE_KBD} hidden min-[1500px]:inline`}>Ctrl+Enter</kbd>
                    </button>
                  </div>
                </div>
              </>
            )}
          </article>
        )}
      </div>

      {editing !== null && (
        <AddSlotNotePrayerModal
          t={tGoLive}
          placement={false}
          note={editing === 'new' ? null : editing}
          defaultType={typeOfSection(section)}
          onClose={() => setEditing(null)}
          onDone={afterSave}
        />
      )}
    </section>
  );
}

/** Where a full-screen entry is split into slides: automatically, by hand between lines, or not at all. It folds away until it is needed. */
/** Read-only text box. The bottom fade lives on a non-scrolling wrapper so it stays pinned to the box edge, and it is hidden once scrolled to the end. */
function ScrollFadeBox({ text, fill = false }: { text: string; fill?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = () => {
    const el = ref.current;
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
  };
  useEffect(measure, [text]);
  return (
    <div className={`relative ${fill ? 'min-h-28 flex-1' : ''}`}>
      <div ref={ref} onScroll={measure} tabIndex={0} aria-label="Content text" className={`${fill ? 'absolute inset-0' : 'max-h-64'} overflow-y-auto rounded-lg border border-line bg-panel-2 px-4 py-4 text-sm leading-relaxed whitespace-pre-line text-fg/90 normal-case [overflow-wrap:anywhere]`}>
        {text}
      </div>
      {more && <div aria-hidden className="pointer-events-none absolute inset-x-px bottom-px h-8 rounded-b-lg bg-gradient-to-t from-panel-2 to-transparent" />}
    </div>
  );
}

function SlideSplit({ note, onSplit, onSplitText }: { note: Note; onSplit: (split: PrayerSplit | null) => void; onSplitText: (body: string, split: PrayerSplit | null) => void }) {
  const split = normalizeSplit(note.split, note.body);
  const placed = split?.mode === 'manual' ? split.at : [];
  const lines = note.body.split('\n');
  /** A line holding several sentences is shown one sentence per row (single spaces), so a break can go after any of them. */
  const rows = lines.flatMap((line, k) => {
    const sentences = line.replace(/[ \t]+/g, ' ').trim().split(/(?<=[.!?]["')\]]?) /).filter(Boolean);
    return sentences.length > 1 ? sentences.map((text, s) => ({ k, s, text, last: s === sentences.length - 1 })) : [{ k, s: 0, text: line, last: true }];
  });
  /** Splits line k after sentence s: the line becomes two lines, so the break is a real line break the projector keeps. */
  const splitInside = (k: number, s: number) => {
    const sentences = lines[k].replace(/[ \t]+/g, ' ').trim().split(/(?<=[.!?]["')\]]?) /).filter(Boolean);
    const next = [...lines.slice(0, k), sentences.slice(0, s + 1).join(' '), sentences.slice(s + 1).join(' '), ...lines.slice(k + 1)];
    const body = next.join('\n');
    const at = [...placed.map((x) => (x >= k ? x + 1 : x)), k].sort((a, b) => a - b);
    onSplitText(body, normalizeSplit({ mode: 'manual', at }, body));
  };
  const textAfter = (k: number) => lines.slice(k + 1).some((line) => line.trim());

  const summary = splitSummaryOf(note);
  const automatic = summary.automaticSlides > 0 ? `${summary.automaticSlides} more` : 'none needed';
  const label =
    summary.mode === 'stale'
      ? `Automatic · ${summary.slides} slides`
      : summary.manualBreaks > 0
        ? `Manual: ${summary.manualBreaks} · Automatic: ${automatic} · ${summary.slides} slides`
        : summary.slides > 1
          ? `Automatic: ${summary.slides} slides`
          : 'One slide';

  return (
    <details className="group rounded-lg border border-line bg-fg/[0.03]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className={LABEL}>Slide breaks · {label}</span>
        <ChevronDown size={16} className="shrink-0 text-muted transition group-open:rotate-180" aria-hidden />
      </summary>
      <div className="flex flex-col gap-3 border-t border-line p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">
            Split here starts a new slide after a line, and that break is kept. A `---` line typed in the editor does the same. A section between your breaks that is too long for one slide is
            split automatically.
          </p>
          <button type="button" onClick={() => onSplit(null)} disabled={placed.length === 0} className={PILL}>
            Clear manual splits
          </button>
        </div>
        {summary.mode === 'stale' && <p className="text-xs text-danger">The breaks were made for an earlier version of this text, so the automatic split is shown. Place them again.</p>}
        <ol className="flex max-h-72 flex-col overflow-y-auto rounded-lg border border-line bg-panel-2 p-3 text-sm leading-relaxed">
          {rows.map(({ k, s, text, last }) => {
            const broken = last && placed.includes(k);
            const canSplit = text.trim() && (last ? textAfter(k) : true);
            return (
              <li key={`${k}-${s}`} className={`group/row flex w-full items-start gap-3 rounded px-1 hover:bg-fg/5 ${broken ? 'mb-2 border-b-2 border-accent pb-1' : ''}`}>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-fg/90">{text || ' '}</span>
                {canSplit && (
                  <button
                    type="button"
                    onClick={() => (last ? onSplit(placeBreak(note.body, note.split, k).split) : splitInside(k, s))}
                    className={`ml-auto shrink-0 rounded-md border border-fg/15 px-2 py-0.5 text-[11px] font-semibold uppercase text-fg/80 transition hover:bg-fg/10 hover:text-fg focus-visible:opacity-100 group-hover/row:opacity-100 ${broken ? '' : 'opacity-0'}`}
                  >
                    {broken ? 'Remove split' : 'Split here'}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </details>
  );
}
