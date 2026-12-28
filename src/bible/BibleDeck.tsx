import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Eraser, Minus, MonitorOff, PanelLeftClose, PanelLeftOpen, Plus, Scissors, Search, X } from 'lucide-react';
import { bridge } from '../live/bridge';
import { dispatch, useLive } from '../live/store';
import type { Frame, PassageMark, SlideLine } from '../../shared/live.js';
import { formatRuns, formatSourceId, parseCitation, resolveBookCode, runsOf } from '../../shared/bible-ref.js';
import { BACKGROUND_COLORS, parseTextStyle, sanitizeTextStyle, type TextStyle } from '../../shared/text-style.js';
import { ColorField, StyleToolbar } from '../announcements/StyleControls';
import { appendToPlan } from '../planner/plan-api';
import { BLOCKS, type LiturgicalBlock, type PlanItem, type PlanSummary } from '../planner/types';
import { usePlannerT } from '../planner/strings';
import { defaultPlanId, isBookAvailable, listedBooks, parsePlace, plansByDate, QUICK_PASSAGES, resolvePlace } from '../../shared/bible-screen.js';
import { translationForLang } from '../../shared/bible-default.js';
import { isInstalled, translationFooter } from '../../shared/bible-translations.js';
import { sortByLabel, translationLabel } from '../../shared/api-bible.js';
import { ApiBibleBar } from './ApiBibleBar';
import { scheduleLabel } from '../../shared/mass-schedule.js';
import { useUi } from '../state/ui';
import { scriptureSlides } from './projection';
import { AddNoteOverlayModal } from './AddNoteOverlayModal';
import { usePreviewSeat } from '../live/previewChannel';
import { useBibleT } from './strings';
import type { BibleBook, ChapterInfo, SearchHit, Testament, Translation, Verse } from './types';
import { confirmDialog } from '../components/AppDialog';

const api = bridge.bible;
/**
 * The verse list text size on the operator screen only, in pixels. It is a viewing comfort setting: it never changes the
 * projected text, which has its own size. Kept between the limits, and remembered on this machine.
 */
const OPERATOR_LIST_FONT_MIN = 14;
const OPERATOR_LIST_FONT_MAX = 24;
const OPERATOR_LIST_FONT_DEFAULT = 18;
const OPERATOR_LIST_FONT_KEY = 'apcc_bible_operator_font_size';

const clampOperatorListFont = (n: number) => Math.min(OPERATOR_LIST_FONT_MAX, Math.max(OPERATOR_LIST_FONT_MIN, Math.round(n)));

function loadOperatorListFontSize(): number {
  try {
    const saved = Number(localStorage.getItem(OPERATOR_LIST_FONT_KEY));
    return Number.isFinite(saved) && saved >= OPERATOR_LIST_FONT_MIN && saved <= OPERATOR_LIST_FONT_MAX ? Math.round(saved) : OPERATOR_LIST_FONT_DEFAULT;
  } catch {
    return OPERATOR_LIST_FONT_DEFAULT;
  }
}

function saveOperatorListFontSize(size: number) {
  try {
    localStorage.setItem(OPERATOR_LIST_FONT_KEY, String(size));
  } catch {
    /* storage unavailable: the size lasts for this session */
  }
}
const STYLE_KEY = 'apccmma.bible.style';
const PLACE_KEY = 'apccmma.bible.place';
/** Set only when the operator picks a translation; without it the Bible follows the app language. */
const TRANSLATION_KEY = 'apccmma.bible.translation';
const NAV_KEY = 'apccmma.bible.nav';

function readSaved(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSaved(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the choice lasts for this session */
  }
}

/** "6 Dec" for a plan this year, "6 Dec 2027" for another. */
const planDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(y === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

type Scope = 'all' | 'ot' | 'nt' | 'book';
type DeckFrame = Extract<Frame, { kind: 'deck' }>;
/** The verses on the projector. It keeps the book and chapter it was sent from, so browsing does not change it. */
interface Projection {
  translationId: string;
  bookNumber: number;
  bookName: string;
  chapter: number;
  verses: Verse[];
  /** Verse numbers that start a new slide, as set when the verses were sent. */
  breaks: number[];
}

/** A reference typed in the search box, waiting for its chapter to load before its verses are selected. */
interface PendingRange {
  key: string;
  from: number;
  to: number;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The text style, remembered on this machine only. A failed read or write keeps the default. */
function loadStyle(): TextStyle {
  try {
    return parseTextStyle(localStorage.getItem(STYLE_KEY)) ?? {};
  } catch {
    return {};
  }
}

function saveStyle(style: TextStyle) {
  try {
    localStorage.setItem(STYLE_KEY, JSON.stringify(style));
  } catch {
    /* storage unavailable: the style still applies for this session */
  }
}

/** LIVE is filled gold, as in the Announcements deck. */
function LiveBadge({ children }: { children: string }) {
  return (
    <span className="ml-2 inline-flex items-center rounded border border-ok/60 bg-ok/15 px-1.5 py-0.5 align-middle text-[10px] font-extrabold uppercase text-ok">
      {children}
    </span>
  );
}

/** Low-profile pill for every action. Primary actions take the gold gradient. */
const PILL =
  'flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-fg/15 bg-panel-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-fg/85 transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40';
/** Square icon-only control for the text-size buttons. Kept apart from PILL so no horizontal padding applies. */
const ICON =
  'grid size-9 shrink-0 place-items-center rounded-md border border-fg/15 bg-panel-2 text-fg/80 transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40';
/** The search button is the one solid accent button on the page. It has its own full set of classes: stacking it on PILL would leave two backgrounds and two text colours fighting, and the dark one wins. */
const SEARCH_BUTTON =
  'flex h-9 shrink-0 items-center gap-2 rounded-md border border-accent bg-accent px-5 text-[11px] font-extrabold uppercase tracking-wider text-on-accent transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40';
/** The dock's clear controls: icon only below 1280px, icon and label from there up. */
const CLEAR =
  'flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-md border border-fg/15 bg-panel-2 text-[11px] font-semibold uppercase tracking-wider text-fg/80 transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 xl:px-2.5';
/** The one green button: it puts the selection on the live screen. */
const GO_LIVE =
  'flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-ok bg-ok px-4 text-[11px] font-extrabold uppercase tracking-wider text-canvas shadow-md transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ok disabled:cursor-not-allowed disabled:opacity-40';
/** Inputs sit on dark glass so they stay legible over every theme. */
const FIELD = 'h-9 rounded-md border border-fg/15 bg-panel-2 px-3 text-xs text-fg outline-none transition focus:border-accent focus:ring-1 focus:ring-accent/40';
const GLASS = 'flex min-h-0 min-w-0 flex-col gap-3 rounded-[10px] border border-line bg-panel p-4';
/** A translation list in the reader header: its label sits above it, and it narrows before the title does. */
const PICKER = 'flex min-w-0 max-w-full flex-1 basis-44 flex-col gap-1 text-[10px] font-bold tracking-[0.12em] text-muted uppercase';
/** Small section labels above each column, the same as the dashboard. */
const LABEL = 'text-[11px] font-semibold tracking-wider text-fg/70 uppercase';
/** The small control that marks a manual slide break, placed at the top-right of a selected verse. */
const SPLIT =
  'absolute top-3 right-3 flex h-7 items-center gap-1 rounded-md border px-2.5 text-[10px] font-bold uppercase tracking-[0.12em] transition disabled:opacity-40';

/** Search hits wrap matched words in « and ». Splitting on them keeps the markup out of the snippet text. */
function Snippet({ text }: { text: string }) {
  return (
    <>
      {text.split(/[«»]/).map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded-sm bg-accent/30 px-0.5 text-accent">{part}</mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/** The options of a translation dropdown: the bundled and imported Bibles first, then the API.Bible ones the user switched on. */
function TranslationOptions({ translations, localLabel, apiLabel }: { translations: Translation[]; localLabel: string; apiLabel: string }) {
  const labelled = (tr: Translation) => ({ id: tr.id, label: tr.source === 'api-bible' ? translationLabel(tr.id, tr.name) : tr.name });
  const local = sortByLabel(translations.filter((tr) => tr.source !== 'api-bible').map(labelled));
  const api = sortByLabel(translations.filter((tr) => tr.source === 'api-bible').map(labelled));
  const option = (o: { id: string; label: string }) => <option key={o.id} value={o.id}>{o.label}</option>;
  if (api.length === 0) return <>{local.map(option)}</>;
  return (
    <>
      <optgroup label={localLabel}>{local.map(option)}</optgroup>
      <optgroup label={apiLabel}>{api.map(option)}</optgroup>
    </>
  );
}

export function BibleDeck() {
  const t = useBibleT();
  const pt = usePlannerT();
  const [translations, setTranslations] = useState<Translation[] | null>(null);
  const lang = useUi((s) => s.lang);
  const [pickedBible, setPickedBible] = useState(() => readSaved(TRANSLATION_KEY));
  const translationId =
    pickedBible && (!translations || translations.some((tr) => tr.id === pickedBible)) ? pickedBible : translationForLang(lang, translations ?? []);
  const [pickedCompare, setCompareId] = useState('');
  const compareId = pickedCompare === translationId ? '' : pickedCompare;
  const [books, setBooks] = useState<BibleBook[]>([]);
  /** The translation `books` belong to: a book list is only judged against the translation it was read for. */
  const [booksFor, setBooksFor] = useState('');
  /** Bumped to read the book list again, once a chapter answer shows the translation lacks a book the list still offers. */
  const [booksTick, setBooksTick] = useState(0);
  const booksRef = useRef<BibleBook[]>([]);
  booksRef.current = books;
  const [testament, setTestament] = useState<Testament>('OT');
  const [startPlace] = useState(() => parsePlace(readSaved(PLACE_KEY)));
  const [bookNumber, setBookNumber] = useState<number | null>(startPlace.bookNumber);
  const [bookFilter, setBookFilter] = useState('');
  const [chapters, setChapters] = useState<ChapterInfo[]>([]);
  const [chapter, setChapter] = useState<number | null>(startPlace.chapter);
  const [verses, setVerses] = useState<Verse[]>([]);
  /** The chapter the verses above belong to, so a pending reference is applied only to the right chapter. */
  const [loadedKey, setLoadedKey] = useState('');
  const [compareVerses, setCompareVerses] = useState<Verse[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  /** Verse numbers that start a new slide. Only selected verses after the first can be breaks. */
  const [breaks, setBreaks] = useState<number[]>([]);
  // What is on the projector, or null when nothing is projected.
  const [projection, setProjection] = useState<Projection | null>(null);
  // A single click on a live verse waits briefly, in case a second click makes it a double-click.
  const liveOffTimer = useRef<number | null>(null);
  // The slide sent to the projector, and the slide the floating preview shows while its passage is not on the projector.
  const [liveIndex, setLiveIndex] = useState(0);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [pendingRange, setPendingRange] = useState<PendingRange | null>(null);
  const [style, setStyle] = useState<TextStyle>(loadStyle);
  const [operatorListFontSize, setOperatorListFontSize] = useState(loadOperatorListFontSize);
  // Saved on every change, so the reading size is the same the next time the app opens.
  useEffect(() => saveOperatorListFontSize(operatorListFontSize), [operatorListFontSize]);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  // Counts word searches, so a slow answer never shows over a newer search or a passage opened since (it would bring back old hits).
  const searchSeq = useRef(0);
  const clearHits = () => {
    searchSeq.current += 1;
    setHits(null);
  };
  const [flash, setFlash] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Shown in place of the verses when an API.Bible chapter is neither cached nor reachable. */
  const [chapterNotice, setChapterNotice] = useState<string | null>(null);
  /** Bumped after a NABRE pack is imported, so the books, chapters and verses are read again. */
  const [packTick, setPackTick] = useState(0);
  const [importing, setImporting] = useState(false);
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [pickedPlan, setPlanId] = useState<number | null>(null);
  const queuePlanId = useLive((s) => s.state.queuePlanId);
  const planId = plans.some((p) => p.id === pickedPlan) ? pickedPlan : defaultPlanId(plans, localToday(), queuePlanId);
  const [block, setBlock] = useState<LiturgicalBlock>('word');
  const flashRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  /** The BOOKS and CHAPTERS columns can be folded away so a chosen chapter reads in the full width. */
  const [navOpen, setNavOpen] = useState(() => readSaved(NAV_KEY) !== 'closed');
  const toggleNav = () =>
    setNavOpen((open) => {
      try {
        localStorage.setItem(NAV_KEY, open ? 'closed' : 'open');
      } catch {
        /* the choice just is not remembered */
      }
      return !open;
    });

  useEffect(() => {
    api
      .getTranslations()
      .then(setTranslations)
      .catch((err) => setError(errorText(err)));
    bridge.plans
      .list()
      .then((list) => setPlans(plansByDate(list)))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let live = true;
    api
      .getBooks(translationId)
      .then((list) => {
        if (!live) return;
        setBooks(list);
        setBooksFor(translationId);
      })
      .catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [translationId, packTick, booksTick]);

  // A translation that lacks the open book (a New Testament only edition while on 2 Chronicles) moves the reader to its first book, with a calm note.
  useEffect(() => {
    if (booksFor !== translationId || bookNumber === null) return;
    const place = resolvePlace(books, bookNumber, chapter);
    if (!place?.moved) return;
    setTestament(place.testament as Testament);
    setBookNumber(place.bookNumber);
    setChapter(place.chapter);
    setVerses([]);
    setLoadedKey('');
    setChapterNotice(null);
    setSelected([]);
    setBreaks([]);
    setFlash(null);
    setPendingRange(null);
    clearHits();
    const name = translations?.find((tr) => tr.id === translationId)?.name ?? translationId;
    setNotice(t('switchedToBook', { translation: name, book: place.bookName ?? '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [books, booksFor, translationId, bookNumber, chapter]);

  useEffect(() => {
    if (bookNumber === null) {
      setChapters([]);
      return;
    }
    let live = true;
    api
      .getChapters(translationId, bookNumber)
      .then((list) => {
        if (live) setChapters(list);
      })
      .catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [translationId, bookNumber, packTick]);

  useEffect(() => {
    if (bookNumber === null || chapter === null) {
      setVerses([]);
      setLoadedKey('');
      return;
    }
    const key = `${translationId}:${bookNumber}:${chapter}`;
    let live = true;
    // Never leave the last chapter's verses under the new heading while this one loads, or if it fails.
    setVerses([]);
    setLoadedKey('');
    setChapterNotice(null);
    api
      .getVersesResult(translationId, bookNumber, chapter)
      .then((result) => {
        if (!live) return;
        if (result.ok) {
          setVerses(result.verses);
          setLoadedKey(key);
          return;
        }
        // A chapter the translation lacks, or an API.Bible one that is neither cached nor reachable, is not a failure of the app: say so in the reader, not as an alert.
        if (result.reason === 'FAILED') {
          setError(result.message);
          return;
        }
        setLoadedKey(key);
        setChapterNotice(result.reason === 'NOT_IN_TRANSLATION' ? t('notInTranslation') : result.message);
        // The book list may not know yet that this book is missing: read it again so the book is dimmed and the reader moves on.
        if (result.reason === 'NOT_IN_TRANSLATION' && isBookAvailable(booksRef.current.find((b) => b.number === bookNumber))) setBooksTick((n) => n + 1);
      })
      .catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [translationId, bookNumber, chapter, packTick]);

  useEffect(() => {
    if (!compareId || bookNumber === null || chapter === null) {
      setCompareVerses([]);
      return;
    }
    let live = true;
    setCompareVerses([]);
    api
      .getVersesResult(compareId, bookNumber, chapter)
      .then((result) => {
        if (!live) return;
        if (result.ok) setCompareVerses(result.verses);
        // The comparison Bible lacking this chapter just leaves its column empty.
        else if (result.reason === 'FAILED') setError(result.message);
      })
      .catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [compareId, bookNumber, chapter]);

  // The chapter on screen is remembered, and is where the reader opens next time.
  useEffect(() => {
    if (bookNumber !== null && chapter !== null) writeSaved(PLACE_KEY, JSON.stringify({ bookNumber, chapter }));
  }, [bookNumber, chapter]);

  // The Testament tab follows the book the reader opened on.
  const tabSynced = useRef(false);
  useEffect(() => {
    if (tabSynced.current || books.length === 0) return;
    tabSynced.current = true;
    const opened = books.find((b) => b.number === startPlace.bookNumber);
    if (opened) setTestament(opened.testament);
  }, [books, startPlace]);

  // A typed reference selects its verses once its chapter has loaded, so the old chapter's verses are never used.
  useEffect(() => {
    if (!pendingRange || pendingRange.key !== loadedKey) return;
    const numbers = verses.filter((v) => v.verse >= pendingRange.from && v.verse <= pendingRange.to).map((v) => v.verse);
    setSelected(numbers);
    setBreaks([]);
    setFlash(pendingRange.from);
    setPendingRange(null);
  }, [pendingRange, loadedKey, verses]);

  // After a search jump, bring the matched verse into view.
  useEffect(() => {
    flashRef.current?.scrollIntoView({ block: 'center' });
  }, [flash, verses]);

  /** Picks the operator's own nabre.json and imports it. The text stays on this computer. */
  const importNabre = async () => {
    setImporting(true);
    setError(null);
    try {
      const result = await api.importPack();
      if (result.canceled) return;
      setTranslations(await api.getTranslations());
      setPackTick((n) => n + 1);
      setNotice(t('nabreImported', { count: result.verses ?? 0 }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setImporting(false);
    }
  };

  /** Removes the imported NABRE text from this computer, after asking. NABRE stays listed with its import banner. */
  const removeNabre = async () => {
    if (!(await confirmDialog(t('nabreRemoveConfirm')))) return;
    setError(null);
    try {
      await api.removePack();
      setTranslations(await api.getTranslations());
      setPackTick((n) => n + 1);
      setNotice(t('nabreRemoved'));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const changeTranslation = (id: string) => {
    setPickedBible(id);
    setNotice(null);
    setChapterNotice(null);
    writeSaved(TRANSLATION_KEY, id);
    if (id === compareId) setCompareId('');
  };

  const chooseBook = (number: number) => {
    setBookNumber(number);
    setChapter(1);
    setSelected([]);
    setBreaks([]);
    setFlash(null);
    clearHits();
  };

  const chooseChapter = (n: number) => {
    setChapter(n);
    setSelected([]);
    setBreaks([]);
    setFlash(null);
  };

  /** One chapter back or forward. At the end of a book it carries on into the next or previous book. */
  const bookIndex = books.findIndex((b) => b.number === bookNumber);
  const chapterCount = (bookIndex >= 0 ? books[bookIndex].chapters : null) ?? chapters.length;
  const canStepBack = chapter !== null && bookIndex >= 0 && (chapter > 1 || books.slice(0, bookIndex).some(isBookAvailable));
  const canStepForward = chapter !== null && bookIndex >= 0 && (chapter < chapterCount || books.slice(bookIndex + 1).some(isBookAvailable));
  const stepChapter = (delta: 1 | -1) => {
    if (chapter === null || bookIndex < 0) return;
    const next = chapter + delta;
    if (next >= 1 && next <= chapterCount) {
      chooseChapter(next);
      return;
    }
    // A book the translation does not contain is stepped over.
    let at = bookIndex + delta;
    while (books[at] && !isBookAvailable(books[at])) at += delta;
    const neighbour = books[at];
    if (!neighbour) return;
    setTestament(neighbour.testament);
    setBookNumber(neighbour.number);
    setChapter(delta === 1 ? 1 : (neighbour.chapters ?? 1));
    setSelected([]);
    setBreaks([]);
    setFlash(null);
    clearHits();
  };

  // Pressing / from anywhere outside a field jumps to the search box; Ctrl+K and Ctrl+F do too. Also, while not typing and with no dialog open: / or Ctrl+K / Ctrl+F focus the search box,
  // the left and right arrows step the chapter, and Escape clears the verse selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const typing = Boolean((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]'));
      const focusSearch = (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'f'));
      if (focusSearch) {
        if (typing && e.key === '/') return;
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (hits !== null) return;
        const forward = e.key === 'ArrowRight';
        if (!(forward ? canStepForward : canStepBack)) return;
        e.preventDefault();
        stepChapter(forward ? 1 : -1);
      } else if (e.key === 'Escape' && selected.length > 0) {
        e.preventDefault();
        setSelected([]);
        setBreaks([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const scopeValue = (): string => {
    if (scope !== 'book') return scope;
    return bookNumber === null ? 'all' : String(bookNumber);
  };

  /** Moves the reader to a typed citation. The book is matched by its code, so abbreviations work in every translation. */
  const goToCitation = (citation: { book: string; chapter: number; from?: number; to?: number }) => {
    const code = resolveBookCode(citation.book);
    const book = books.find((b) => (code !== null && b.code === code) || b.name.toLowerCase() === citation.book.toLowerCase());
    if (!book) {
      setError(t('refNotFound', { ref: query.trim() }));
      return;
    }
    setError(null);
    clearHits();
    setTestament(book.testament);
    setBookNumber(book.number);
    setChapter(citation.chapter);
    setSelected([]);
    setBreaks([]);
    setFlash(null);
    if (citation.from !== undefined) {
      setPendingRange({
        key: `${translationId}:${book.number}:${citation.chapter}`,
        from: citation.from,
        to: citation.to ?? citation.from,
      });
    }
  };

  const runSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) {
      clearHits();
      return;
    }
    // A citation such as "John 3:16" or "Ps 23" goes to the passage. Anything else is searched for as words.
    const citation = parseCitation(q);
    if (citation) {
      goToCitation(citation);
      return;
    }
    const seq = ++searchSeq.current;
    try {
      const found = await api.search({ query: q, translationId, scope: scopeValue() });
      if (seq === searchSeq.current) setHits(found);
    } catch (err) {
      if (seq === searchSeq.current) setError(errorText(err));
    }
  };

  const quickJump = (
    <div role="group" aria-label={t('quickPassages')} className="flex min-w-0 flex-wrap items-center gap-1.5 short:gap-1">
      {QUICK_PASSAGES.map((passage) => {
        const book = books.find((b) => b.code === resolveBookCode(passage.book));
        const english = translations?.find((tr) => tr.id === translationId)?.language === 'en';
        return (
          <button
            key={passage.label}
            type="button"
            disabled={!book}
            onClick={() => goToCitation(passage)}
            className="h-7 rounded-full border border-fg/15 bg-panel-2 px-3 text-xs font-semibold text-fg/80 transition hover:border-accent/50 hover:text-accent disabled:opacity-40"
          >
            {english || !book ? passage.label : `${book.name} ${passage.chapter}`}
          </button>
        );
      })}
    </div>
  );

  const openHit = (hit: SearchHit) => {
    const hitTestament = books.find((b) => b.number === hit.bookNumber)?.testament;
    if (hitTestament) setTestament(hitTestament);
    setBookNumber(hit.bookNumber);
    setChapter(hit.chapter);
    setSelected([]);
    setBreaks([]);
    setFlash(hit.verse);
    clearHits();
  };

  const currentTranslation = translations?.find((tr) => tr.id === translationId);
  const bookName = books.find((b) => b.number === bookNumber)?.name ?? '';
  const chosen = verses.filter((v) => selected.includes(v.verse));
  const runs = runsOf(selected);
  const canUseSelection = chosen.length > 0 && chapter !== null && bookName !== '';
  // A break on the first selected verse would be an empty slide, so it is ignored. Breaks on unselected verses drop away.
  const activeBreaks = breaks.filter((n) => selected.includes(n) && n !== selected[0]);

  /** One plan item per contiguous run of selected verses, e.g. 16-17 and 19 become two items. */
  const selectionItems = (target: LiturgicalBlock): PlanItem[] =>
    runs.map((run) => {
      const range = formatRuns([run]);
      return {
        block: target,
        module: 'bible',
        sourceId: formatSourceId(translationId, bookName, chapter ?? 0, range),
        label: `${bookName} ${chapter}:${range} (${translationId})`,
      };
    });

  const live = useLive((s) => s.state.projector.live);
  const noteOverlay = useLive((s) => s.state.noteOverlay);

  /** The verses of the current chapter that the live frame shows, or none when it shows another passage. */
  const liveVerses = (() => {
    const mark: PassageMark | undefined = live.kind === 'deck' ? live.passage : undefined;
    if (!mark || mark.translationId !== translationId || mark.bookNumber !== bookNumber || mark.chapter !== chapter) return [];
    return mark.verses;
  })();

  /**
   * The slides for the verses on the projector, each with its citation. It is built from the projection as it
   * was sent, so browsing to another chapter does not change what is live.
   */
  const passageSlides = useMemo<DeckFrame | null>(() => {
    if (!projection) return null;
    return {
      kind: 'deck',
      title: '',
      index: 0,
      slides: scriptureSlides(projection.verses, { bookName: projection.bookName, chapter: projection.chapter }, t('pageLabel'), projection.breaks),
      passage: { translationId: projection.translationId, bookNumber: projection.bookNumber, chapter: projection.chapter, verses: projection.verses.map((v) => v.verse) },
      style: sanitizeTextStyle(style),
    };
    // `t` is rebuilt each render; the projection and the style are the inputs that change.
  }, [projection, style]);

  const slideCount = passageSlides?.slides.length ?? 0;
  const sentIndex = Math.min(liveIndex, Math.max(0, slideCount - 1));

  // What the floating preview shows: the selection in the open chapter, else what was last sent to the projector. A
  // chapter or translation still loading is not previewed with the old one's verses.
  const draft: Projection | null =
    canUseSelection && chapter !== null && bookNumber !== null && loadedKey === `${translationId}:${bookNumber}:${chapter}`
      ? { translationId, bookNumber, bookName, chapter, verses: chosen, breaks: activeBreaks }
      : null;
  const target = draft ?? projection;
  const targetKey = target
    ? [target.translationId, target.bookName, target.chapter, target.verses.map((v) => v.verse).join(), target.breaks.join()].join('|')
    : '';
  const targetSlides = useMemo(
    () => (target ? scriptureSlides(target.verses, { bookName: target.bookName, chapter: target.chapter }, t('pageLabel'), target.breaks) : []),
    // `target` is rebuilt each render; its key says when the slides change.
    [targetKey],
  );

  // On air means the projector holds these very slides, so a new selection or slide break offers GO LIVE again.
  const slidesText = (slides: SlideLine[][]) => slides.map((lines) => lines.map((line) => line.text).join('\n')).join('\f');
  const onAir =
    target !== null &&
    live.kind === 'deck' &&
    live.passage?.translationId === target.translationId &&
    live.passage.bookNumber === target.bookNumber &&
    live.passage.chapter === target.chapter &&
    slidesText(live.slides) === slidesText(targetSlides);
  const shownIndex = Math.min(onAir && live.kind === 'deck' ? live.index : previewIndex, Math.max(0, targetSlides.length - 1));

  /** Sends the previewed passage to the projector, starting at slide `index`. */
  const sendPreview = (index: number) => {
    if (!target) return;
    setProjection(target);
    setLiveIndex(index);
  };

  /** Previous and next in the preview. They move the projector too when it shows this passage. */
  const stepPreview = (index: number) => {
    setPreviewIndex(index);
    if (onAir) sendPreview(index);
  };

  /** Returns the live output to idle. The background is a separate layer, so it stays as it is. */
  const resetProjector = () => {
    dispatch({ type: 'projector/stage', frame: { kind: 'idle' } });
    dispatch({ type: 'projector/take' });
  };

  // Only what is projected, its style, or the slide shown goes live. Selecting a verse does not send it.
  useEffect(() => {
    if (!passageSlides) return;
    dispatch({ type: 'projector/stage', frame: { ...passageSlides, index: sentIndex } });
    dispatch({ type: 'projector/take' });
  }, [passageSlides, sentIndex]);

  // The passage being chosen (or last sent) shows in the floating PREVIEW panel, staged as the exact slides the projector would draw. Its Prev / Next
  // move this deck's slide, and its Send Live sends the same slides the dock's GO LIVE does.
  const reveal = usePreviewSeat('bible', {
    step: (delta) => stepPreview(Math.min(Math.max(shownIndex + delta, 0), Math.max(0, targetSlides.length - 1))),
    sendLive: () => sendPreview(shownIndex),
    owns: (f) => f.kind === 'deck' && f.passage !== undefined,
    style: () => (
      <>
        <StyleToolbar style={style} onChange={changeStyle} />
        <ColorField
          label={t('backgroundColor')}
          prefix={t('backgroundColor')}
          value={style.bgColor}
          presets={BACKGROUND_COLORS}
          onChange={(hex) => changeStyle({ bgColor: hex })}
          clearLabel={t('noColor')}
        />
      </>
    ),
  });
  useEffect(() => {
    // Once the slides are on the projector they are the live ones, and the panel mirrors them.
    if (!draft || onAir || targetSlides.length === 0) return;
    reveal({
      kind: 'deck',
      title: '',
      index: shownIndex,
      slides: targetSlides,
      passage: { translationId: draft.translationId, bookNumber: draft.bookNumber, chapter: draft.chapter, verses: draft.verses.map((v) => v.verse) },
      style: sanitizeTextStyle(style),
    });
    // `draft` is rebuilt each render; its key (inside targetKey) says when the slides change.
  }, [targetKey, shownIndex, onAir, style]);

  // ── Verse gestures. A key held while clicking chooses what the click does. ──
  // P and C are read from the keyboard, not the mouse event, so holding them is enough.
  const heldKeys = useRef(new Set<string>());
  // The verse the last plain click chose. Shift+click extends from it.
  const [anchor, setAnchor] = useState<number | null>(null);
  const [compareVerse, setCompareVerse] = useState<Verse | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);

  useEffect(() => {
    const typing = (e: KeyboardEvent) => Boolean((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]'));
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const key = e.key.toLowerCase();
      if (key === 'p' || key === 'c') heldKeys.current.add(key);
    };
    const up = (e: KeyboardEvent) => {
      heldKeys.current.delete(e.key.toLowerCase());
    };
    const clear = () => heldKeys.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
    };
  }, []);

  // A different chapter starts a new range, so the old anchor is dropped.
  useEffect(() => setAnchor(null), [translationId, bookNumber, chapter]);

  /**
   * Sends one verse to the projector. Only one verse is live at a time: it replaces whatever was there, and the
   * selection narrows to it, so the list shows what is on screen.
   */
  const projectVerse = (v: Verse) => {
    if (chapter === null || bookNumber === null) return;
    setProjection({ translationId, bookNumber, bookName, chapter, verses: [v], breaks: [] });
    setSelected([v.verse]);
    setBreaks([]);
    setLiveIndex(0);
    setPreviewIndex(0);
    setAnchor(v.verse);
  };

  /** GO LIVE: every selected verse goes to the projector at once, split at the operator's slide breaks. */
  const goLive = () => {
    if (!canUseSelection || chapter === null || bookNumber === null) return;
    setProjection({ translationId, bookNumber, bookName, chapter, verses: chosen, breaks: activeBreaks });
    setLiveIndex(0);
    setPreviewIndex(0);
  };

  /** Turns off the verse that is live, and takes it out of the selection. The list and the badge follow the projector. */
  const turnOffVerse = (n: number) => {
    setProjection(null);
    resetProjector();
    setSelected((current) => current.filter((x) => x !== n));
  };

  /** Takes the verse off the projector and back to idle. The background is a separate layer, so it stays. */
  const clearProjection = () => {
    setProjection(null);
    resetProjector();
  };

  /** Shift+click: selects every verse between the anchor and this one, added to the current selection. */
  const extendRange = (n: number) => {
    const from = Math.min(anchor ?? n, n);
    const to = Math.max(anchor ?? n, n);
    const range = verses.filter((v) => v.verse >= from && v.verse <= to).map((v) => v.verse);
    setSelected((current) => [...new Set([...current, ...range])].sort((a, b) => a - b));
  };

  /** Alt+click: saves the verse as a private operator note, ready to edit in the Liturgical Content Hub. */
  const noteVerse = async (v: Verse) => {
    if (chapter === null) return;
    setError(null);
    try {
      await bridge.notes.save({
        title: `${bookName} ${chapter}:${v.verse} (${translationId})`,
        category: 'Presider Note',
        body: v.text,
        display: 'operator',
        style: null,
      });
      setNotice('Saved as a private note. Open the Liturgical Content Hub to edit it.');
    } catch (err) {
      setError(errorText(err));
    }
  };

  /**
   * One click on a verse. The modifiers are checked in order: Shift extends a range, C compares, Alt adds a
   * note, and P or Ctrl projects. With no modifier the click toggles the verse in the selection.
   */
  const onVerseClick = (e: MouseEvent<HTMLButtonElement>, v: Verse) => {
    // A double click arrives as two clicks. The double-click handler does the work, so the second click is ignored.
    if (e.detail > 1) return;
    if (e.shiftKey) return extendRange(v.verse);
    const held = heldKeys.current;
    if (held.has('c')) return setCompareVerse(v);
    if (e.altKey) return void noteVerse(v);
    if (held.has('p') || e.ctrlKey) return projectVerse(v);
    // A single click on a verse that is live on its own turns its output off. Any other click only changes the list,
    // so deselecting one verse of a live passage never blanks the screen.
    if (liveVerses.length === 1 && liveVerses[0] === v.verse) {
      const n = v.verse;
      liveOffTimer.current = window.setTimeout(() => {
        liveOffTimer.current = null;
        turnOffVerse(n);
      }, 220);
      return;
    }
    setAnchor(v.verse);
    toggleVerse(v.verse);
  };

  const toggleVerse = (n: number) => {
    const next = selected.includes(n) ? selected.filter((v) => v !== n) : [...selected, n].sort((a, b) => a - b);
    setSelected(next);
    // A click only changes the list. GO LIVE, double-click, or P or Ctrl is what sends verses to the projector.
  };

  /** Selects every verse from `from` to `to`. Used by the quick selectors. */
  const selectRange = (from: number, to: number) => {
    const numbers = verses.filter((v) => v.verse >= from && v.verse <= to).map((v) => v.verse);
    setSelected(numbers);
    setBreaks([]);
  };

  // The range selectors show the bounds of the selection, and nothing when there is no selection.
  const rangeFrom = selected[0] ?? null;
  const rangeTo = selected[selected.length - 1] ?? null;

  /** Turns a slide break before a verse on or off. Breaks belong to the current selection only. */
  const toggleBreak = (n: number) => {
    setBreaks((current) => (current.includes(n) ? current.filter((v) => v !== n) : [...current, n]));
  };

  const changeStyle = (patch: TextStyle) => {
    const next = { ...style, ...patch };
    setStyle(next);
    saveStyle(sanitizeTextStyle(next) ?? {});
  };

  const handleClearSelection = () => {
    setSelected([]);
    setBreaks([]);
  };

  const sendToPlan = async () => {
    if (!canUseSelection || planId === null) return;
    setError(null);
    if (currentTranslation?.source === 'api-bible') {
      setNotice('Plans keep WEB, TGL, CEB or NABRE passages. Switch the translation to add this passage to a plan.');
      return;
    }
    try {
      await appendToPlan(planId, selectionItems(block));
      const name = plans.find((p) => p.id === planId)?.name ?? '';
      setNotice(t('addedToPlan', { name }));
    } catch (err) {
      setError(errorText(err));
    }
  };

  if (translations && translations.length === 0) {
    return (
      <div className="p-5">
        <div className={`${GLASS} p-8`}>
          <h1 className="font-serif text-4xl font-semibold text-accent">{t('title')}</h1>
          <p className="mt-2 max-w-xl text-muted">{t('missing')}</p>
        </div>
      </div>
    );
  }

  const chapterVerseNumbers = verses.map((v) => v.verse);

  return (
    <section aria-labelledby="bible-heading" className="relative flex min-h-0 flex-1 flex-col gap-3 p-5 pb-3">
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto short:gap-3">
      {/* Title and search share one header: the search is an embedded glass field, not a separate form. */}
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-5">
        <div>
          <h1 id="bible-heading" className="font-display text-4xl leading-tight font-extrabold tracking-tight text-fg xl:text-[44px] short:text-2xl">{t('title')}</h1>
          <p className="mt-1 text-sm text-fg/70 short:hidden">{t('subtitle')}</p>
        </div>

        <form
          onSubmit={runSearch}
          role="search"
          className="flex max-w-2xl min-w-[min(100%,34rem)] flex-1 items-center gap-2 rounded-[10px] border border-line bg-panel p-1.5 pl-3 transition focus-within:border-accent/50 focus-within:shadow-[0_0_20px_color-mix(in_oklab,var(--color-accent)_15%,transparent)]"
        >
          <Search size={15} className="shrink-0 text-muted" aria-hidden />
          <input
            ref={searchRef}
            title={t('searchTip')}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
          />
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as Scope)}
            aria-label={t('scope')}
            className="h-9 rounded-lg bg-transparent px-2 text-xs text-muted outline-none"
          >
            <option value="all">{t('scopeAll')}</option>
            <option value="ot">{t('scopeOt')}</option>
            <option value="nt">{t('scopeNt')}</option>
            <option value="book" disabled={bookNumber === null}>{t('scopeBook')}</option>
          </select>
          <button type="submit" className={SEARCH_BUTTON}>
            {t('search')}
          </button>
        </form>
      </header>

      {error && (
        <div role="alert" className="rounded-xl border border-danger/40 bg-fg/[0.03] px-4 py-2 text-sm text-danger">
          {error}
        </div>
      )}
      {notice && !error && (
        <div role="status" className="rounded-xl border border-fg/10 bg-fg/[0.03] px-4 py-2 text-sm text-muted">
          {notice}
        </div>
      )}

      {currentTranslation?.source === 'api-bible' && (
        <ApiBibleBar
          translation={currentTranslation}
          onChanged={async () => {
            setTranslations(await api.getTranslations());
            setPackTick((n) => n + 1);
          }}
        />
      )}

      {translations === null ? (
        <p className="text-sm text-muted">{t('loading')}</p>
      ) : (
        <>
          {/* The three columns fill the window height, so the verse list needs little scrolling. */}
          <div className={`grid shrink-0 gap-4 short:gap-3 max-xl:[&>*]:max-h-[28rem] xl:min-h-[16rem] xl:flex-1 xl:shrink-0 xl:basis-0 xl:grid-rows-[minmax(0,1fr)] ${navOpen ? 'xl:grid-cols-[12.5rem_7.5rem_minmax(0,1fr)] 2xl:grid-cols-[17rem_11rem_minmax(0,1fr)]' : 'xl:grid-cols-[minmax(0,1fr)]'}`}>
            {/* Column 1: books, with a segmented Old/New Testament control. */}
            <div className={`${GLASS} ${navOpen ? '' : 'hidden'}`}>
              <h2 className={LABEL}>{t('booksHeading')}</h2>
              <input
                type="search"
                value={bookFilter}
                onChange={(e) => setBookFilter(e.target.value)}
                placeholder={t('filterBooks')}
                aria-label={t('filterBooks')}
                className={`${FIELD} w-full shrink-0`}
              />
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-fg/[0.05] p-1">
                {(['OT', 'NT'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    disabled={books.length > 0 && !books.some((b) => b.testament === tab && isBookAvailable(b))}
                    title={books.length > 0 && !books.some((b) => b.testament === tab && isBookAvailable(b)) ? t('bookUnavailable') : undefined}
                    aria-pressed={!bookFilter.trim() && testament === tab}
                    onClick={() => {
                      setBookFilter('');
                      setTestament(tab);
                    }}
                    className={`h-9 rounded-lg text-xs font-bold uppercase transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      !bookFilter.trim() && testament === tab
                        ? 'bg-accent/15 text-accent shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-accent)_30%,transparent)]'
                        : 'text-muted hover:text-fg'
                    }`}
                  >
                    {tab === 'OT' ? t('oldTab') : t('newTab')}
                  </button>
                ))}
              </div>
              <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1 pb-4">
                {/* A filter looks through every book; without one the Testament tab chooses. */}
                {listedBooks(books, bookFilter, testament).map((b) => {
                    const active = b.number === bookNumber;
                    const there = isBookAvailable(b);
                    return (
                      <li key={b.number}>
                        <button
                          type="button"
                          disabled={!there}
                          title={there ? undefined : t('bookUnavailable')}
                          aria-current={active ? 'true' : undefined}
                          onClick={() => {
                            setTestament(b.testament);
                            chooseBook(b.number);
                          }}
                          className={`focus-inset flex w-full items-center gap-2 rounded-lg border-l-[3px] px-3 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent ${
                            active
                              ? 'border-accent bg-gradient-to-r from-accent/20 to-accent/5 font-semibold text-accent'
                              : 'border-transparent text-fg/80 hover:bg-fg/[0.06] hover:text-fg'
                          }`}
                        >
                          <span className="flex-1 truncate font-serif text-[15px]">{b.name}</span>
                          {bookFilter.trim() && (
                            <span className="shrink-0 rounded border border-line px-1 text-[9px] font-bold tracking-wider text-muted">{b.testament}</span>
                          )}
                          <span className="font-mono text-[11px] text-faint tabular-nums" title={t('chapterCount', { count: b.chapters ?? 0 })}>
                            {b.chapters ?? ''}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                {bookFilter.trim() && listedBooks(books, bookFilter, testament).length === 0 && <li className="px-3 py-2 text-sm text-muted">{t('noBooks')}</li>}
              </ul>
            </div>

            {/* Column 2: square chapter tiles. */}
            <div className={`${GLASS} ${navOpen ? '' : 'hidden'}`}>
              <h2 className={LABEL}>{t('chaptersHeading')}</h2>
              {bookNumber === null ? (
                <p className="text-sm text-muted">{t('chooseChapter')}</p>
              ) : (
                <div className="grid min-h-0 flex-1 grid-cols-4 content-start gap-2 overflow-y-auto pb-4 xl:grid-cols-3">
                  {chapters.map((c) => {
                    const active = c.chapter === chapter;
                    return (
                      <button
                        key={c.chapter}
                        type="button"
                        aria-pressed={active}
                        onClick={() => chooseChapter(c.chapter)}
                        className={`focus-inset flex aspect-square items-center justify-center rounded-lg border font-mono text-sm tabular-nums transition ${
                          active
                            ? 'border-accent bg-accent font-bold text-on-accent shadow-[0_0_15px_color-mix(in_oklab,var(--color-accent)_40%,transparent)]'
                            : 'border-line bg-fg/[0.02] text-fg/80 hover:border-accent/40 hover:bg-accent/10'
                        }`}
                      >
                        {c.chapter}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Column 3: the reader, or search results in the same place. */}
            <div className={`${GLASS} min-w-0`}>
              {/* One row at every width: the title and size buttons keep their size, and the two translation lists give up theirs. */}
              <div className="@container shrink-0 border-b border-line pb-3 short:pb-2">
                <div className="flex min-w-0 flex-wrap items-end gap-x-2 gap-y-2 @3xl:gap-x-3">
                  <div className="mr-auto flex min-w-0 shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleNav}
                      aria-pressed={navOpen}
                      aria-label={navOpen ? 'Hide books and chapters' : 'Show books and chapters'}
                      title={navOpen ? 'Hide books and chapters' : 'Show books and chapters'}
                      className={`${ICON} max-xl:hidden`}
                    >
                      {navOpen ? <PanelLeftClose size={16} aria-hidden /> : <PanelLeftOpen size={16} aria-hidden />}
                    </button>
                    {hits === null && chapter !== null && (
                      <button type="button" onClick={() => stepChapter(-1)} disabled={!canStepBack} aria-label={t('prevChapter')} title={t('prevChapter')} className={ICON}>
                        <ChevronLeft size={16} aria-hidden />
                      </button>
                    )}
                    <h2 className="shrink-0 text-lg font-bold tracking-tight whitespace-nowrap text-fg @3xl:text-2xl">
                      {hits !== null ? t('resultsHeading') : bookName && chapter !== null ? `${bookName} ${chapter}` : t('readerHeading')}
                    </h2>
                    {hits === null && chapter !== null && (
                      <button type="button" onClick={() => stepChapter(1)} disabled={!canStepForward} aria-label={t('nextChapter')} title={t('nextChapter')} className={ICON}>
                        <ChevronRight size={16} aria-hidden />
                      </button>
                    )}
                  </div>
                  <OperatorListFontStepper value={operatorListFontSize} onChange={setOperatorListFontSize} />
                  <label className={PICKER}>
                    <span className="truncate">{t('translation')}</span>
                    <select title={t('translation')} value={translationId} onChange={(e) => changeTranslation(e.target.value)} className={`${FIELD} w-full min-w-0 pr-8`}>
                      <TranslationOptions translations={translations ?? []} localLabel={t('groupLocal')} apiLabel={t('groupApiBible')} />
                    </select>
                  </label>
                  <label className={PICKER}>
                    <span className="truncate">{t('compare')}</span>
                    <select title={t('compare')} value={compareId} onChange={(e) => setCompareId(e.target.value)} className={`${FIELD} w-full min-w-0 pr-8`}>
                      <option value="">{t('compareNone')}</option>
                      <TranslationOptions translations={(translations ?? []).filter((tr) => tr.id !== translationId)} localLabel={t('groupLocal')} apiLabel={t('groupApiBible')} />
                    </select>
                  </label>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5">
              {quickJump}

              {/* Verse range: the books and chapters are in the columns, so this row only picks which verses. */}
              {hits === null && bookNumber !== null && chapter !== null && (
                <div role="group" aria-label={t('quickSelect')} className="flex flex-wrap items-center gap-2">
                  <span className={LABEL}>{t('verseFrom')}</span>
                  <select
                    aria-label={t('verseFrom')}
                    value={rangeFrom ?? ''}
                    disabled={verses.length === 0}
                    onChange={(e) => {
                      const from = Number(e.target.value);
                      selectRange(from, Math.max(from, rangeTo ?? from));
                    }}
                    className={FIELD}
                  >
                    <option value="" disabled>—</option>
                    {chapterVerseNumbers.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                  <span className={LABEL}>{t('verseTo')}</span>
                  <select
                    aria-label={t('verseTo')}
                    value={rangeTo ?? ''}
                    disabled={verses.length === 0}
                    onChange={(e) => {
                      const to = Number(e.target.value);
                      selectRange(Math.min(rangeFrom ?? to, to), to);
                    }}
                    className={FIELD}
                  >
                    <option value="" disabled>—</option>
                    {chapterVerseNumbers.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => selectRange(chapterVerseNumbers[0], chapterVerseNumbers[chapterVerseNumbers.length - 1])}
                    disabled={verses.length === 0}
                    className="h-7 rounded-full border border-fg/15 bg-panel-2 px-3 text-xs font-semibold whitespace-nowrap text-fg/80 transition hover:border-accent/50 hover:text-accent disabled:opacity-40"
                  >
                    {t('selectAll')}
                  </button>
                </div>
              )}
              </div>

              {hits !== null ? (
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm text-muted">{t('resultCount', { count: hits.length })}</p>
                    <button type="button" onClick={() => clearHits()} className={PILL}>
                      {t('backToReading')}
                    </button>
                  </div>
                  {hits.length === 0 ? (
                    <p className="text-sm text-muted">{t('noResults')}</p>
                  ) : (
                    <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-2 pb-4">
                      {hits.map((h) => (
                        <li key={`${h.bookNumber}:${h.chapter}:${h.verse}`}>
                          <button
                            type="button"
                            onClick={() => openHit(h)}
                            className="flex w-full flex-col gap-1 rounded-xl border border-fg/[0.04] bg-fg/[0.015] p-4 text-left transition hover:border-accent/20 hover:bg-fg/[0.03]"
                          >
                            <span className="font-mono text-xs font-bold tracking-wide text-accent uppercase">
                              {h.bookName} {h.chapter}:{h.verse}
                            </span>
                            <span className="font-serif text-[1.1em] leading-relaxed text-fg"><Snippet text={h.snippet} /></span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : currentTranslation && !isInstalled(currentTranslation) ? (
                <div role="status" className="flex flex-col items-start gap-3 rounded-xl border border-accent/30 bg-accent/[0.06] p-5">
                  <h3 className="font-serif text-lg font-semibold text-fg">{t('nabreTitle')}</h3>
                  <p className="max-w-xl text-sm leading-relaxed text-muted">{t('nabreBody')}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void importNabre()}
                      disabled={importing}
                      className="flex h-10 items-center rounded-md bg-accent px-4 text-xs font-bold uppercase text-on-accent hover:brightness-110 disabled:opacity-40"
                    >
                      {importing ? t('nabreImporting') : t('nabreImport')}
                    </button>
                    <button type="button" onClick={() => changeTranslation('WEB')} className={PILL}>
                      {t('nabreUseWeb')}
                    </button>
                  </div>
                </div>
              ) : bookNumber === null || chapter === null ? (
                <p className="text-sm text-muted">{t('chooseChapter')}</p>
              ) : verses.length === 0 && chapterNotice ? (
                <p role="status" className="rounded-xl border border-accent/30 bg-accent/[0.06] px-4 py-3 text-sm text-muted">{chapterNotice}</p>
              ) : verses.length === 0 ? (
                <p className="text-sm text-muted">{t('noVerses')}</p>
              ) : (
                <>
                <ShortcutHint />
                <ol title="Double-click or P+Click to project · C+Click to compare · Alt+Click to add note · Shift+Click to select multiple" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-2 pb-4" style={{ fontSize: `${operatorListFontSize}px`, lineHeight: '1.5' }}>
                  {verses.map((v) => {
                    const isSelected = selected.includes(v.verse);
                    const isFlash = flash === v.verse;
                    const isBreak = activeBreaks.includes(v.verse);
                    const isLive = liveVerses.includes(v.verse);
                    const other = compareVerses.find((c) => c.verse === v.verse);
                    return (
                      <li key={v.verse} className="relative">
                        <button
                          ref={isFlash ? flashRef : undefined}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={(e) => onVerseClick(e, v)}
                          onDoubleClick={() => {
                            if (liveOffTimer.current !== null) {
                              window.clearTimeout(liveOffTimer.current);
                              liveOffTimer.current = null;
                            }
                            projectVerse(v);
                          }}
                          className={`focus-inset flex w-full gap-3 rounded-lg border p-4 text-left transition-all duration-300 select-none ${
                            isSelected
                              ? 'border-accent bg-accent/[0.06] shadow-[0_0_20px_color-mix(in_oklab,var(--color-accent)_12%,transparent)]'
                              : 'border-fg/10 bg-fg/[0.03] hover:border-accent/30'
                          } ${isFlash ? 'ring-2 ring-accent/60' : ''} ${isLive ? 'border-ok/60 shadow-[0_0_18px_color-mix(in_oklab,var(--color-ok)_25%,transparent)]' : ''} ${isSelected && v.verse !== selected[0] ? 'pr-16' : ''}`}
                        >
                          <span className="w-7 shrink-0 pt-0.5 text-right font-mono text-sm font-bold text-accent tabular-nums">{v.verse}</span>
                          <span className="flex-1 font-serif leading-relaxed text-fg">
                            {v.text}
                            {liveVerses.includes(v.verse) && <LiveBadge>{t('live')}</LiveBadge>}
                            {other && (
                              <span className="mt-1 block border-l border-accent/20 pl-6 font-serif text-[0.85em] text-muted/80 italic">{other.text}</span>
                            )}
                          </span>
                        </button>
                        {/* A slide break can start at any selected verse except the first. It sits beside the verse, not inside its button. */}
                        {isSelected && v.verse !== selected[0] && (
                          <button
                            type="button"
                            onClick={() => toggleBreak(v.verse)}
                            aria-pressed={isBreak}
                            aria-label={t('splitHere')}
                            title={t('splitHere')}
                            className={`${SPLIT} ${
                              isBreak ? 'border-accent bg-accent text-on-accent' : 'border-fg/15 bg-panel-2 text-muted hover:border-accent/40 hover:text-accent'
                            }`}
                          >
                            <Scissors size={11} aria-hidden />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ol>
                </>
              )}

              <div className="mt-auto flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line pt-2 short:pt-1">
                <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-bold text-accent tabular-nums">
                  {t('selectedCount', { count: selected.length })}
                  {slideCount > 0 && <span className="text-muted"> · {t('slidesCount', { n: slideCount })}</span>}
                </span>
                {currentTranslation && (
                  <p className="min-w-0 flex-1 truncate text-[10px] text-faint" title={translationFooter(currentTranslation, t('license'))}>
                    {translationFooter(currentTranslation, t('license'))}
                  </p>
                )}
                {currentTranslation?.id === 'NABRE' && isInstalled(currentTranslation) && (
                  <button type="button" onClick={() => void removeNabre()} className="ml-auto shrink-0 text-[10px] font-bold uppercase text-muted hover:text-fg">
                    {t('nabreRemove')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {noteOpen && canUseSelection && (
            <AddNoteOverlayModal
              reference={`${bookName} ${chapter}:${formatRuns(runs)}`}
              verseText={chosen.map((v) => v.text).join(' ')}
              onClose={() => setNoteOpen(false)}
            />
          )}

          {compareVerse && chapter !== null && translations && bookNumber !== null && (
            <CompareVerseModal
              verse={compareVerse}
              bookNumber={bookNumber}
              bookName={bookName}
              chapter={chapter}
              translations={translations.filter(isInstalled)}
              onClose={() => setCompareVerse(null)}
            />
          )}

        </>
      )}
      </div>

      {/* The action dock: one row below the scrolling area, so it never covers a book, a verse or the licence line. */}
      {translations !== null && hits === null && (
        <footer className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-[10px] border border-line bg-panel px-3 py-2 shadow-lg shadow-black/20 short:py-1.5">
          {/* What is selected, and the controls that change the selection or the screen. */}
          <div role="group" aria-label={t('selectionGroup')} className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={handleClearSelection} disabled={!selected.length} aria-label={t('clearSelection')} title={t('clearSelection')} className={CLEAR}>
              <X size={14} aria-hidden />
              <span className="hidden xl:inline">{t('clearShort')}</span>
            </button>
            <button type="button" onClick={() => setBreaks([])} disabled={activeBreaks.length === 0} aria-label={t('clearBreaks')} title={t('clearBreaks')} className={CLEAR}>
              <Scissors size={14} aria-hidden />
              <span className="hidden xl:inline">{t('breaksShort')}</span>
            </button>
            <button type="button" onClick={clearProjection} disabled={!projection} aria-label={t('clearProjector')} title={t('clearProjector')} className={CLEAR}>
              <MonitorOff size={14} aria-hidden />
              <span className="hidden xl:inline">{t('screenShort')}</span>
            </button>
          </div>

          {/* Where the selection goes: a plan, or a note on the screen. */}
          <div role="group" aria-label={t('sendGroup')} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <label className="flex shrink-0 items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
              <span className="sr-only 2xl:not-sr-only">{t('blockLabel')}</span>
              <select title={t('blockLabel')} value={block} onChange={(e) => setBlock(e.target.value as LiturgicalBlock)} className={`${FIELD} w-28 min-w-0 max-w-full 2xl:w-48`}>
                {BLOCKS.map((b) => (
                  <option key={b.id} value={b.id}>{pt(b.titleKey)}</option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-[1_1_9rem] items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
              <span className="sr-only 2xl:not-sr-only">{t('planLabel')}</span>
              <select
                value={planId ?? ''}
                onChange={(e) => setPlanId(Number(e.target.value))}
                disabled={plans.length === 0}
                className={`${FIELD} min-w-0 max-w-[30rem] flex-1`}
              >
                {plans.length === 0 && <option value="">{t('noPlanYet')}</option>}
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>{[planDay(p.liturgicalDate), scheduleLabel(p, { short: true }), p.name].filter(Boolean).join(' · ')}</option>
                ))}
              </select>
            </label>
            <button type="button" onClick={sendToPlan} disabled={!canUseSelection || planId === null} className={PILL}>
              {t('addToPlan')}
            </button>
            <button type="button" onClick={goLive} disabled={!canUseSelection} className={GO_LIVE}>
              {t('goLive')}
            </button>
            <button type="button" onClick={() => setNoteOpen(true)} disabled={!canUseSelection} className={PILL}>
              Add note overlay
            </button>
            {noteOverlay && (
              <button type="button" onClick={() => dispatch({ type: 'noteOverlay/clear' })} aria-label="Clear note overlay" title="Clear note overlay" className={ICON}>
                <Eraser size={14} aria-hidden />
              </button>
            )}
          </div>
        </footer>
      )}
    </section>
  );
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded border border-fg/20 bg-fg/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-fg/90 shadow-sm">{children}</kbd>
  );
}

/** The gestures for verse rows, shown above the list so the operator can find them. */
function ShortcutHint() {
  const items: ReactNode[] = [
    'Double-click to project',
    <><Kbd>P</Kbd> +Click to project</>,
    <><Kbd>C</Kbd> +Click to compare</>,
    <><Kbd>Alt</Kbd> +Click to add note</>,
    'Shift+click to select multiple',
  ];
  return (
    <div role="note" className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg/80 short:hidden">
      <span aria-hidden className="text-muted">ⓘ</span>
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden className="text-faint">•</span>}
          {item}
        </span>
      ))}
    </div>
  );
}

/** Side-by-side text of one verse in every installed translation. Opened by C+click. */
function CompareVerseModal({ verse, bookNumber, bookName, chapter, translations, onClose }: {
  verse: Verse;
  bookNumber: number;
  bookName: string;
  chapter: number;
  translations: Translation[];
  onClose: () => void;
}) {
  const [rows, setRows] = useState<{ translation: Translation; text: string | null }[] | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all(
      translations.map((translation) =>
        api
          .getVersesResult(translation.id, bookNumber, chapter)
          .then((result) => ({ translation, text: result.ok ? (result.verses.find((v) => v.verse === verse.verse)?.text ?? null) : null }))
          .catch(() => ({ translation, text: null })),
      ),
    ).then((result) => {
      if (live) setRows(result);
    });
    return () => {
      live = false;
    };
  }, [translations, bookNumber, chapter, verse.verse]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={`${bookName} ${chapter}:${verse.verse}`} className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 pt-title-bar" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="flex w-full max-w-2xl flex-col gap-4 rounded-xl border border-fg/20 bg-surface p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-2xl text-accent">{bookName} {chapter}:{verse.verse}</h2>
          <button type="button" onClick={onClose} className="rounded-md border border-fg/20 px-3 py-1 text-xs font-bold uppercase text-fg/80 hover:text-fg">Close</button>
        </div>
        {rows === null ? (
          <p className="text-sm text-muted">Loading translations…</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {rows.map(({ translation, text }) => (
              <li key={translation.id} className="rounded-lg border border-line bg-panel-2 p-3">
                <div className="mb-1 text-[11px] font-bold tracking-widest text-muted uppercase">{translation.name}</div>
                <p className="font-serif text-base leading-relaxed text-fg">{text ?? 'Not in this translation.'}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * The verse size control: minus, the size in pixels (typed or stepped), and plus. Stepping moves one pixel.
 * Typed values are kept only when they are within 14 to 24, and the box returns to the size in use on leaving it.
 */
function OperatorListFontStepper({ value, onChange }: { value: number; onChange: (px: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const step = (delta: number) => onChange(clampOperatorListFont(value + delta));

  return (
    <div role="group" aria-label="Verse text size" className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={() => step(-1)}
        disabled={value <= OPERATOR_LIST_FONT_MIN}
        aria-label="Smaller verse text"
        title="Smaller verse text"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-fg/15 bg-panel-2 text-fg/80 transition-colors hover:border-accent/50 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Minus size={14} aria-hidden />
      </button>

      <div className="relative">
        <input
          type="text"
          inputMode="numeric"
          value={draft}
          onChange={(e) => {
            // Digits only, at most two of them. Only a value within the limits is applied.
            const text = e.target.value.replace(/\D/g, '').slice(0, 2);
            setDraft(text);
            const n = Number(text);
            if (text !== '' && n >= OPERATOR_LIST_FONT_MIN && n <= OPERATOR_LIST_FONT_MAX) onChange(n);
          }}
          onBlur={() => setDraft(String(value))}
          onKeyDown={(e) => {
            // Typing a size must not trigger the app's shortcuts or the verse navigation keys.
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          aria-label="Verse text size in pixels"
          className="h-9 w-14 rounded-lg border border-fg/15 bg-panel-2 pr-4 text-center text-sm font-semibold text-accent focus:border-accent focus:outline-none"
        />
        <span aria-hidden className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-faint">px</span>
      </div>

      <button
        type="button"
        onClick={() => step(1)}
        disabled={value >= OPERATOR_LIST_FONT_MAX}
        aria-label="Larger verse text"
        title="Larger verse text"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-fg/15 bg-panel-2 text-fg/80 transition-colors hover:border-accent/50 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus size={14} aria-hidden />
      </button>
    </div>
  );
}
