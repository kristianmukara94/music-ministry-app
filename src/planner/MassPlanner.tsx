import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Eye, EyeOff, Info, LayoutTemplate, ListMusic, Pencil, PenLine, Play, Plus, Search, Trash2, X } from 'lucide-react';
import { calendarDayOf } from '../../shared/liturgical-calendar.js';
import { clearSlot, moveToSlot, placeInSlot, additionalIn, slotById, type MassSlot as OrderSlot } from '../../shared/mass-slots.js';
import { withAllReadings } from '../../shared/daily-readings.js';
import { readingsDateOf } from '../../shared/planner-prep.js';
import { MASS_LANGUAGES, bibleOf, massLanguageOf, otherBibles, slotLabel, uiLangOf } from '../../shared/mass-language.js';
import type { Lang } from '../../shared/live.js';
import { SHOW_STAGED_UI, activeRowIndex, canStageRow, songRowActions, textRowActions } from '../../shared/stage-plan-row.js';
import { bridge } from '../live/bridge';
import { liveLyrics } from '../live/liveSongEdits';
import { dispatch, useLive } from '../live/store';
import { setUi, useUi } from '../state/ui';
import { formatIsoDay } from '../state/region';
import { useRegion } from '../state/useRegion';
import { MASS_ORDER, allMassParts, findMassPart, massPartName } from '../liturgy/massOrder';
import { useMassOrderTexts } from '../liturgy/massOrderStore';
import { HolyMassOrderEditor } from '../liturgy/HolyMassOrderEditor';
import { isCustomId, isCustomized, withPartNames } from '../../shared/mass-order-text.js';
import { noteCategoryLabel, noteSource, sectionOfCategory } from '../../shared/notes.js';
import { useNotesById, useNotesChanged } from '../notes/useNotes';
import type { Note } from '../notes/types';
import { isGoLiveCopy } from '../notes/slideCopies';
import { sundayCycle } from '../liturgy/lectionary';
import { deckRow, decksOf } from '../../shared/flow-insert.js';
import { formatRuns, formatSourceId, parsePassageInput, stripHits } from '../../shared/bible-ref.js';
import type { Translation } from '../bible/types';
import type { Hymn, PrimaryCategory, SongCategory } from '../lyrics/types';
import { AddSongModal } from '../lyrics/AddSongModal';
import { songSlotFor } from '../../shared/planner-library.js';
import { massWithSong, type AddedSong } from '../../shared/song-add.js';
import { useOpenLists } from '../lyrics/find/addTargets';
import { PlannerSongDrawer } from './PlannerSongDrawer';
import { categoryModeLookup, suggestedFor } from '../lyrics/songTaxonomy';
import { GOSPEL_ACCLAMATION } from '../lectionary/types';
import { blockRows, moveInto, queueFromPlan, type DragSource } from './logic';
import { fillDailyReadings, planSlotTitle, rememberPlanLanguage, setPlanLanguage, setPlanSlotTitle, syncQueueIfLoaded } from './plan-api';
import { fillDayFromBible, notifyLectionaryChanged, type BibleFillResult } from '../services/lectionaryService';
import { goLiveLibraryItem, openQueueItem, previewEditedCard, queueItemFrame, restageReading } from './routing';
import { LiveButton } from '../components/LiveButton';
import { TextCaseSwitch } from '../components/TextCaseSwitch';
import { useArmedLive } from './useArmedLive';
import { pickPlannerTextCase, textCaseClass, usePlannerTextCase } from './textCase';
import { PrintLineupButton, PrintLineupDialog } from './PrintLineup';
import { massPrintLineup } from '../../shared/print-lineup.js';
import { HolyMassPlan } from './HolyMassPlanner';
import { openPlanInGoLive } from '../golive/goLive';
import { gloriaOmitted } from '../../shared/plan-editor-rules.js';
import { expandReference, isDefaultReadingDisplay, normalizeReadingDisplay } from '../../shared/reading-display.js';
import { MassTemplates } from './MassTemplates';
import type { PickedItem } from './MassItemSelect';
import { usePlannerT, type PlannerT } from './strings';
import type { PlannerKey } from '../../shared/planner-i18n.js';
import { builtInItems, type NewPlanTemplate } from './templates';
import { isScheduleLanguage, normalizeMassLanguage, planLanguageForSchedule, scheduleLanguageForPlan, schedulesOn } from '../../shared/mass-schedule.js';
import { EMPTY_SCHEDULE, ScheduleFormDialog, ScheduleSwitcher, scheduleText } from './MassSchedule';
import { songCategoryOf, stepFor, type MassStep } from '../../shared/mass-flow.js';
import { overlayLyricsItems } from '../../shared/hymn-cache.js';
import { type LibraryItem, type LiturgicalBlock, type MassLanguage, type MassSchedule, type NoteKind, type PlanItem, type PlanSummary, type ReadingDisplay, type SourceModule } from './types';
import { confirmDialog } from '../components/AppDialog';

const api = bridge.plans;
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const TABS: { id: SourceModule; key: string }[] = [
  { id: 'lyrics', key: 'tab_lyrics' },
  { id: 'lectionary', key: 'tab_lectionary' },
  { id: 'announcements', key: 'tab_announcements' },
  { id: 'media', key: 'tab_media' },
  { id: 'bible', key: 'tab_bible' },
  // One tab for every saved prayer, intention and private operator note, read from Notes & Prayers. It took the place of the Holy Mass
  // Order tab and of the typed-notes tab: Mass Order parts are still picked from each slot's own list.
  { id: 'notes', key: 'tab_notes' },
];


const MODULE_KEY: Record<SourceModule, string> = {
  lyrics: 'module_lyrics',
  lectionary: 'module_lectionary',
  announcements: 'module_announcements',
  media: 'module_media',
  mass_order: 'module_mass_order',
  bible: 'module_bible',
  custom: 'module_custom',
  notes: 'module_notes',
};

/** The tag on a library or plan row: one colour for each kind of item. */
const TAG = 'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase';
const MODULE_TONE: Record<string, string> = {
  lyrics: 'border-ok/40 bg-ok/10 text-ok',
  bible: 'border-info/40 bg-info/10 text-info',
  lectionary: 'border-danger/40 bg-danger/10 text-danger',
  announcements: 'border-warn/40 bg-warn/10 text-warn',
  media: 'border-ok/40 bg-ok/10 text-ok',
  mass_order: 'border-fg/30 bg-fg/10 text-fg/80',
  custom: 'border-fg/25 bg-fg/[0.08] text-fg/80',
  // Amber and cyan, as the prayer and operator-note choices in the Add a note or prayer window. Amber is the theme's warn colour, so it reads
  // on light themes too; the cyan tag keeps the theme's text colour for the same reason.
  prayer: 'border-warn/50 bg-warn/15 text-warn',
  note: 'border-cyan-500/60 bg-cyan-500/15 text-fg',
  // Violet for a Holy Mass flow text and sky for a notice, as the types in the Hub's Add new entry window.
  flow: 'border-violet-500/60 bg-violet-500/15 text-fg',
  notice: 'border-sky-500/60 bg-sky-500/15 text-fg',
};
const toneOf = (module: string) => MODULE_TONE[module] ?? MODULE_TONE.custom;
/** A library song card's small buttons: Show / Hide Lyrics, Edit Song and Add. */
const LIB_ICON_BTN = 'grid size-7 shrink-0 place-items-center rounded-md border transition focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none';

/**
 * The library tabs whose rows have a LIVE button: Songs, the Notes & Prayers tab (prayers) and the scripture tabs (Lectionary readings, Bible
 * passages). LIVE shows the row on the projector now, without adding it to the plan (see goLiveLibraryItem).
 */
const LIVE_MODULES: readonly SourceModule[] = ['lyrics', 'notes', 'lectionary', 'bible'];

/** A saved entry's kind: a private operator note, or what the congregation sees, by its Content Hub section (prayer, Holy Mass flow, notice). */
const KIND_OF_SECTION: Record<string, NoteKind> = { prayers: 'prayer', massFlow: 'flow', announcements: 'notice' };
const noteKind = (note: Pick<Note, 'display' | 'category'>): NoteKind => (note.display === 'operator' ? 'note' : KIND_OF_SECTION[sectionOfCategory(note.category)]);
const NOTE_TAG_KEY: Record<NoteKind, string> = { prayer: 'module_notes', flow: 'tag_flow', notice: 'tag_notice', note: 'module_custom' };
/** A Content Hub row's tag: PRAYER in amber, ORDINARY in violet, NOTICE in sky, or NOTE in cyan for a private operator note. */
const noteTag = (kind: NoteKind, t: PlannerT) => ({ text: t(NOTE_TAG_KEY[kind]), tone: toneOf(kind) });

/** The song type toggle over the song list. General shows every song; the other two show their own songs and the General ones. */
const SONG_SCOPES: { id: PrimaryCategory; key: PlannerKey }[] = [
  { id: 'MASS', key: 'songScopeMass' },
  { id: 'PRAISE_AND_WORSHIP', key: 'songScopePraise' },
  { id: 'GENERAL', key: 'songScopeAll' },
];

const isoOf = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** Holy Mass slots by place and name in the Mass language, as a notice lists them: "7. Responsorial Psalm, 13. Prayer of the Faithful". */
const slotNames = (ids: string[], lang: Lang) =>
  ids
    .flatMap((id) => {
      const slot = slotById(id);
      return slot ? [`${slot.position}. ${slotLabel(slot, lang)}`] : [];
    })
    .join(', ');

/** The coming Sunday (today if it is one): the Mass the operator usually plans. */
const upcomingSunday = () => {
  const today = new Date();
  return isoOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + ((7 - today.getDay()) % 7)));
};

/** Today as "YYYY-MM-DD" in the parish's time zone, so the calendar's Today is the parish's day, not the laptop's. */
export const todayIn = (timeZone: string) => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return isoOf(new Date());
  }
};
/** The order a new plan for a day starts from: Standard Sunday on a Sunday or solemnity, Weekday on any other day. */
export const templateFor = (iso: string): NewPlanTemplate => {
  const { rank } = calendarDayOf(iso);
  return rank === 'sunday' || rank === 'solemnity' ? 'standard' : 'weekday';
};

/** The library rows for one tab. Exported so the Go Live hub can search with the planner's own search. */
export async function loadLibrary(
  tab: SourceModule,
  query: string,
  date: string,
  lang: 'en' | 'tl' | 'ceb',
  t: PlannerT,
  translationId: string,
  songCategory?: string,
  songScope?: PrimaryCategory,
): Promise<LibraryItem[]> {
  const q = query.trim().toLowerCase();
  const match = (text: string) => !q || text.toLowerCase().includes(q);

  switch (tab) {
    case 'bible': {
      // A typed reference ("John 3:16-18") becomes one row. Any other text is searched word by word.
      const passage = parsePassageInput(query);
      if (passage) {
        const books = await bridge.bible.getBooks(translationId);
        const book = books.find((b) => b.name.toLowerCase() === passage.bookName.toLowerCase());
        if (!book) return [];
        const range = formatRuns([{ from: passage.from, to: passage.to }]);
        return [{
          module: 'bible',
          sourceId: formatSourceId(translationId, book.name, passage.chapter, range),
          label: `${book.name} ${passage.chapter}:${range} (${translationId})`,
          sub: t('bible_passage'),
        }];
      }
      if (!q) return [];
      const hits = await bridge.bible.search({ query: query.trim(), translationId, scope: 'all' });
      return hits.map((h): LibraryItem => ({
        module: 'bible',
        sourceId: formatSourceId(translationId, h.bookName, h.chapter, String(h.verse)),
        label: `${h.bookName} ${h.chapter}:${h.verse} (${translationId})`,
        sub: stripHits(h.snippet),
      }));
    }
    case 'lyrics': {
      const hymns = await bridge.lyrics.listHymns({ search: query, songCategory, primaryCategory: songScope });
      return hymns.map((h): LibraryItem => ({
        module: 'lyrics',
        sourceId: String(h.id),
        label: h.title,
        sub: [h.composer, h.category, h.language].filter(Boolean).join(' · '),
        hymnId: h.id,
        // Every category the song is filed under, so a song in two categories is badged with both.
        categories: h.categories,
      }));
    }
    case 'lectionary': {
      const day = await bridge.lectionary.getDay(date);
      // The Gospel Acclamation is entered for Praise & Worship only. Mass plans never list it.
      return day.readings
        .filter((r) => r.rawText && r.readingType !== GOSPEL_ACCLAMATION)
        .map((r): LibraryItem & { typed: string } => ({
          module: 'lectionary',
          sourceId: `${date}|${r.readingType}`,
          label: r.readingType,
          sub: [day.seasonInfo, expandReference(r.citation)].filter(Boolean).join(' · '),
          // The citation as saved, so a search for "Is 25" still finds it.
          typed: r.citation,
        }))
        .filter((item) => match(`${item.label} ${item.sub} ${item.typed}`));
    }
    case 'announcements': {
      const slides = await bridge.announcements.slides(null);
      const folders = await bridge.whiteboard.folders().catch(() => []);
      const folderName = (id: number | null) => folders.find((f) => f.id === id)?.name ?? null;
      // A folder of several slides (an imported PowerPoint) is one row that plays the whole deck, not one row per slide.
      const sizes = new Map<number, number>();
      for (const s of slides) sizes.set(s.folderId, (sizes.get(s.folderId) ?? 0) + 1);
      const seen = new Set<number>();
      const out: LibraryItem[] = [];
      for (const s of slides) {
        const size = sizes.get(s.folderId) ?? 1;
        if (size <= 1 || s.slideType === 'text') {
          if (match(s.name)) {
            out.push({ module: 'announcements', sourceId: String(s.id), label: s.name, sub: t(s.slideType === 'text' ? 'sub_text_slide' : 'sub_image_slide') });
          }
          continue;
        }
        if (seen.has(s.folderId)) continue;
        seen.add(s.folderId);
        const [deck] = decksOf(slides.filter((x) => x.folderId === s.folderId).map((x) => ({ slideId: x.id, folderId: x.folderId, title: x.name })), folderName);
        const row = deckRow(deck);
        if (match(row.label)) out.push({ ...row, sub: t('sub_image_slide') });
      }
      return out;
    }
    case 'media': {
      const assets = await bridge.media.list();
      return assets
        .filter((m) => match(m.filename))
        .map((m): LibraryItem => ({
          module: 'media',
          sourceId: String(m.id),
          label: m.filename,
          sub: t(m.mediaType === 'video' ? 'sub_video' : 'sub_image'),
        }));
    }
    case 'mass_order':
      // The built-in parts, then the parish's own items, each under its title now (in English and in the language shown, for the search).
      return allMassParts()
        .filter((p) => match(`${massPartName(p, 'en')} ${massPartName(p, lang)}`))
        .map((p): LibraryItem => ({
          module: 'mass_order',
          sourceId: p.id,
          label: massPartName(p, lang),
          sub: t(p.custom ? 'moParishItem' : 'sub_mass_order'),
        }));
    // Typed text has no library.
    case 'custom':
      return [];
    case 'notes': {
      // Everything saved in Notes & Prayers, wherever it was written: prayers and intentions, and private operator notes.
      // Go Live's per-plan copies are not offered: each belongs to the plan it was made in.
      const notes = await bridge.notes.list();
      return notes
        .filter((n) => !isGoLiveCopy(n) && match(`${n.title} ${n.category} ${noteCategoryLabel(n.category)} ${n.body}`))
        .map((n): LibraryItem => ({
          module: 'notes',
          sourceId: String(n.id),
          label: n.title,
          sub: noteCategoryLabel(n.category),
          kind: noteKind(n),
        }));
    }
  }
}

/**
 * Makes a Holy Mass plan: a new plan is celebrated in the app's language until the operator picks another. Standard Sunday stores nothing
 * (its slots are empty); Weekday fills its slots. Opening the plan in the editor fills the day's readings (see the plan effect below).
 */
export async function createMassPlan(
  { name, liturgicalDate, template, schedule, gloria }: { name: string; liturgicalDate: string; template: NewPlanTemplate; schedule?: MassSchedule; gloria?: boolean },
  lang: Lang,
) {
  // An English, Tagalog or Cebuano Holy Mass drafts its readings and responses in that language; any other starts in the app language.
  const language = (schedule && planLanguageForSchedule(schedule.massLanguage)) ?? massLanguageOf(lang);
  const created = await api.create({ name, liturgicalDate, language, ...(schedule ?? {}) });
  let fills = builtInItems(template, lang);
  // Simbang Gabi sings the Gloria although its days are Advent weekdays, so its slot is filled here.
  const part = gloria ? findMassPart('gloria') : undefined;
  if (part) fills = placeInSlot(fills, 'gloria', { module: 'mass_order', sourceId: part.id, label: massPartName(part, lang) });
  if (fills.length > 0) await api.save(created.id, fills);
  return created;
}

/**
 * Reuse responses from last Sunday: puts the songs and Order texts of `slots` in plan `fromId` into the same slots of plan `planId`. Deleted
 * sources are left out. Every other item of the new plan stays.
 */
export async function reuseResponses(planId: number, fromId: number, slots: readonly string[]) {
  const [from, to] = await Promise.all([api.get(fromId), api.get(planId)]);
  let items = to.items;
  for (const slot of slots) {
    const item = from.items.find((it) => it.slot === slot);
    // Songs and Holy Mass Order texts only: a note or typed text can be an on-air copy that belongs to last week's plan.
    if (!item || item.stale || item.deleted || (item.module !== 'lyrics' && item.module !== 'mass_order')) continue;
    items = placeInSlot(items, slot, { module: item.module, sourceId: item.sourceId, label: item.label });
  }
  if (items !== to.items) await api.save(planId, items);
}

interface MassPlannerProps {
  /** The plan open in the editor. The Planner holds it, so its calendar and tabs know which plan is open. */
  planId: number | null;
  /** Another plan was picked or made here, or the open plan was deleted (null). */
  onPlanChange: (id: number | null) => void;
  /** Back to Calendar. */
  onShowCalendar: () => void;
  /** Add Another Holy Mass Schedule on a day: makes the plan, then opens it. Rejects with the reason it could not be made. */
  onAddSchedule: (iso: string, name: string, schedule: MassSchedule) => Promise<void>;
}

/** The Holy Mass plan editor: the library on the left, the plan on the right. The Planner (PlannerView) holds it, under its calendar. */
export function MassPlanner({ planId, onPlanChange, onShowCalendar, onAddSchedule }: MassPlannerProps) {
  const t = usePlannerT();
  const lang = useUi((s) => s.lang);
  const region = useRegion();
  const [tab, setTab] = useState<SourceModule>('lyrics');
  const [query, setQuery] = useState('');
  const [readingDate, setReadingDate] = useState(() => useUi.getState().lectionaryDate ?? upcomingSunday());
  // Bumped when a reading is saved, cleared or applied in the Lectionary: the plan and the library are read again.
  const lectionaryRevision = useUi((s) => s.lectionaryRevision);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [bibleTranslation, setBibleTranslation] = useState('WEB');
  const [translations, setTranslations] = useState<Translation[]>([]);

  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [items, setItems] = useState<PlanItem[]>([]);
  // The plan's own choice for the slot title banner on its slides: true, false, or null to follow the projector setting.
  const [slotTitle, setSlotTitle] = useState<boolean | null>(null);
  const currentPlan = plans.find((p) => p.id === planId) ?? null;
  // Every Holy Mass on the open plan's day, in the order they are celebrated, for the header's schedule pills.
  const dayPlans = useMemo(() => (currentPlan ? schedulesOn(plans, currentPlan.liturgicalDate) : []), [plans, currentPlan?.liturgicalDate]);
  // The language of the Mass itself: its Mass Order parts, typed responses and Bible readings. The planner's own words stay in the app language.
  const planLang: Lang = currentPlan ? uiLangOf(currentPlan.language) : lang;
  // Bumped when a song changes in Song Lyrics; the library search and the plan's song rows read the song again.
  const [lyricsRevision, setLyricsRevision] = useState(0);
  // The current title and deleted state of each song in the plan, from the library.
  const [hymnNow, setHymnNow] = useState<Record<number, { title?: string; deleted: boolean; musicalKey?: string; stanzas?: Hymn['stanzas'] }>>({});
  // The Print Lineup preview, open or closed.
  const [printing, setPrinting] = useState(false);
  // The schedule form open over the editor: Edit time & language of the open plan, or Add Another Holy Mass Schedule on its day.
  const [scheduleForm, setScheduleForm] = useState<'edit' | 'add' | null>(null);
  // The Planner's text case (Aa / AA / aa) for the plan's rows, the lyrics drawers and the printed lineup. On-screen only.
  const textCase = usePlannerTextCase((s) => s.mode);
  // The toolbar pick also sets the projector case while nothing is on air (see pickPlannerTextCase).
  const setTextCase = pickPlannerTextCase;
  const caseClass = textCaseClass(textCase);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  // Bumped when a note is saved or deleted in any window, so the Notes & Prayers tab is read again without a reload.
  const [notesRevision, setNotesRevision] = useState(0);
  useNotesChanged((change) => {
    setNotesRevision((n) => n + 1);
    // A note deleted while it is in this plan: the plan is read again, so its row is marked as gone.
    if (change.removed && planId != null && items.some((it) => it.module === 'notes' && noteSource(it.sourceId)?.id === change.id)) {
      api.get(planId).then((plan) => setItems(plan.items)).catch(fail);
    }
  });
  // Every saved note, so a plan row from Notes & Prayers is tagged PRAYER or NOTE by what it is now.
  const notesById = useNotesById();

  const [drop, setDrop] = useState<{ block: LiturgicalBlock; slot: number } | null>(null);
  // The step row being filled from the library or by typed text, and the text typed for it.
  const [choosing, setChoosing] = useState<number | null>(null);
  const [typedText, setTypedText] = useState('');
  // The song category the song list is filtered by. A song step being filled starts it on the step's own category. Empty means every
  // category; a song filed under several categories is listed under each of them (the hymn query reads categories_json).
  const [songFilter, setSongFilter] = useState('');
  const [songCategories, setSongCategories] = useState<SongCategory[]>([]);
  // The song type the song list shows: Holy Mass by default in the planner, or Praise & Worship, or all songs (General).
  const [songScope, setSongScope] = useState<PrimaryCategory>('MASS');
  // Each category's target mode, so the category dropdown follows the scope tab.
  const songCategoryModes = useMemo(() => categoryModeLookup(songCategories), [songCategories]);
  const [error, setError] = useState<string | null>(null);
  // The notice, and the date whose Lectionary it says is incomplete (it then offers Open Lectionary). One value, so the button goes with its words.
  const [noticeState, setNoticeState] = useState<{ text: string; lectionaryDate: string | null } | null>(null);
  const notice = noticeState?.text || null;
  const setNotice = (text: string | null, lectionaryDate: string | null = null) => setNoticeState(text ? { text, lectionaryDate } : null);
  // The song slot whose card was asked for a hymn: it is highlighted, the library shows its category, and a song's Add fills it.
  const [targetSlot, setTargetSlot] = useState<string | null>(null);
  // The Holy Mass Order part whose words are being edited (`id: null` is a new parish item), and the parish's own words (so the library marks edited parts).
  const [editingPart, setEditingPart] = useState<{ id: string | null } | null>(null);
  const massOrderTexts = useMassOrderTexts((s) => s.overrides);
  // Bumped when the parish's own Mass Order words change, so plan rows show each part under its title now.
  const massOrderRevision = useMassOrderTexts((s) => s.revision);
  /** Plan rows with each Holy Mass Order part under its title now; a deleted parish item is marked missing. */
  const named = (list: PlanItem[]) => withPartNames(list, (id) => {
    const part = findMassPart(id);
    return part ? massPartName(part, planLang) : null;
  });
  const dragRef = useRef<DragSource | null>(null);
  const fail = (err: unknown) => setError(errorText(err));
  // The song cards whose lyrics drawer is open, by song id. Several can be open at once, as in the Praise & Worship Library.
  const [openLyrics, setOpenLyrics] = useState<number[]>([]);
  const toggleLyrics = (hymnId: number) => setOpenLyrics((open) => (open.includes(hymnId) ? open.filter((id) => id !== hymnId) : [...open, hymnId]));
  // The song open in the Edit Hymn form, over the planner. Null when the form is closed.
  const [editing, setEditing] = useState<Hymn | null>(null);
  /**
   * Opens a song in the Edit Hymn form. A save sends lyrics:changed to every window, so this library, any open lyrics drawer, the plan's song
   * rows (lyricsRevision) and the song on the projector (src/live/liveSongEdits.ts) all read it again.
   */
  const editSong = (hymnId: number) => {
    setError(null);
    bridge.lyrics
      .getHymn(hymnId)
      .then((h) => (h ? setEditing(h) : setError(t('libLyricsMissing'))))
      .catch(fail);
  };

  /**
   * LIVE on a library row: the song, prayer, reading or passage goes on the projector now, without being added to the plan. While a Holy
   * Mass or Praise & Worship slide is on air the first press only arms the button (useArmedLive).
   */
  // The library rows as last drawn, so a LIVE press finds its row by key.
  const libraryRef = useRef<LibraryItem[]>([]);
  libraryRef.current = library;
  const live = useArmedLive(async (key: string) => {
    const item = libraryRef.current.find((it) => `${it.module}:${it.sourceId}` === key);
    if (!item) return;
    setError(null);
    try {
      const result = await goLiveLibraryItem(item);
      if (result === 'empty') setNotice(t('libLiveEmpty', { title: item.label }));
      else if (result === 'operator') setNotice(t('libLiveOperator', { title: item.label }));
    } catch (err) {
      fail(err);
    }
  });

  /** Reloads the plan list and opens `prefer`, when given. */
  const reloadPlans = (prefer: number | null) =>
    api.list().then((list) => {
      setPlans(list);
      if (prefer != null) onPlanChange(prefer);
    }).catch(fail);

  // The plan list, for the editor's plan picker. Which plan is open is the Planner's: from its calendar, or a plan the Go Live hub asked for.
  useEffect(() => {
    void reloadPlans(null);
  }, []);
  // A plan made on the Planner's calendar while the editor stayed mounted is not in the list yet: read it again.
  useEffect(() => {
    if (planId != null && plans.length > 0 && !plans.some((p) => p.id === planId)) void reloadPlans(null);
  }, [planId]);

  useEffect(() => {
    setNotice(null);
    setTargetSlot(null);
    if (planId == null) {
      setItems([]);
      return;
    }
    let cancelled = false;
    // The plan opens as saved, then every empty scripture slot (First Reading, psalm, Second Reading, Gospel, Prayer of the Faithful) takes
    // the day's reading from the Lectionary, drafted from the built-in Ordo and the offline Bible in the plan's language where nothing is
    // saved yet. A slot holding the operator's own choice is kept. This replaces the old Auto-Fill Readings button: a plan made from the
    // calendar opens with its readings in place.
    api.get(planId).then(async (plan) => {
      if (cancelled) return;
      setItems(plan.items);
      rememberPlanLanguage(planId, plan.language);
      // The Lectionary and the library's readings follow the plan's date, so switching tabs shows its readings.
      const readingsDate = readingsDateOf(plan.liturgicalDate, plan.items);
      setReadingDate(readingsDate);
      setUi({ lectionaryDate: readingsDate });
      try {
        const { bible, out } = await readingsFor(plan.items, readingsDate, plan.language);
        if (bible.saved.length > 0 || bible.psalmFilled) notifyLectionaryChanged();
        if (cancelled) return;
        if (out.slots.filled.length > 0 || out.slots.moved.length > 0) {
          await api.save(planId, out.items);
          const stored = (await api.get(planId)).items;
          if (cancelled) return;
          setItems(stored);
          syncQueueIfLoaded(planId, stored);
          setNotice(fillNotice(readingsDate, plan.language, bible, out.placed, [], out.missing), out.missing.length > 0 ? readingsDate : null);
          return;
        }
      } catch {
        // No Bible or Lectionary for the day: the plan still opens, with the psalm and prayers filled below where they can be.
      }
      if (cancelled) return;
      return fillDailyReadings(planId).then(({ items: filled, filled: slots }) => {
        if (cancelled || slots.length === 0) return;
        setItems(filled);
        syncQueueIfLoaded(planId, filled);
        setNotice(t('autoFillOpened', { slots: slotNames(slots, planLang) }));
      });
    }).catch(fail);
    return () => {
      cancelled = true;
    };
  }, [planId]);

  // A reading saved or applied in the Lectionary: the plan is read again, with the day's psalm and prayers in their slots, when still empty.
  useEffect(() => {
    if (lectionaryRevision === 0 || planId == null) return;
    let cancelled = false;
    fillDailyReadings(planId).then(({ items: stored }) => {
      if (cancelled) return;
      setItems(stored);
      syncQueueIfLoaded(planId, stored);
    }).catch(fail);
    return () => {
      cancelled = true;
    };
  }, [lectionaryRevision]);

  // The plan's own choice for slot titles on the projector, read with the plan.
  useEffect(() => {
    setSlotTitle(null);
    if (planId == null) return;
    let cancelled = false;
    void planSlotTitle(planId).then((show) => {
      if (!cancelled) setSlotTitle(show);
    });
    return () => {
      cancelled = true;
    };
  }, [planId]);

  const changeSlotTitle = async (show: boolean | null) => {
    if (planId == null) return;
    setError(null);
    try {
      await setPlanSlotTitle(planId, show);
      setSlotTitle(show);
    } catch (err) {
      fail(err);
    }
  };

  // Opening the planner prefetches the CBCP's readings for the week ahead (cached days cost nothing); a plan opened later finds them saved.
  useEffect(() => {
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    bridge.lectionary.ensureCbcp(iso, 7).then((results) => {
      if (results.some((r) => r.ok && r.saved?.length)) notifyLectionaryChanged();
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    bridge.bible.getTranslations().then(setTranslations).catch(() => undefined);
    bridge.lyrics.listSongCategories().then(setSongCategories).catch(() => undefined);
  }, []);

  // The library search is debounced so typing does not send a request per keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadLibrary(tab, query, readingDate, lang, t, bibleTranslation, songFilter || undefined, songScope).then(setLibrary).catch(fail);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [tab, query, readingDate, lang, bibleTranslation, songFilter, songScope, lyricsRevision, massOrderRevision, lectionaryRevision, notesRevision]);

  useEffect(() => bridge.lyrics.onChanged(() => setLyricsRevision((n) => n + 1)), []);

  // A song's title, and whether it was deleted, come from the library now, not from the title saved with the plan.
  useEffect(() => {
    const ids = [...new Set(items.filter((it) => it.module === 'lyrics').map((it) => Number(it.sourceId)))];
    let cancelled = false;
    Promise.all(
      ids.map(async (id) => {
        try {
          const hymn = await bridge.lyrics.getHymn(id);
          return [id, hymn ? { title: hymn.title, deleted: Boolean(hymn.deletedAt), musicalKey: hymn.musicalKey, stanzas: hymn.stanzas } : { deleted: true }] as const;
        } catch {
          return null;
        }
      }),
    ).then((pairs) => {
      if (!cancelled) setHymnNow(Object.fromEntries(pairs.filter((p): p is NonNullable<typeof p> => p !== null)));
    });
    return () => {
      cancelled = true;
    };
  }, [items, lyricsRevision]);

  /**
   * Saves the plan's items. On failure the stored plan is reloaded, so the screen never disagrees with the database. Resolves true when the
   * items were saved.
   */
  const persist = async (next: PlanItem[]) => {
    if (planId == null) return false;
    setItems(next);
    setError(null);
    setNotice(null);
    try {
      await api.save(planId, next);
      const stored = await api.get(planId);
      setItems(stored.items);
      syncQueueIfLoaded(planId, stored.items);
      return true;
    } catch (err) {
      fail(err);
      const stored = await api.get(planId);
      setItems(stored.items);
      syncQueueIfLoaded(planId, stored.items);
      return false;
    }
  };

  /**
   * The plan's items with the day's readings, in `language`: each scripture part with nothing saved in the Lectionary for `date` (with
   * `redraft`, also one saved as a Bible draft in another language) is drafted from the offline Bible by the built-in Ordo's citation and
   * saved there, then every reading saved for the date goes in its place (see withAllReadings): the First Reading, the psalm, the
   * Second Reading when the day has one, the Gospel, and the Prayer of the Faithful. Text the operator pasted is never replaced. A slot
   * holding the operator's own choice (a sung psalm) is kept unless `replace`. Nothing is saved to the plan here.
   */
  const readingsFor = async (base: PlanItem[], date: string, language: MassLanguage, { redraft = false, replace = false } = {}) => {
    // The CBCP's Philippine Lectionary text for the date goes in first (from the offline cache, or fetched), so the Bible only drafts what
    // the CBCP could not supply. Never fails: offline with nothing cached just leaves the Bible draft.
    await bridge.lectionary.ensureCbcp(date, 1).catch(() => undefined);
    const bible = await fillDayFromBible(date, bibleOf(language), { redraftFrom: redraft ? otherBibles(language) : [] });
    const day = await bridge.lectionary.getDay(date);
    return { bible, day, out: withAllReadings(base, date, day, { replace }) };
  };

  /** What an auto-fill did, as one notice: what the Bible drafted, what is in the plan, what was kept and what is still missing. */
  const fillNotice = (date: string, language: MassLanguage, bible: BibleFillResult, placed: string[], kept: string[], missing: string[]) => {
    const shownDate = formatIsoDay(date, region);
    return [
      bible.saved.length > 0 && t('autoFillBible', { bible: bibleOf(language), parts: bible.saved.join(', ') }),
      placed.length > 0 && t('autoFillPlaced', { date: shownDate, parts: placed.join(', ') }),
      kept.length > 0 && t('autoFillKept', { slots: slotNames(kept, planLang) }),
      missing.length > 0 && t('autoFillMissingParts', { date: shownDate, parts: missing.join(', ') }),
    ].filter(Boolean).join(' ');
  };

  /**
   * The Mass language selector: sets the plan's language, and once the operator confirms, drafts its readings again from the offline Bible in
   * that language (only parts that were Bible drafts; pasted text stays) and puts its Mass Order parts under their titles in that language. On
   * air, Kyrie, Gloria, Sanctus and Agnus Dei show the words of the plan's language. Songs, notes and the operator's own choices stay.
   */
  // `followSchedule` is false when the schedule form already set the schedule's language.
  const changeLanguage = async (language: MassLanguage, followSchedule = true) => {
    if (planId == null || !currentPlan || language === currentPlan.language) return;
    setError(null);
    setNotice(null);
    const name = t(`lang_${language}`);
    const update = (await confirmDialog(t('switchLanguage', { language: name })));
    try {
      await setPlanLanguage(planId, language);
      setPlans((list) => list.map((p) => (p.id === planId ? { ...p, language } : p)));
      // A schedule that names one of the three languages follows the texts, so the day's list never says English for a Tagalog Holy Mass.
      const label = scheduleLanguageForPlan(language);
      if (followSchedule && isScheduleLanguage(normalizeMassLanguage(currentPlan.massLanguage)) && normalizeMassLanguage(currentPlan.massLanguage) !== label) {
        const kept = await api.setSchedule(planId, { massTime: currentPlan.massTime ?? '', massLanguage: label });
        setPlans((list) => list.map((p) => (p.id === planId ? { ...p, ...kept } : p)));
      }
      if (!update) {
        setNotice(t('languageKept', { language: name }));
        return;
      }
      const relabeled = withPartNames(items, (id) => {
        const part = findMassPart(id);
        return part ? massPartName(part, uiLangOf(language)) : null;
      });
      const readingsDate = readingsDateOf(currentPlan.liturgicalDate, items);
      const { bible, out } = await readingsFor(relabeled, readingsDate, language, { redraft: true });
      if (JSON.stringify(out.items) !== JSON.stringify(items) && !(await persist(out.items))) return;
      if (bible.saved.length > 0 || bible.psalmFilled) notifyLectionaryChanged();
      setNotice(
        [
          t('languageSet', { language: name }),
          fillNotice(readingsDate, language, bible, [], out.slots.kept, []),
          bible.own.length > 0 && t('languageOwnKept', { parts: bible.own.join(', ') }),
        ].filter(Boolean).join(' '),
      );
    } catch (err) {
      fail(err);
    }
  };

  /**
   * Edit time & language: keeps the open plan's schedule. Picking English, Tagalog or Cebuano for a plan in another language also offers to
   * switch its readings and responses (changeLanguage, which asks first). Rejects with the reason, shown in the form.
   */
  const saveSchedule = async (schedule: MassSchedule) => {
    if (planId == null || !currentPlan) return;
    const kept = await api.setSchedule(planId, schedule);
    setPlans((list) => list.map((p) => (p.id === planId ? { ...p, ...kept } : p)));
    setScheduleForm(null);
    const text = scheduleText(t, kept);
    setNotice(text ? t('scheduleSaved', { schedule: text }) : t('scheduleCleared'));
    const texts = planLanguageForSchedule(kept.massLanguage);
    if (texts && texts !== currentPlan.language) await changeLanguage(texts, false);
  };

  /**
   * How a reading row is shown on air: the reference only (kept as no choice at all, so the row reads as it did before), or its full text with
   * an optional verse range. Saved at once, and the Service Queue follows when this plan is loaded there. A staged card of this reading follows too.
   */
  const setReadingDisplay = (index: number, display: ReadingDisplay) => {
    const next = normalizeReadingDisplay(display);
    void persist(
      items.map((item, i) => {
        if (i !== index) return item;
        const { display: _old, ...rest } = item;
        return isDefaultReadingDisplay(next) ? rest : { ...rest, display: next };
      }),
    );
    const [date, readingType] = items[index].sourceId.split('|');
    void restageReading(date, readingType, next).catch(fail);
  };

  /** Puts a new source in place of a step's placeholder, and saves the plan through the same path as a drop. */
  const replaceAt = (index: number, next: PlanItem) => {
    setChoosing(null);
    setTypedText('');
    void persist(items.map((item, i) => (i === index ? next : item)));
  };

  /** Opens the choice for a step: songs come from the song list, readings from the Bible list. */
  const chooseStep = (index: number, step: MassStep) => {
    setChoosing(index);
    setTypedText('');
    setTab(step.kind === 'reading' ? 'bible' : 'lyrics');
    // A song step starts on its own song category. The operator can switch to all songs.
    setSongFilter(songCategoryOf(step) ?? '');
    // A song step is a part of the Mass, so its songs are looked for among the Holy Mass ones.
    if (step.kind === 'song') setSongScope('MASS');
  };

  /** A library row picked for the step being filled. */
  const pickFromLibrary = (item: LibraryItem) => {
    if (choosing == null) return;
    replaceAt(choosing, { block: items[choosing].block, module: item.module, sourceId: item.sourceId, label: item.label });
  };

  /**
   * Where a song card's Add puts the song: the step being filled, when one is; otherwise the first empty song slot filed under one of the
   * song's categories, or the first empty song slot (shared/planner-library.js). The button names it, so the operator sees where it goes.
   */
  const addTarget = (item: LibraryItem): { label: string; add: (() => void) | null } => {
    if (choosing != null) return { label: t('libAddToStep'), add: () => pickFromLibrary(item) };
    const slot = planId == null ? null : (slotById(targetSlot) ?? songSlotFor(items, item.categories));
    if (!slot) return { label: t('libAddNoSlot'), add: null };
    return {
      label: t('libAddToSlot', { slot: slotLabel(slot, planLang) }),
      add: () => fillSlot(slot.id, { module: item.module, sourceId: item.sourceId, label: item.label }),
    };
  };

  const dropAt = (block: LiturgicalBlock, slot: number) => {
    const source = dragRef.current;
    dragRef.current = null;
    setDrop(null);
    if (!source) return;
    if (planId == null) {
      setError(t('createPlanFirst'));
      return;
    }
    // A row that fills a slot and is dropped among the additional items stops filling the slot, so the section's slot order holds.
    const base = source.kind === 'plan' ? items.map((it, i) => (i === source.index ? { ...it, slot: null } : it)) : items;
    void persist(moveInto(base, source, block, slot));
  };

  /** Puts an item in a Holy Mass slot, replacing what was there, and saves the plan through the same path as a drop. */
  const fillSlot = (slotId: string, item: PickedItem) => {
    if (planId == null) {
      setError(t('createPlanFirst'));
      return;
    }
    if (slotId === targetSlot) setTargetSlot(null);
    void persist(placeInSlot(items, slotId, item));
  };

  // Find Lyrics can save a song straight into the open plan. Through the ref, so it goes into the plan as it is then, and this page's own copy
  // takes it at once and never saves over it. Rejects with the reason, shown beside the saved song.
  const latestAdd = useRef<(song: AddedSong) => Promise<string>>(async () => '');
  latestAdd.current = async (song) => {
    if (planId == null) throw new Error(t('createPlanFirst'));
    const placed = massWithSong(items, song);
    await api.save(planId, placed.items);
    const stored = (await api.get(planId)).items;
    setItems(stored);
    syncQueueIfLoaded(planId, stored);
    return placed.slot ? slotLabel(placed.slot, planLang) : '';
  };
  const openPlanName = currentPlan?.name ?? '';
  useEffect(() => {
    if (planId == null || !openPlanName) return undefined;
    const open = { id: planId, name: openPlanName, add: (song: AddedSong) => latestAdd.current(song) };
    useOpenLists.setState({ mass: open });
    return () => useOpenLists.setState((s) => (s.mass === open ? { mass: null } : s));
  }, [planId, openPlanName]);

  /** Points the library at a song slot's own category. The psalm and the spoken slots clear the target. */
  const targetSongSlot = (slot: OrderSlot) => {
    const wanted = slot.kind === 'song' && !slot.isReading ? slot.songCategory : undefined;
    if (!wanted) {
      setTargetSlot(null);
      return;
    }
    setTargetSlot(slot.id);
    setChoosing(null);
    setTab('lyrics');
    setSongScope('MASS');
    setQuery('');
    // The parish's own spelling of the category; one it does not have leaves every category listed.
    setSongFilter(songCategories.find((c) => c.name.toLowerCase() === wanted.toLowerCase())?.name ?? '');
  };

  /** Back to every category, with no target slot. */
  const showAllCategories = () => {
    setSongFilter('');
    setTargetSlot(null);
  };

  const openLectionary = (date: string) => {
    setTab('lectionary');
    setQuery('');
    setReadingDate(date);
    setUi({ lectionaryDate: date });
  };

  const emptySlot = (slotId: string) => {
    if (slotId === targetSlot) setTargetSlot(null);
    void persist(clearSlot(items, slotId));
  };

  /** A library item or a plan row dropped on a slot fills it. A plan row leaves its own place, which becomes empty (or an empty slot). */
  const dropOnSlot = (slotId: string) => {
    const source = dragRef.current;
    dragRef.current = null;
    setDrop(null);
    if (!source) return;
    if (planId == null) {
      setError(t('createPlanFirst'));
      return;
    }
    if (slotId === targetSlot) setTargetSlot(null);
    void persist(source.kind === 'library' ? placeInSlot(items, slotId, source.item) : moveToSlot(items, source.index, slotId));
  };

  /** Loads a template's items into the plan, replacing its own. */
  const applyTemplate = (next: PlanItem[], name: string, skipped: number) => {
    if (planId == null) return;
    setNotice(null);
    void persist(next).then(() => setNotice(skipped > 0 ? t('templateLoadedSkipped', { name, n: next.length, skipped }) : t('templateLoaded', { name, n: next.length })));
  };

  const removeAt = (index: number) => {
    if (index < 0 || index >= items.length) return;
    void persist(items.filter((_, i) => i !== index));
  };

  /** Swaps a row with its neighbour in the same block. Other blocks never move, so Mass order holds. */
  const nudge = (index: number, delta: -1 | 1) => {
    if (index < 0 || index >= items.length) return;
    // Slots keep their order, so only the additional items of a section move up and down.
    const members = additionalIn(items, items[index].block);
    const to = members[members.indexOf(index) + delta];
    if (to === undefined) return;
    const next = [...items];
    [next[index], next[to]] = [next[to], next[index]];
    void persist(next);
  };

  /** After a row is staged: opens the floating preview panel, which shows the staged slide. No output is switched on, so no window opens. */
  const showStaged = () => setUi(SHOW_STAGED_UI);

  /** Stages one row in its module, loading the plan into the queue first so the cursor matches the row. */
  const stageRow = async (index: number) => {
    if (planId == null || index < 0 || index >= items.length) return;
    const queue = queueFromPlan(named(items));
    // Same plan: the reducer keeps the cursor. A different plan in the queue is replaced by this one.
    dispatch({ type: 'queue/set', items: queue, planId });
    setError(null);
    try {
      const row = items[index];
      // A plain-text response (I confess…, May the Lord accept…) has no module to open in, so it is staged as a text slide.
      const textActions = textRowActions(row, index, slotById(row.slot) ? slotLabel(slotById(row.slot), planLang) : row.label);
      if (textActions) {
        for (const action of textActions) dispatch(action);
        showStaged();
      } else if (!canStageRow(row)) {
        // An operator note: it is never shown, so there is nothing to stage.
      } else if (row.module === 'lyrics') {
        // A song: its title and first stanza are read from the library and staged here, with the rest a click away. The planner is not left for the song deck.
        // Read as Go Live plays it, so a song with a default slide arrangement stages its first saved slide.
        const actions = songRowActions(row, index, await liveLyrics.getHymn(Number(row.sourceId)));
        if (!actions) throw new Error(t('stale'));
        for (const action of actions) dispatch(action);
        showStaged();
      } else if (queue[index]) {
        // A reading, passage or Mass Order part is staged by its module (it answers true when it did), and the preview shows it as well.
        // A full-screen prayer is staged without asking to be taken, so openQueueItem answers false for it.
        const prayer = row.module === 'notes' && (await queueItemFrame(queue[index], index)) !== null;
        if ((await openQueueItem(queue[index], index, { inPlace: true })) || prayer) showStaged();
      }
    } catch (err) {
      fail(err);
    }
  };

  /** Back to the calendar. The Planner reads its plan lists again, so each day's status is current. */
  const showCalendar = () => onShowCalendar();

  const deletePlan = async () => {
    if (planId == null || !(await confirmDialog(t('confirmDeletePlan')))) return;
    try {
      await api.deletePlan(planId);
      await reloadPlans(null);
      onPlanChange(null);
    } catch (err) {
      fail(err);
    }
  };

  /**
   * One additional item's row: an item that fills no slot (a note, an announcement, a plan from before slots, a placeholder step). `extra` is its
   * place among the section's additional items; its place among all of the section's rows is what a drop and a move use.
   */
  const renderAdditional = (row: PlanItem, rows: PlanItem[], extra: number, blockId: LiturgicalBlock) => {
    const index = shown.indexOf(row);
    const slot = blockRows(shown, blockId).indexOf(row);
    const marked = drop?.block === blockId && drop.slot === slot;
    const step = row.module === 'custom' ? stepFor(row.sourceId) : null;
    // A Notes & Prayers row is tagged by what the note is now: PRAYER, or NOTE for a private operator note.
    const note = row.module === 'notes' ? notesById.get(noteSource(row.sourceId)?.id ?? NaN) : undefined;
    const tag = note ? noteTag(noteKind(note), t) : { text: t(MODULE_KEY[row.module]), tone: toneOf(row.module) };
    return (
                        <Fragment key={`${index}:${row.module}:${row.sourceId}`}>
                        <li
                          draggable
                          onDragStart={() => {
                            dragRef.current = { kind: 'plan', index };
                          }}
                          onDragEnd={() => {
                            dragRef.current = null;
                            setDrop(null);
                          }}
                          onDragOver={(e) => {
                            if (!dragRef.current) return;
                            e.preventDefault();
                            setDrop({ block: blockId, slot });
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            dropAt(blockId, slot);
                          }}
                          className={`group flex items-center gap-3 rounded-lg border-t-2 px-2 py-2 transition ${marked ? 'border-accent' : 'border-transparent'} ${
                            row.stale ? 'bg-danger/5' : 'hover:bg-fg/[0.06]'
                          }`}
                        >
                          {row.stale && <AlertTriangle size={15} className="shrink-0 text-danger" aria-label={t('stale')} />}
                          <span className="w-5 shrink-0 text-center font-mono text-[11px] text-faint tabular-nums">{extra + 1}</span>
                          {/* A placeholder step says what it is in its own name, so it has no type tag. */}
                          {!step && <span className={`${TAG} ${tag.tone}`}>{tag.text}</span>}
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate text-sm font-semibold ${row.stale ? 'text-faint line-through' : 'text-fg'}`}>{row.label}</span>
                            {row.stale && <span className="block text-[11px] text-danger">{row.deleted ? t('deletedHymnStatus') : t('stale')}</span>}
                            {step && <span className="block text-[11px] text-muted">{t('pendingStep')}</span>}
                          </span>
                          {row.stale && (
                            <span className="shrink-0 rounded bg-danger px-1.5 py-0.5 text-[10px] font-extrabold text-canvas uppercase">{t('staleBadge')}</span>
                          )}
                          {step && (
                            <button type="button" onClick={() => chooseStep(index, step)} className="h-9 shrink-0 rounded-md border border-fg/15 px-3 text-[11px] font-bold uppercase hover:bg-fg/10">
                              {t('choose')}
                            </button>
                          )}
                          <div className="flex shrink-0 items-center opacity-50 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => nudge(index, -1)}
                              disabled={rows[0] === row}
                              aria-label={t('moveUp')}
                              title={t('moveUp')}
                              className="focus-inset grid size-7 place-items-center rounded text-muted hover:text-fg disabled:opacity-30"
                            >
                              <ArrowUp size={13} aria-hidden />
                            </button>
                            <button
                              type="button"
                              onClick={() => nudge(index, 1)}
                              disabled={rows[rows.length - 1] === row}
                              aria-label={t('moveDown')}
                              title={t('moveDown')}
                              className="focus-inset grid size-7 place-items-center rounded text-muted hover:text-fg disabled:opacity-30"
                            >
                              <ArrowDown size={13} aria-hidden />
                            </button>
                            <button
                              type="button"
                              onClick={() => void stageRow(index)}
                              disabled={!canStageRow(row)}
                              aria-label={t('stage')}
                              aria-pressed={index === activeIndex}
                              title={t('stage')}
                              className={`grid size-7 place-items-center rounded hover:text-accent disabled:opacity-30 ${index === activeIndex ? 'bg-accent text-on-accent hover:text-on-accent' : 'text-muted'}`}
                            >
                              <Play size={13} aria-hidden />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeAt(index)}
                              aria-label={t('removeItem', { label: row.label })}
                              className="grid size-7 place-items-center rounded text-muted hover:text-danger"
                            >
                              <Trash2 size={13} aria-hidden />
                            </button>
                          </div>
                        </li>
                        {step && choosing === index && (
                          <li className="flex flex-col gap-2 rounded-md border border-fg/15 bg-panel-2 p-3 pl-10">
                            <p className="text-xs text-muted">{t(step.kind === 'reading' ? 'chooseReading' : 'chooseSong')}</p>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={typedText}
                                onChange={(e) => setTypedText(e.target.value)}
                                maxLength={300}
                                placeholder={t('chooseText')}
                                aria-label={t('chooseText')}
                                className="h-9 min-w-0 flex-1 rounded-md border border-fg/15 bg-panel px-3 text-sm outline-none focus:border-accent"
                              />
                              <button
                                type="button"
                                disabled={!typedText.trim()}
                                onClick={() => replaceAt(index, { block: row.block, module: 'custom', sourceId: typedText.trim(), label: typedText.trim() })}
                                className="h-9 rounded-md border border-fg/15 px-3 text-xs font-bold uppercase hover:bg-fg/10 disabled:opacity-40"
                              >
                                {t('chooseTextAdd')}
                              </button>
                              {step.massOrderId && MASS_ORDER.some((p) => p.id === step.massOrderId) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const part = MASS_ORDER.find((p) => p.id === step.massOrderId);
                                    if (part) replaceAt(index, { block: row.block, module: 'mass_order', sourceId: part.id, label: massPartName(part, planLang) });
                                  }}
                                  className="h-9 rounded-md border border-fg/15 px-3 text-xs font-bold uppercase hover:bg-fg/10"
                                >
                                  {t('chooseMassOrder')}
                                </button>
                              )}
                              <button type="button" onClick={() => { setChoosing(null); setTypedText(''); }} className="h-9 rounded-md px-3 text-xs font-bold uppercase text-muted hover:text-fg">
                                {t('chooseCancel')}
                              </button>
                            </div>
                          </li>
                        )}
                        </Fragment>
    );
  };

  // What the plan shows: the saved items with each song's current title and status laid over them. It has one entry for every saved item,
  // in the same order, so a position in this list is a position in `items`.
  const shown = named(overlayLyricsItems(items, hymnNow));
  // The row loaded into the Stage / Preview by its ▷ button: the queue's CURRENT row, when the queue holds this plan.
  const activeIndex = useLive((s) => activeRowIndex(s.state, planId));

  // A plan's time and language ("8:00 AM · English"); a plan whose schedule names no language says the language of its texts.
  const timeAndLanguage = (plan: PlanSummary) =>
    scheduleText(t, { massTime: plan.massTime, massLanguage: plan.massLanguage || scheduleLanguageForPlan(plan.language) });

  const cycle = currentPlan ? sundayCycle(new Date(`${readingsDateOf(currentPlan.liturgicalDate, items)}T12:00:00`)) : null;

  return (
    <div className="flex flex-1 flex-col">
      {(error || notice) && (
        <div role={error ? 'alert' : 'status'} className={`mx-5 mb-4 rounded-lg border px-4 py-2 text-sm ${error ? 'border-danger/50 bg-danger/10 text-danger' : 'border-ok/50 bg-ok/10 text-ok'}`}>
          {error ?? notice}
          {!error && noticeState?.lectionaryDate && (
            <button
              type="button"
              onClick={() => openLectionary(noticeState.lectionaryDate!)}
              className="ml-3 inline-flex h-7 items-center rounded-md border border-current px-2.5 align-middle text-xs font-bold whitespace-nowrap transition hover:bg-fg/10 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              {t('openLectionary')} →
            </button>
          )}
        </div>
      )}

      <div key="editor" className="planner-view-in grid min-h-0 flex-1 grid-cols-1 items-start gap-5 px-5 pb-6 xl:grid-cols-[400px_minmax(0,1fr)]">
        {/* ── Left: library browser ── */}
        {/* Sticky on wide screens: while a long plan scrolls on the right, the search, the filters and the results stay in view. Only the result
            list scrolls inside it, and it stops short of the window's bottom edge. */}
        <section data-planner-library className="flex min-h-[480px] flex-col overflow-hidden rounded-[10px] border border-line bg-panel xl:sticky xl:top-4 xl:self-start xl:max-h-[calc(100vh-9rem)]">
          <div className="flex shrink-0 flex-col gap-3 border-b border-line p-4">
            <div role="tablist" className="flex flex-wrap gap-1">
              {TABS.map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === tb.id}
                  onClick={() => setTab(tb.id)}
                  className={`min-h-9 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold tracking-wide uppercase transition ${
                    tab === tb.id ? 'border-accent bg-accent text-on-accent' : 'border-fg/15 bg-panel-2 text-fg/75 hover:bg-fg/10 hover:text-fg'
                  }`}
                >
                  {t(tb.key)}
                </button>
              ))}
            </div>
            <label className="relative">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('search')}
                className="h-10 w-full rounded-md border border-fg/15 bg-panel-2 pr-3 pl-9 text-sm outline-none focus:border-accent"
              />
            </label>
            {tab === 'lyrics' && (
              <div role="radiogroup" aria-label={t('songScopeLabel')} className="grid grid-cols-3 gap-1 rounded-md border border-fg/15 bg-panel-2 p-1">
                {SONG_SCOPES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={songScope === s.id}
                    onClick={() => setSongScope(s.id)}
                    className={`min-w-0 truncate rounded px-2 py-1.5 text-[11px] font-semibold transition ${
                      songScope === s.id ? 'bg-accent text-on-accent' : 'text-fg/75 hover:bg-fg/10 hover:text-fg'
                    }`}
                  >
                    {t(s.key)}
                  </button>
                ))}
              </div>
            )}
            {tab === 'bible' && (
              <label className="flex items-center gap-2 text-xs text-muted">
                <span className="eyebrow">{t('bible_translation')}</span>
                <select
                  value={bibleTranslation}
                  onChange={(e) => setBibleTranslation(e.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-md border border-fg/15 bg-panel-2 px-2 text-sm text-fg outline-none focus:border-accent"
                >
                  {translations.map((tr) => (
                    <option key={tr.id} value={tr.id}>{tr.name}</option>
                  ))}
                </select>
              </label>
            )}
            {tab === 'lectionary' && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <span className="eyebrow">{t('date')}</span>
                <input
                  type="date"
                  value={readingDate}
                  onChange={(e) => {
                    setReadingDate(e.target.value);
                    if (e.target.value) setUi({ lectionaryDate: e.target.value });
                  }}
                  className="h-9 rounded-md border border-fg/15 bg-panel-2 px-2 text-sm text-fg outline-none focus:border-accent"
                />
              </div>
            )}
          </div>

          {tab === 'lyrics' && (
            <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
              <label htmlFor="planner-song-category" className="eyebrow shrink-0">{t('songFilterLabel')}</label>
              <select
                id="planner-song-category"
                value={songFilter}
                onChange={(e) => (e.target.value ? setSongFilter(e.target.value) : showAllCategories())}
                className="h-9 min-w-0 flex-1 rounded-md border border-line-strong bg-surface-2 px-2 text-sm text-fg outline-none focus:border-accent"
              >
                <option value="">{t('songCategoryAll')}</option>
                {/* Only the categories for the scope tab chosen above (Holy Mass, Praise & Worship or All), plus the one in use. */}
                {songCategories
                  .filter((c) => c.name === songFilter || suggestedFor(songScope, c.name, songCategoryModes))
                  .map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
              </select>
              {songFilter && (
                <button
                  type="button"
                  onClick={showAllCategories}
                  aria-label={t('songCategoryClear')}
                  title={t('songCategoryClear')}
                  className="grid size-9 shrink-0 place-items-center rounded-md border border-line-strong bg-surface-2 text-muted transition hover:border-accent hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                >
                  <X size={14} aria-hidden />
                </button>
              )}
            </div>
          )}
          {tab === 'notes' && (
            // Read-only: every prayer, Mass flow text and announcement is written in the Liturgical Content Hub. This list reads the same notes
            // table and is read again on notes:changed, so an entry saved in any window shows here without a reload.
            <p role="note" className="flex items-start gap-2 border-b border-line px-3 py-2.5 text-[11px] leading-snug text-muted">
              <Info size={13} aria-hidden className="mt-px shrink-0 text-accent" />
              <span>
                {t('notesPopulate')}{' '}
                <button type="button" onClick={() => setUi({ view: 'notes' })} className="font-semibold text-accent underline-offset-2 hover:underline">
                  {t('notesOpenHub')}
                </button>
              </span>
            </p>
          )}
          {tab === 'mass_order' && (
            <div className="shrink-0 border-b border-line p-2">
              <button
                type="button"
                onClick={() => setEditingPart({ id: null })}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-accent/50 text-xs font-bold tracking-wide text-accent uppercase transition hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
              >
                <Plus size={14} aria-hidden /> {t('moNew')}
              </button>
            </div>
          )}
          {editingPart &&
            // Portalled, so no ancestor of the library panel can clip or contain the full-window dialog.
            createPortal(
              <HolyMassOrderEditor key={editingPart.id ?? 'new'} partId={editingPart.id} lang={lang} t={t} onClose={() => setEditingPart(null)} onNotice={(text) => setNotice(text)} />,
              document.body,
            )}
          <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {library.length === 0 && <li className="p-4 text-sm text-muted">{t('nothingHere')}</li>}
            {library.map((item) => {
              const hymnId = item.hymnId;
              const lyricsOpen = hymnId != null && openLyrics.includes(hymnId);
              // A song card has its own Add, which names where the song goes. Other rows keep the plain drag mark.
              const target = hymnId != null ? addTarget(item) : null;
              return (
              <li
                key={`${item.module}:${item.sourceId}`}
                draggable
                onDragStart={() => {
                  dragRef.current = { kind: 'library', item: { module: item.module, sourceId: item.sourceId, label: item.label } };
                }}
                onDragEnd={() => {
                  dragRef.current = null;
                  setDrop(null);
                }}
                onClick={() => pickFromLibrary(item)}
                className={`group flex cursor-grab flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2 transition ${lyricsOpen ? 'bg-fg/[0.06]' : 'hover:bg-fg/[0.06]'}`}
              >
                {item.kind ? (
                  <span className={`${TAG} ${noteTag(item.kind, t).tone}`}>{noteTag(item.kind, t).text}</span>
                ) : (
                  <span className={`${TAG} ${toneOf(item.module)}`}>{t(MODULE_KEY[item.module])}</span>
                )}
                {/* The title takes the room the actions leave and never less than 8rem: on a narrow panel the actions wrap below it. */}
                <div className="min-w-0 flex-[1_1_8rem]">
                  <div data-row-title className="line-clamp-2 break-words text-sm leading-snug font-semibold text-fg">{item.label}</div>
                  <div className="line-clamp-2 break-words text-[11px] text-muted">
                    {item.sub}
                    {item.module === 'mass_order' && !isCustomId(item.sourceId) && isCustomized(item.sourceId, lang, massOrderTexts) && (
                      <span className="ml-1.5 rounded bg-accent/15 px-1 text-[10px] font-semibold text-accent">{t('moCustomized')}</span>
                    )}
                  </div>
                  {item.categories && item.categories.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.categories.map((c) => (
                        <span
                          key={c}
                          className={`rounded-full border px-1.5 py-px text-[10px] font-semibold ${
                            c.toLowerCase() === songFilter.toLowerCase() ? 'border-accent/60 bg-accent/15 text-accent' : 'border-line-strong bg-surface-2 text-fg/80'
                          }`}
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div data-row-actions className="ml-auto flex shrink-0 items-center gap-1">
                {item.module === 'mass_order' && (
                  <button
                    type="button"
                    aria-label={t('moEdit', { part: item.label })}
                    title={t('moEdit', { part: item.label })}
                    onClick={(e) => {
                      // Editing never adds the part to the plan.
                      e.stopPropagation();
                      setEditingPart({ id: item.sourceId });
                    }}
                    className={`${LIB_ICON_BTN} border-fg/15 text-muted hover:border-accent hover:text-fg`}
                  >
                    <Pencil size={14} aria-hidden />
                  </button>
                )}
                {hymnId != null && (
                  <>
                    <button
                      type="button"
                      aria-expanded={lyricsOpen}
                      aria-label={`${lyricsOpen ? t('libHideLyrics') : t('libShowLyrics')}: ${item.label}`}
                      title={lyricsOpen ? t('libHideLyrics') : t('libShowLyrics')}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleLyrics(hymnId);
                      }}
                      className={`${LIB_ICON_BTN} ${lyricsOpen ? 'border-accent bg-accent/15 text-accent' : 'border-fg/15 text-muted hover:border-accent hover:text-fg'}`}
                    >
                      {lyricsOpen ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                    </button>
                    <button
                      type="button"
                      aria-label={`${t('libEditSong')}: ${item.label}`}
                      title={t('libEditSong')}
                      onClick={(e) => {
                        e.stopPropagation();
                        editSong(hymnId);
                      }}
                      className={`${LIB_ICON_BTN} border-fg/15 text-muted hover:border-accent hover:text-fg`}
                    >
                      <PenLine size={14} aria-hidden />
                    </button>
                  </>
                )}
                {target ? (
                  <button
                    type="button"
                    disabled={!target.add}
                    aria-label={`${target.label}: ${item.label}`}
                    title={target.label}
                    onClick={(e) => {
                      e.stopPropagation();
                      target.add?.();
                    }}
                    className={`${LIB_ICON_BTN} border-fg/15 text-muted opacity-60 group-hover:border-accent group-hover:text-accent group-hover:opacity-100 focus-visible:opacity-100 disabled:cursor-not-allowed disabled:opacity-30`}
                  >
                    <Plus size={14} aria-hidden />
                  </button>
                ) : (
                  <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-md border border-fg/15 text-muted opacity-60 transition group-hover:border-accent group-hover:text-accent group-hover:opacity-100">
                    <Plus size={14} />
                  </span>
                )}
                {LIVE_MODULES.includes(item.module) && (
                  <LiveButton
                    title={item.label}
                    labels={{ live: t('libLive'), hint: t('libLiveHint'), confirm: t('libLiveConfirm') }}
                    armed={live.armed === `${item.module}:${item.sourceId}`}
                    pending={live.pending === `${item.module}:${item.sourceId}`}
                    onPress={(immediate) => live.press(`${item.module}:${item.sourceId}`, immediate)}
                  />
                )}
                </div>
                {lyricsOpen && hymnId != null && target && (
                  <div className={`basis-full ${caseClass}`}>
                  <PlannerSongDrawer
                    hymnId={hymnId}
                    query={query}
                    revision={lyricsRevision}
                    t={t}
                    addLabel={target.label}
                    canAdd={Boolean(target.add)}
                    onAdd={() => target.add?.()}
                    onEdit={() => editSong(hymnId)}
                  />
                  </div>
                )}
              </li>
              );
            })}
          </ul>
          <p className="shrink-0 border-t border-line p-3 text-[11px] text-muted">{t('dragHintLeft')}</p>
        </section>

        {/* ── Right: the plan ── */}
        <section className="flex min-w-0 flex-col gap-4">
          <div className="sticky top-0 z-10 flex flex-col gap-2 rounded-[10px] border border-line bg-panel p-3 shadow-lg shadow-black/20">
            {/* One row at every width: when the panel is narrow, Back and Print show their icons only and the plan picker gives way. */}
            <div data-plan-toolbar className="@container/toolbar relative z-20 flex flex-nowrap items-center gap-1.5">
            <button
              type="button"
              onClick={showCalendar}
              title={t('backToCalendar')}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-accent/60 bg-accent/10 px-3 text-xs font-bold tracking-wide text-accent transition hover:bg-accent hover:text-on-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              <ArrowLeft size={14} aria-hidden /> <span className="@max-4xl/toolbar:sr-only">{t('backToCalendar')}</span>
            </button>
            <ListMusic size={16} aria-hidden className="shrink-0 text-accent @max-4xl/toolbar:hidden" />
            {plans.length > 0 ? (
              <select
                value={planId ?? ''}
                onChange={(e) => onPlanChange(Number(e.target.value))}
                aria-label={t('title')}
                className="h-10 w-0 min-w-0 flex-1 truncate rounded-md border border-fg/15 bg-panel-2 px-2 text-sm text-fg outline-none focus:border-accent"
              >
                {/* The open plan's day is left off the options of that day, so the title does not clip; other days keep their date. */}
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>{[p.liturgicalDate !== currentPlan?.liturgicalDate && formatIsoDay(p.liturgicalDate, region), timeAndLanguage(p), p.name].filter(Boolean).join(' · ')}</option>
                ))}
              </select>
            ) : (
              <span className="min-w-0 truncate text-sm text-muted">{t('noPlans')}</span>
            )}
            {currentPlan && (
              <div role="group" aria-label={t('massLanguage')} title={t('massLanguageTip', { bible: bibleOf(currentPlan.language) })} className="flex h-10 shrink-0 overflow-hidden rounded-md border border-fg/15 bg-panel-2">
                {MASS_LANGUAGES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => void changeLanguage(code)}
                    aria-pressed={currentPlan.language === code}
                    title={t(`lang_${code}`)}
                    className={`focus-inset min-w-11 px-2.5 @max-4xl/toolbar:min-w-8 @max-4xl/toolbar:px-1 text-xs font-extrabold tracking-wider transition ${currentPlan.language === code ? 'bg-accent text-on-accent' : 'text-fg/70 hover:bg-fg/10 hover:text-fg'}`}
                  >
                    {code}
                  </button>
                ))}
              </div>
            )}
            <div className="shrink-0 @max-4xl/toolbar:[&_button]:min-w-7 @max-4xl/toolbar:[&_button]:px-1">
              <TextCaseSwitch
                size="md"
                value={textCase}
                onChange={setTextCase}
                labels={{ group: t('textCase'), original: t('textCaseOriginal'), uppercase: t('textCaseUpper'), lowercase: t('textCaseLower') }}
              />
            </div>
            <PrintLineupButton onClick={() => setPrinting(true)} disabled={planId == null} />
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setTemplatesOpen((open) => !open)}
                disabled={planId == null}
                aria-expanded={templatesOpen}
                aria-haspopup="dialog"
                title={t('templates')}
                className="inline-flex h-10 items-center gap-1.5 rounded-md border border-fg/15 bg-panel-2 px-3 text-xs font-semibold tracking-wide uppercase text-fg/85 transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
              >
                <LayoutTemplate size={14} aria-hidden /> <span className="@max-4xl/toolbar:sr-only">{t('templates')}</span>
              </button>
              {templatesOpen && planId != null && (
                <MassTemplates t={t} lang={lang} items={items} onApply={applyTemplate} onError={setError} onNotice={setNotice} onClose={() => setTemplatesOpen(false)} />
              )}
            </div>
            {planId != null && (
              <button type="button" onClick={deletePlan} aria-label={t('deletePlan')} title={t('deletePlan')} className="ml-auto grid size-10 shrink-0 place-items-center rounded-md border border-fg/15 bg-panel-2 text-muted transition hover:border-danger/60 hover:text-danger">
                <Trash2 size={14} aria-hidden />
              </button>
            )}
            </div>
            {/* The day's Holy Masses: switch between them here, edit the open one's time and language, or add another time on the day. */}
            {currentPlan && (
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
                <div className="min-w-0 flex-1">
                <ScheduleSwitcher
                  t={t}
                  plans={dayPlans}
                  activeId={planId}
                  onPick={(id) => onPlanChange(id)}
                  onEdit={() => setScheduleForm('edit')}
                  onAdd={() => setScheduleForm('add')}
                />
                </div>
                <select
                  value={slotTitle === null ? 'follow' : slotTitle ? 'show' : 'hide'}
                  onChange={(e) => void changeSlotTitle(e.target.value === 'follow' ? null : e.target.value === 'show')}
                  aria-label={t('slotTitle')}
                  title={t('slotTitleTip')}
                  className="h-9 shrink-0 rounded-md border border-fg/15 bg-panel-2 px-2 text-xs font-semibold text-fg/85 outline-none focus:border-accent"
                >
                  <option value="follow">{t('slotTitleFollow')}</option>
                  <option value="show">{t('slotTitleShow')}</option>
                  <option value="hide">{t('slotTitleHide')}</option>
                </select>
              </div>
            )}
          </div>

          {currentPlan && cycle && (
            <p className="px-1 text-xs text-muted">{formatIsoDay(currentPlan.liturgicalDate, region)} · {t('planLine', { name: currentPlan.name, cycle, n: items.length })}</p>
          )}

          {planId == null ? (
            <p className="rounded-[10px] border-2 border-dashed border-fg/20 p-8 text-center text-sm text-muted">{t('createFirst')}</p>
          ) : (
            <div className={caseClass}>
            <HolyMassPlan
              t={t}
              lang={planLang}
              date={currentPlan ? readingsDateOf(currentPlan.liturgicalDate, items) : undefined}
              items={shown}
              omitGloria={currentPlan ? gloriaOmitted(readingsDateOf(currentPlan.liturgicalDate, items), currentPlan.name) : false}
              targetSlot={targetSlot}
              onTarget={targetSongSlot}
              onFill={fillSlot}
              onClear={emptySlot}
              onDropOnSlot={dropOnSlot}
              onDropInSection={dropAt}
              onStage={(index) => void stageRow(index)}
              onEdit={(index) => void previewEditedCard(items[index].module, () => stageRow(index))}
              activeIndex={activeIndex}
              dragRef={dragRef}
              drop={drop}
              setDrop={setDrop}
              renderAdditional={renderAdditional}
              onDisplay={setReadingDisplay}
            />
            </div>
          )}
          {currentPlan && (
            <div data-plan-load-bar className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-panel p-3">
              <span data-plan-load-label className="min-w-0 text-xs break-words text-muted">{[currentPlan.name, timeAndLanguage(currentPlan)].filter(Boolean).join(' · ')}</span>
              {/* The calendar's Go Live: loads the queue and opens the console, asking first when another Holy Mass is on screen. Nothing goes live here. */}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  openPlanInGoLive(currentPlan.id, () => confirmDialog(t('calGoLiveReplace', { name: currentPlan.name }))).catch(fail);
                }}
                className="ml-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-accent/60 bg-accent/10 px-4 text-xs font-bold tracking-wide text-accent uppercase transition hover:bg-accent hover:text-on-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                {t('loadServiceQueue')} <ArrowRight size={14} aria-hidden />
              </button>
            </div>
          )}
        </section>
      </div>
      {printing && currentPlan && (
        <PrintLineupDialog
          onClose={() => setPrinting(false)}
          // Exactly the plan as shown: its parts, filled slots in slot order and additional items in their order, with each song's key and intro chords when it has them.
          lineup={massPrintLineup(shown, {
            title: currentPlan.name,
            // The day, then the Holy Mass time and language when set: "Sunday, 6 December 2026 · 6:00 AM · English".
            subtitle: [formatIsoDay(currentPlan.liturgicalDate, region), scheduleText(t, currentPlan)].filter(Boolean).join(' · '),
            lang: planLang,
            songOf: (row) => (row.module === 'lyrics' ? hymnNow[Number(row.sourceId)] : null),
          })}
        />
      )}
      {scheduleForm && currentPlan &&
        createPortal(
          <ScheduleFormDialog
            key={`${scheduleForm}:${currentPlan.id}`}
            t={t}
            mode={scheduleForm}
            iso={currentPlan.liturgicalDate}
            dateLabel={formatIsoDay(currentPlan.liturgicalDate, region)}
            dayPlans={dayPlans}
            exceptId={currentPlan.id}
            onOpenExisting={(id) => {
              setScheduleForm(null);
              onPlanChange(id);
            }}
            initial={scheduleForm === 'edit' ? { massTime: currentPlan.massTime ?? '', massLanguage: currentPlan.massLanguage ?? '' } : EMPTY_SCHEDULE}
            initialName={currentPlan.name}
            onSave={async (schedule, name) => {
              if (scheduleForm === 'edit') return saveSchedule(schedule);
              await onAddSchedule(currentPlan.liturgicalDate, name, schedule);
              setScheduleForm(null);
            }}
            onClose={() => setScheduleForm(null)}
          />,
          document.body,
        )}
      {/* On document.body: the Planner's blurred panels would otherwise be the containing block of the form's fixed overlay. */}
      {editing &&
        createPortal(
          <AddSongModal key={editing.id} hymn={editing} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} onImported={() => setEditing(null)} />,
          document.body,
        )}
    </div>
  );
}
