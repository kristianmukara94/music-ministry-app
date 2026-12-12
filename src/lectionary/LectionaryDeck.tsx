import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Eraser, Loader2, Play, Plus, Save, Scissors, Sparkles, Trash2, Zap } from 'lucide-react';
import { bridge } from '../live/bridge';
import { usePreviewSeat } from '../live/previewChannel';
import { dispatch, useLive } from '../live/store';
import { runOnAir } from '../golive/onAir';
import type { Frame, LowerThird } from '../../shared/live.js';
import { setUi, useUi } from '../state/ui';
import { formatIsoDay, formatIsoWeekday } from '../state/region';
import { useRegion } from '../state/useRegion';
import { useAnnT } from '../announcements/strings';
import { SlidePreview } from '../announcements/TextSlideModal';
import { ColorField, StyleToolbar } from '../announcements/StyleControls';
import { BACKGROUND_COLORS, sanitizeTextStyle } from '../../shared/text-style.js';
import type { TextStyle } from '../../shared/text-style';
import { fontCss } from '../../shared/text-style.js';
import { autoPaginateText, BREAK, withFitter } from '../announcements/paginate';
import { cbcpAutoOutcome, cbcpSourceBadge } from '../../shared/cbcp-readings.js';
import { SLOT_KEY, useLectT, type LectT } from './strings';
import { READING_TYPES, type LectionaryDay, type ReadingType } from './types';
import { lectionarySlides, readingKey, RESPONSE_HEIGHT_SHARE, useSlideFontReady } from './pages';
import { hasResponse } from '../../shared/daily-readings.js';
import { REFRAIN_MODES, refrainLine, responseFrame } from '../../shared/psalm-slides.js';
import { readingLanguage } from '../../shared/reading-language.js';
import { setRefrainMode, useRefrainMode } from './refrainMode';
import { expandReference, stripResponseMark } from '../../shared/reading-display.js';
import { translationForLang } from '../../shared/bible-default.js';
import { stripVerseNumbers } from '../../shared/bible-draft.js';
import { lectT } from '../../shared/lectionary-i18n.js';
import { citationFor, notifyLectionaryChanged, ordoDay, resolveDrafts } from '../services/lectionaryService';
import { ApplyAllReadings, FullReadings } from './FullReadings';
import { fromScripture, resolveCitationToText, type ResolvedScripture } from '../services/citationResolver';
import { getTranslations } from '../services/bibleService';
import type { Translation } from '../bible/types';
import { confirmDialog } from '../components/AppDialog';

const api = bridge.lectionary;
const PSALM: ReadingType = 'Responsorial Psalm';
const DATE_LOCALE = { en: 'en-PH', tl: 'fil-PH', ceb: 'en-PH' } as const;
const LANGUAGE_NAME = { en: 'English', tl: 'Tagalog', ceb: 'Cebuano' } as const;

/**
 * The citation the editor opens with. One filled in for the operator (the Ordo's, saved or not) names its book in full; one they typed
 * stays as typed.
 */
const editorCitation = (day: LectionaryDay, type: ReadingType) => {
  const cite = citationFor(day, type);
  const typed = day.readings.find((r) => r.readingType === type)?.citation.trim();
  const fromOrdo = ordoDay(day.date).citations[type as keyof ReturnType<typeof ordoDay>['citations']];
  return !typed || typed === fromOrdo ? expandReference(cite) : cite;
};
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Local calendar date as YYYY-MM-DD. */
const isoOf = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const parseIso = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (iso: string, n: number) => {
  const d = parseIso(iso);
  return isoOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
/** Today if it is a Sunday, otherwise the coming Sunday: the reading set the operator usually prepares. */
const upcomingSunday = () => {
  const today = new Date();
  return isoOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + ((7 - today.getDay()) % 7)));
};

// The same surfaces as the dashboard: cards on the panel colour, hairline borders, dark ghost buttons, an accent focus ring.
const CARD = 'rounded-[10px] border border-line bg-panel';
const LABEL = 'text-[11px] font-semibold tracking-wider text-muted uppercase';
const input =
  'h-10 w-full rounded-lg border border-fg/15 bg-panel-2 px-3 text-sm text-fg outline-none placeholder:text-faint focus:border-accent focus:ring-1 focus:ring-accent/40';
const button =
  'flex h-9 items-center gap-2 rounded-md border border-fg/15 bg-panel-2 px-3 text-xs font-semibold tracking-wide text-fg/85 uppercase transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40';

export function LectionaryDeck() {
  const t = useLectT();
  const tAnn = useAnnT();
  const lang = useUi((s) => s.lang);
  // The date the Mass planner last opened a plan for, so switching here shows that plan's readings without searching again.
  const [date, setDate] = useState(() => useUi.getState().lectionaryDate ?? upcomingSunday());
  const sharedDate = useUi((s) => s.lectionaryDate);
  const [day, setDay] = useState<LectionaryDay | null>(null);
  const [dayLabel, setDayLabel] = useState('');
  const [slot, setSlot] = useState<ReadingType>('First Reading');
  const [citation, setCitation] = useState('');
  const [response, setResponse] = useState('');
  const [master, setMaster] = useState('');
  const [dirty, setDirty] = useState(false);
  // How this reading is set on the projector. Saved with the reading and used for every page of it.
  const [readingStyle, setReadingStyle] = useState<TextStyle>({});
  const checked = sanitizeTextStyle(readingStyle);
  const [pageIndex, setPageIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const editorCard = useRef<HTMLElement>(null);
  const responseField = useRef<HTMLInputElement>(null);
  // A card's Edit asks for the editor: scrolled to and focused once the chosen part is on screen.
  const [editRequest, setEditRequest] = useState<{ response: boolean } | null>(null);
  // The offline Bible the readings are fetched from: the app language's installed one, until the operator picks another.
  const [pickedBible, setTranslationId] = useState<string | null>(null);
  const [translations, setTranslations] = useState<Translation[]>([]);
  const translationId = pickedBible ?? translationForLang(lang, translations);
  const nameOf = (id: string) => translations.find((tr) => tr.id === id)?.name ?? id;
  // Bible text for each part that has a citation but no saved text, fetched again on every date. Nothing is saved until the operator saves.
  const [drafts, setDrafts] = useState<Partial<Record<ReadingType, ResolvedScripture>>>({});
  const [resolving, setResolving] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [fetchingCbcp, setFetchingCbcp] = useState(false);
  /** Where the readings on screen came from after the last Sync CBCP: fetched now, kept offline, or neither (the local fallback). */
  const [cbcpSource, setCbcpSource] = useState<'live' | 'cached' | 'fallback' | null>(null);
  // The translation the editor's text was fetched from, while it is not saved. Save stays on for it, but moving away does not ask.
  const [bibleSource, setBibleSource] = useState<string | null>(null);
  const editorKey = useRef('');
  editorKey.current = `${date}|${slot}`;

  const isPsalm = slot === PSALM;
  // The psalm and the Prayer of the Faithful have a congregation response, pinned above a slide per stanza or intention.
  const withResponse = hasResponse(slot);
  const isPrayers = slot === 'Prayer of the Faithful';
  const refrain = useRefrainMode();
  const fontReady = useSlideFontReady();
  // `pages` are the slides the Holy Mass shows when it plays this reading from a plan; `slides` is what is stepped through and counted.
  const { pages, slides } = useMemo(() => lectionarySlides(slot, master, response, refrain), [slot, master, response, refrain, fontReady]);
  const current = Math.min(pageIndex, Math.max(slides.length - 1, 0));
  const fail = (err: unknown) => setError(errorText(err));

  // This reading on the projector: the frame on air, or the one waiting behind a blackout, when it carries this date and slot's key. It got
  // there from this deck or from the Holy Mass queue.
  const key = readingKey(date, slot);
  const onScreen = useLive((s) => (s.state.projector.live.kind === 'blackout' ? s.state.projector.beforeBlackout : s.state.projector.live));
  const liveFrame = onScreen && (onScreen.kind === 'deck' || onScreen.kind === 'psalm') && onScreen.key === key ? onScreen : null;
  // The Holy Mass queue's current row is this reading, so taking it live keeps the Holy Mass on air rather than ending it.
  const queueOnIt = useLive((s) => {
    const row = s.state.queue[s.state.queueCursor];
    return row?.module === 'lectionary' && row.sourceId === `${date}|${slot}`;
  });
  // The Holy Mass or Praise & Worship has the screen with something else, so Take Live asks for a second press before replacing it.
  const runHasScreen = useLive((s) => runOnAir(s.state, 'mass') || runOnAir(s.state, 'pw'));
  const needsConfirm = runHasScreen && !liveFrame && !queueOnIt;
  const canTakeLive = pages.length > 0 && master.trim() !== '' && (!withResponse || response.trim() !== '');

  const reloadDay = () => api.getDay(date).then(setDay).catch(fail);

  // A Service Queue request to open one reading: show its date and slot. The loaders below fill the editor.
  useEffect(() => {
    const pending = useUi.getState().pendingFocus;
    if (pending?.kind !== 'reading') return;
    setUi({ pendingFocus: null });
    setDate(pending.date);
    setSlot(pending.readingType as ReadingType);
  }, []);

  // A plan opened in the Mass planner moves the Lectionary to its date, unless typed text would be lost.
  useEffect(() => {
    if (sharedDate && sharedDate !== date && !dirty) setDate(sharedDate);
  }, [sharedDate]);

  // Date change: load the day's slots and its label, and tell the planner which date is shown.
  useEffect(() => {
    getTranslations().then(setTranslations).catch(() => setTranslations([]));
  }, []);

  // A date with no label saved takes the liturgical day's name from the built-in Ordo.
  useEffect(() => {
    setNotice(null);
    setDrafts({});
    setUi({ lectionaryDate: date });
    // Moving through dates quickly: an earlier date's answer arriving last must not replace the day now shown.
    let live = true;
    api.getDay(date).then((loaded) => {
      if (!live) return;
      setDay(loaded);
      setDayLabel(loaded.seasonInfo || ordoDay(date).name);
    }).catch((err) => live && fail(err));
    return () => {
      live = false;
    };
  }, [date]);

  // Automatic CBCP sync: a date the CBCP's readings are not saved for is fetched (or read from the offline cache) and applied by itself,
  // with the week after it cached. The Sync CBCP button stays as the manual refresh.
  useEffect(() => {
    let live = true;
    api.ensureCbcp(date, 7).then((results) => {
      if (!live) return;
      const { changed, badge } = cbcpAutoOutcome(results);
      setCbcpSource(badge);
      if (changed) {
        reloadDay();
        notifyLectionaryChanged();
      }
    }).catch(() => live && setCbcpSource('fallback'));
    return () => {
      live = false;
    };
  }, [date]);

  // A loaded day (or another translation): fetch the text of every scripture part with nothing saved, from the offline Bible, by its saved
  // citation or the built-in Ordo's.
  useEffect(() => {
    if (!day || day.date !== date) return;
    let live = true;
    setResolving(true);
    resolveDrafts(day, translationId)
      .then((next) => live && setDrafts(next))
      .catch(() => live && setDrafts({}))
      .finally(() => live && setResolving(false));
    return () => {
      live = false;
    };
  }, [day, translationId]);

  // Slot change (or a reload after saving): fill the editor from the stored row, or from the Bible when no text is saved. The citation is
  // the saved one, or the built-in Ordo's for the day.
  // Bible text that arrives later fills it too, unless the operator has started typing.
  const loadedFor = useRef<{ day: LectionaryDay | null; slot: ReadingType } | null>(null);
  useEffect(() => {
    const fresh = loadedFor.current?.day !== day || loadedFor.current?.slot !== slot;
    loadedFor.current = { day, slot };
    if (!fresh && dirty) return;
    const row = day?.readings.find((r) => r.readingType === slot);
    const draft = row?.rawText ? undefined : drafts[slot];
    if (fresh) {
      setCitation(day ? editorCitation(day, slot) : '');
      setResponse(row?.congregationResponse ?? '');
      setReadingStyle(row?.style ?? {});
      setDirty(false);
      setPageIndex(0);
    }
    setMaster(row?.rawText || draft?.text || '');
    setBibleSource(draft ? draft.translationId : null);
  }, [day, slot, drafts]);

  /** Guards against silently discarding typed text when moving to another date or slot. */
  const confirmDiscard = async () => !dirty || (await confirmDialog(t('discardConfirm')));
  const changeDate = async (next: string) => {
    if (await confirmDiscard()) setDate(next);
  };
  const changeSlot = async (next: ReadingType): Promise<boolean> => {
    if (next === slot) return true;
    if (!(await confirmDiscard())) return false;
    setSlot(next);
    return true;
  };
  /** A card's Edit: shows its part in the editor, then focuses the response where one is still missing, else the text. */
  const editFromCard = async (type: ReadingType) => {
    if (!(await changeSlot(type))) return;
    const current = type === slot ? response : day?.readings.find((r) => r.readingType === type)?.congregationResponse;
    setEditRequest({ response: hasResponse(type) && !current?.trim() });
  };
  useEffect(() => {
    if (!editRequest) return;
    editorCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // preventScroll, or focusing would cut the smooth scroll short.
    (editRequest.response ? responseField : editor).current?.focus({ preventScroll: true });
  }, [editRequest]);

  const edit = (apply: () => void) => {
    apply();
    setDirty(true);
    setNotice(null);
  };

  const autoPaginate = () => {
    if (!master.trim()) return;
    // The psalm verses and the intentions sit below the pinned response, so they get less height.
    // Readings and psalms are set in serif on the projector, so they are measured in serif too.
    edit(() => setMaster(withFitter((fits) => autoPaginateText(master, fits), withResponse ? RESPONSE_HEIGHT_SHARE : 0.8, 'serif')));
  };

  /** Sync CBCP: saves this date's readings from cbcp.ph (NABRE) into the empty slots and caches the next six days for offline use. */
  const fetchFromCbcp = async () => {
    setError(null);
    setNotice(null);
    setFetchingCbcp(true);
    try {
      const results = await api.syncCbcp(date, 7);
      await reloadDay();
      const first = results[0];
      setCbcpSource(first?.ok ? cbcpSourceBadge({ fromCache: first.fromCache }) : cbcpSourceBadge({ failed: true }));
      const okDays = results.filter((r) => r.ok);
      if (!okDays.length) {
        setError(first?.message ?? '');
      } else {
        setNotice(t('cbcpSynced', { ok: String(okDays.length), total: String(results.length), cached: okDays.every((r) => r.fromCache) ? t('cbcpCached') : '' }));
      }
    } catch (err) {
      setCbcpSource('fallback');
      fail(err);
    } finally {
      setFetchingCbcp(false);
    }
  };

  /** ⚡ Fetch from Bible DB: fills the editor with the citation's verses, asking first before it replaces text that differs. */
  const fetchFromBible = async () => {
    setError(null);
    const cite = citation.trim();
    if (!cite) return setError(t('citationFirst'));
    const key = editorKey.current;
    setFetching(true);
    try {
      const out = await resolveCitationToText(cite, slot, translationId, date);
      if (key !== editorKey.current) return;
      if (out.status === 'unreadable') return setError(t('citationUnreadable', { citation: cite }));
      if (out.status === 'notFound') return setError(t('citationNotFound', { citation: cite, translation: nameOf(translationId) }));
      const { text } = out.scripture;
      if (master.trim() && master !== text && !(await confirmDialog(t('replaceWithBible', { citation: cite, translation: nameOf(translationId) })))) return;
      edit(() => setMaster(text));
      setBibleSource(translationId);
      setPageIndex(0);
    } catch (err) {
      fail(err);
    } finally {
      setFetching(false);
    }
  };

  // Drafts can lag a save by a moment, so a part with saved text is never counted or written over.
  const unsavedDrafts =
    day?.date === date
      ? READING_TYPES.filter((type) => drafts[type] && !day.readings.find((r) => r.readingType === type)?.rawText && !(dirty && type === slot))
      : [];

  /** Saves every part still showing fetched Bible text, so ⚡ Apply All carries it to the Holy Mass plan. Typed edits in the editor are left for Save. */
  const saveDrafts = async () => {
    const pending = unsavedDrafts;
    if (pending.length === 0) return;
    for (const type of pending) {
      const row = day?.readings.find((r) => r.readingType === type);
      await api.saveReading({
        date,
        readingType: type,
        seasonInfo: dayLabel,
        citation: row?.citation || expandReference(drafts[type]!.citation),
        congregationResponse: hasResponse(type) ? (row?.congregationResponse ?? '') : '',
        rawText: drafts[type]!.text,
        style: row?.style ?? null,
      });
    }
    await reloadDay();
    notifyLectionaryChanged();
  };

  /** Inserts a manual break where the cursor sits. */
  const insertBreak = () => {
    const el = editor.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    const before = master.slice(0, start).replace(/\s+$/, '');
    const after = master.slice(end).replace(/^\s+/, '');
    edit(() => setMaster(`${before}\n${BREAK}\n${after}`));
  };

  /** Drops the verse numbers that start lines, for text saved or pasted with them. */
  const unnumbered = stripVerseNumbers(master);
  const stripNumbers = () => {
    edit(() => setMaster(unnumbered));
    setPageIndex(0);
  };

  /**
   * Ends the intention at the cursor with the congregation response: the one typed above, or else the usual one in the readings' language,
   * which then fills the empty response field too.
   */
  const insertResponseEnding = () => {
    const el = editor.current;
    if (!el) return;
    const ending = response.trim() || lectT(savedLanguage ?? bibleLanguage ?? lang, 'responsePrayersPlaceholder');
    const lineEnd = master.indexOf('\n', el.selectionEnd);
    const cut = lineEnd < 0 ? master.length : lineEnd;
    const before = master.slice(0, cut).trimEnd();
    const after = master.slice(cut).trimStart();
    edit(() => {
      setMaster([before ? `${before}\n${ending}` : ending, after].filter(Boolean).join('\n\n'));
      if (!response.trim()) setResponse(ending);
    });
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.saveReading({
        date,
        readingType: slot,
        seasonInfo: dayLabel,
        citation,
        congregationResponse: isPsalm ? stripResponseMark(response) : withResponse ? response : '',
        rawText: master,
        style: checked,
      });
      if (isPsalm) setResponse(stripResponseMark(response));
      setDirty(false);
      setBibleSource(null);
      setNotice(t('savedNotice'));
      await reloadDay();
      notifyLectionaryChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const clearSlot = async () => {
    if (!(await confirmDialog(t('clearConfirm', { slot: t(SLOT_KEY[slot] as Parameters<LectT>[0]) })))) return;
    setBusy(true);
    try {
      await api.clearReading(date, slot);
      await reloadDay();
      notifyLectionaryChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  /** Applies the day label to every saved slot for this date. */
  const saveDayLabel = async () => {
    if (!day || dayLabel === day.seasonInfo) return;
    try {
      await api.setSeasonInfo(date, dayLabel);
      await reloadDay();
    } catch (err) {
      fail(err);
    }
  };

  /**
   * Saves what is on screen, then stages every page for the projector. Nothing reaches the screen until
   * TAKE LIVE (or Enter). PgDn / PgUp step through the pages once live.
   */
  const stageReading = async () => {
    setError(null);
    if (pages.length === 0) return setError(t('pasteFirst'));
    if (withResponse && !response.trim()) return setError(t(isPsalm ? 'responseFirst' : 'responseFirstPrayers'));

    await save();
    setPageIndex(0);
    reveal(frameAt(0));
  };

  /** The reading as the projector shows it, built from what is in the editor now (saved or not), on page `index`. */
  const frameAt = (index: number): Frame => {
    const title = [dayLabel, t(SLOT_KEY[slot] as Parameters<LectT>[0]), citation].map((s) => s.trim()).filter(Boolean).join(' · ');
    if (withResponse) return responseFrame({ key, title, response, pages, index, style: checked, mode: isPsalm ? refrain : 'header' });
    // Blank lines stay in as empty reader lines, so the projector keeps the paragraph spacing.
    const slides = pages.map((page) => page.split('\n').map((text) => ({ role: 'reader' as const, text })));
    return { kind: 'deck', key, title, slides, index, style: checked };
  };

  /** The lower third for the reading: the congregation response (or the reading's name) over its citation. */
  const readingBand = (): LowerThird => {
    const cite = citation.trim();
    const line1 = withResponse && response.trim() ? `℟ ${response.trim()}` : t(SLOT_KEY[slot] as Parameters<LectT>[0]);
    return { template: 'nameplate', line1, ...(cite ? { line2: cite } : {}) };
  };

  // The safety press: with the Holy Mass or Praise & Worship showing something else, the first press arms Take Live for 1.5 seconds.
  const [armed, setArmed] = useState(false);
  const armTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const disarm = () => {
    clearTimeout(armTimer.current);
    setArmed(false);
  };
  useEffect(() => disarm, [date, slot]);

  /**
   * ► TAKE LIVE: puts the slide in the preview straight on the projector. The reading's band (its citation) goes to the lower third only as a
   * staged value, or in place of a band the operator already has on: TAKE LIVE never turns the Lower 3rd on. It is built from the
   * editor's text in memory and saves nothing, so the reading in the Lectionary is never changed by showing it. When the Holy Mass queue is on
   * this reading the take is the queue's, so the Holy Mass stays on air. `bypass` (Shift) skips the safety press.
   */
  const takeLive = (bypass = false) => {
    if (busy || !canTakeLive) return;
    if (needsConfirm && !bypass && !armed) {
      setArmed(true);
      clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setArmed(false), 1500);
      return;
    }
    disarm();
    setError(null);
    // Stage then take, so the take names who has the screen (the reducer's show keeps the old source). Under a blackout it waits behind it.
    dispatch({ type: 'projector/stage', frame: frameAt(current) });
    dispatch({ type: 'projector/take', source: queueOnIt ? 'MASS_QUEUE' : 'DIRECT_DECK' });
    dispatch({ type: 'lowerThird/show', value: readingBand() });
  };

  /**
   * Picks a slide in the preview. While this reading is on the projector the screen moves with it: the frame on air, with only its page
   * changed, so text still being edited is not pushed and whoever has the screen (the Holy Mass queue or this deck) keeps it.
   */
  const goTo = (index: number) => {
    const next = Math.min(Math.max(index, 0), Math.max(slides.length - 1, 0));
    setPageIndex(next);
    if (!liveFrame) {
      // The reading is staged in the PREVIEW panel: the staged slide follows the page, so the panel and this deck agree.
      const staged = useLive.getState().state.projector.staged;
      if ((staged.kind === 'deck' || staged.kind === 'psalm') && staged.key === key) dispatch({ type: 'projector/stage', frame: frameAt(next) });
      return;
    }
    const count = liveFrame.kind === 'deck' ? liveFrame.slides.length : liveFrame.pages.length;
    const page = Math.min(next, count - 1);
    if (page !== liveFrame.index) dispatch({ type: 'projector/show', frame: { ...liveFrame, index: page } });
  };

  // The staged reading shows in the floating PREVIEW panel, whose Prev / Next move this deck's page and whose Send Live takes it.
  const reveal = usePreviewSeat('lectionary', {
    step: (delta) => goTo(current + delta),
    sendLive: () => takeLive(true),
    owns: (f) => (f.kind === 'deck' || f.kind === 'psalm') && f.key === key,
    style: () => <StyleToolbar style={readingStyle} onChange={(patch) => edit(() => setReadingStyle((s) => ({ ...s, ...patch })))} />,
  });

  // A step from elsewhere (a clicker's Page Down, the Go Live console) moves the preview to the page on screen.
  const livePage = liveFrame?.index;
  useEffect(() => {
    if (livePage !== undefined) setPageIndex(livePage);
  }, [livePage]);

  // Enter (Shift+Enter to skip the safety press) takes the reading live; ← and → move through its slides. Inside the editor or a field the
  // keys type as usual. The refs keep the listener current without re-binding it.
  const keys = useRef({ takeLive, goTo, current });
  keys.current = { takeLive, goTo, current };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const ui = useUi.getState();
      if (ui.paletteOpen || ui.capturingHotkey || document.querySelector('[aria-modal="true"]')) return;
      // A focused button keeps Enter for itself, so Enter on Save or a slot never also projects.
      if (e.key === 'Enter' && !e.repeat && !target.closest('button, a, summary')) {
        e.preventDefault();
        keys.current.takeLive(e.shiftKey);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        keys.current.goTo(keys.current.current + (e.key === 'ArrowRight' ? 1 : -1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Ctrl+S saves the reading, even from inside the text box. The refs keep the listener current without re-binding it.
  const saveRef = useRef(save);
  saveRef.current = save;
  const canSaveRef = useRef(false);
  canSaveRef.current = (dirty || bibleSource !== null) && !busy;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (canSaveRef.current) void saveRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const savedCount = day?.readings.filter((r) => r.rawText).length ?? 0;
  const readyCount = READING_TYPES.filter((type) => drafts[type] && !day?.readings.find((r) => r.readingType === type)?.rawText).length;
  // The citation on screen is the built-in Ordo's, not one the operator saved.
  const fromOrdo = Boolean(day && citation.trim() && !day.readings.find((r) => r.readingType === slot)?.citation.trim() && citation === editorCitation(day, slot));
  // The language of what is already saved for the day, said beside the Bible selector when that fetches another.
  const savedLanguage = useMemo(() => (day?.date === date ? readingLanguage(day.readings.map((r) => r.rawText)) : null), [day, date]);
  const bibleLanguage = translations.find((tr) => tr.id === translationId)?.language;
  const otherLanguage = savedLanguage && bibleLanguage && savedLanguage !== bibleLanguage ? savedLanguage : null;
  const matchingBible = translations.find((tr) => tr.language === otherLanguage)?.id;
  const region = useRegion();
  const dateLabel = `${formatIsoWeekday(date, DATE_LOCALE[lang])}, ${formatIsoDay(date, region)}`;

  return (
    <div className="flex shrink-0 grow flex-col gap-5 p-5 pb-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-sm font-semibold tracking-wider text-accent uppercase">{t('eyebrow')}</div>
          <h1 className="font-display mt-1 text-4xl leading-tight font-extrabold tracking-tight text-fg xl:text-[44px]">{t('title')}</h1>
          <p className="mt-1 text-sm text-fg/70">{t('subtitle')}</p>
        </div>
        <ApplyAllReadings key={date} date={date} dateLabel={dateLabel} day={day} drafts={drafts} onSaveDrafts={saveDrafts} unsaved={unsavedDrafts} />
      </header>

      {error && (
        <div role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-4 py-2 text-sm text-danger">
          {error}
        </div>
      )}

      <div className="grid shrink-0 grid-cols-1 items-start gap-5 min-[1000px]:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
        {/* ── Left: calendar and slots ── */}
        <section className={`${CARD} flex flex-col gap-3 p-4`}>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="lect-date" className={LABEL}>{t('dateHeading')}</label>
            <input id="lect-date" type="date" value={date} onChange={(e) => changeDate(e.target.value)} className={input} />
            <p className="text-sm text-fg/70">{dateLabel}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => changeDate(addDays(date, -1))} className={button}>
                <ChevronLeft size={14} aria-hidden /> {t('previousDay')}
              </button>
              <button type="button" onClick={() => changeDate(addDays(date, 1))} className={button}>
                {t('nextDay')} <ChevronRight size={14} aria-hidden />
              </button>
              <button type="button" onClick={() => changeDate(upcomingSunday())} className={button}>
                {t('upcomingSunday')}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="lect-label" className={LABEL}>{t('labelHeading')}</label>
            <input
              id="lect-label"
              value={dayLabel}
              maxLength={160}
              placeholder={t('labelPlaceholder')}
              onChange={(e) => setDayLabel(e.target.value)}
              onBlur={() => void saveDayLabel()}
              className={input}
            />
          </div>

          <nav aria-label={t('readingsHeading')} className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className={LABEL}>{t('readingsHeading')}</span>
              <span className="text-xs text-muted tabular-nums">{readyCount > 0 ? t('progressReady', { n: savedCount, total: READING_TYPES.length, ready: readyCount }) : t('progress', { n: savedCount, total: READING_TYPES.length })}</span>
            </div>
            <div role="progressbar" aria-label={t('readingsHeading')} aria-valuemin={0} aria-valuemax={READING_TYPES.length} aria-valuenow={savedCount} className="mb-1 h-1 overflow-hidden rounded-full bg-fg/10">
              <div className="h-full rounded-full bg-ok transition-all" style={{ width: `${(savedCount / READING_TYPES.length) * 100}%` }} />
            </div>
            {READING_TYPES.map((type) => {
              const row = day?.readings.find((r) => r.readingType === type);
              const filled = Boolean(row?.rawText);
              const drafted = !filled && Boolean(drafts[type]);
              const active = slot === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => changeSlot(type)}
                  aria-current={active}
                  className={`flex flex-col gap-0.5 rounded-lg border-l-[3px] px-3 py-1.5 text-left transition ${
                    active ? 'border-accent bg-gradient-to-r from-accent/20 to-accent/5' : 'border-transparent hover:bg-fg/[0.06]'
                  }`}
                >
                  <span className={`flex items-center gap-2 text-sm font-semibold ${active ? 'text-accent' : 'text-fg'}`}>
                    {t(SLOT_KEY[type] as Parameters<LectT>[0])}
                    <span className={`ml-auto rounded-full border px-2 py-0.5 text-[10px] font-extrabold tracking-wider uppercase ${filled ? 'border-ok/60 bg-ok/15 text-ok' : drafted ? 'border-accent/60 bg-accent/15 text-accent' : 'border-fg/20 bg-fg/[0.06] text-muted'}`}>
                      {filled ? t('saved') : drafted ? t('fromBible') : t('empty')}
                    </span>
                  </span>
                  <span className="truncate text-xs text-muted">
                    {(day && expandReference(citationFor(day, type))) || (type === 'Second Reading' ? t('optional') : type === 'Prayer of the Faithful' ? t('prayersHint') : ' ')}
                  </span>
                </button>
              );
            })}
          </nav>
        </section>

        {/* ── Right: editor and cue ── */}
        <section ref={editorCard} className={`${CARD} flex min-w-0 scroll-mt-5 flex-col gap-4 p-5`}>
          <div className="flex items-center gap-2.5 border-b border-line pb-3">
            <span className="grid size-8 place-items-center rounded-lg border border-accent/30 bg-accent/10 text-accent">
              <BookOpen size={16} aria-hidden />
            </span>
            <h2 className="text-2xl font-bold tracking-tight text-fg">{t(SLOT_KEY[slot] as Parameters<LectT>[0])}</h2>
            <span role="status" aria-live="polite" className="ml-auto">
              {dirty ? (
                <span className="flex items-center gap-1.5 rounded-full border border-warn/60 bg-warn/15 px-2.5 py-0.5 text-[11px] font-bold text-warn">
                  <span className="size-1.5 rounded-full bg-warn" aria-hidden />
                  {t('unsaved')}
                </span>
              ) : notice ? (
                <span className="flex items-center gap-1.5 rounded-full border border-ok/60 bg-ok/15 px-2.5 py-0.5 text-[11px] font-bold text-ok">
                  <Check size={12} aria-hidden />
                  {notice}
                </span>
              ) : null}
            </span>
          </div>

          {withResponse && !isPsalm && (
            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>{t('responseLabel')}</span>
              <input
                ref={responseField}
                value={response}
                maxLength={160}
                placeholder={t('responsePrayersPlaceholder')}
                onChange={(e) => edit(() => setResponse(e.target.value))}
                className="h-11 rounded-lg border border-fg/15 bg-panel-2 px-3 text-md font-semibold text-accent outline-none placeholder:text-faint focus:border-accent focus:ring-1 focus:ring-accent/40"
              />
            </label>
          )}

          {/* The intentions are the parish's own, so they have no citation to type. */}
          {!isPrayers && <label className="flex flex-col gap-1.5">
            <span className={LABEL}>{t('citation')}</span>
            <input
              value={citation}
              maxLength={160}
              placeholder={isPsalm ? t('citationPsalmPlaceholder') : t('citationReadingPlaceholder')}
              onChange={(e) => edit(() => setCitation(e.target.value))}
              className={input}
            />
            {fromOrdo && <span className="text-xs text-accent">{t('ordoCitation', { day: ordoDay(date).name })}</span>}
          </label>}

          {isPsalm && (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="lect-refrain" className={LABEL}>{t('refrainLabel')}</label>
                <div role="group" aria-label={t('refrainModeAria')} title={t('refrainModeTip')} className="flex flex-wrap rounded-md border border-fg/15 bg-panel-2 p-0.5">
                  {REFRAIN_MODES.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={refrain === mode}
                      onClick={() => {
                        setRefrainMode(mode);
                        setPageIndex(0);
                      }}
                      className={`rounded px-2 py-1 text-[11px] font-semibold transition ${refrain === mode ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}
                    >
                      {t(mode === 'header' ? 'refrainHeader' : 'refrainSeparate')}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="lect-refrain"
                ref={responseField}
                value={response}
                maxLength={160}
                placeholder={t('responsePlaceholder')}
                onChange={(e) => edit(() => setResponse(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canSaveRef.current) void saveRef.current();
                }}
                className="h-11 rounded-lg border border-fg/15 bg-panel-2 px-3 text-md font-semibold text-accent normal-case outline-none placeholder:font-normal placeholder:text-faint placeholder:italic placeholder:opacity-70 focus:border-accent focus:ring-1 focus:ring-accent/40"
              />
            </div>
          )}

          <div className="grid flex-1 grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-3">
              <label htmlFor="lect-text" className={`${LABEL} flex items-center gap-2`}>
                {isPsalm ? t('versesLabel') : withResponse ? t('intentionsLabel') : t('readingLabel')}
                {(fetching || (resolving && !master && citation.trim())) && <Loader2 size={12} className="animate-spin text-accent" aria-label={t('fetchingBible')} />}
              </label>
              <textarea
                id="lect-text"
                ref={editor}
                value={master}
                onChange={(e) => edit(() => setMaster(e.target.value))}
                // Shorter for the psalm: its refrain field is above, and the pagination row below must clear the sticky action bar.
                rows={isPsalm ? 7 : 14}
                spellCheck={false}
                placeholder={
                  fetching || (resolving && citation.trim())
                    ? t('fetchingBible')
                    : isPsalm
                      ? t('versesPlaceholder')
                      : withResponse
                        ? t('intentionsPlaceholder')
                        : t('readingPlaceholder')
                }
                className={`${isPsalm ? 'min-h-[150px]' : 'min-h-[240px] flex-1'} resize-y rounded-lg border border-fg/15 bg-panel-2 p-3 font-sans text-[14px] leading-[1.55] text-fg outline-none placeholder:text-faint focus:border-accent focus:ring-1 focus:ring-accent/40`}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void fetchFromCbcp()}
                  disabled={busy || fetchingCbcp}
                  title={t('syncCbcpTip')}
                  className={`${button} !border-accent/50 !text-accent`}
                >
                  {fetchingCbcp ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Zap size={14} aria-hidden />} {fetchingCbcp ? t('syncingCbcp') : t('syncCbcp')}
                </button>
                {cbcpSource && (
                  <span
                    title={cbcpSource === 'fallback' ? t('badgeFallbackTip') : t('badgeTip')}
                    className="rounded-full border border-fg/15 bg-panel-2 px-2.5 py-1 text-[10px] font-bold uppercase text-muted"
                  >
                    {cbcpSource === 'live' ? t('badgeLive') : cbcpSource === 'cached' ? t('badgeCached') : t('badgeFallback')}
                  </span>
                )}
              </div>
              {fromScripture(slot) && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void fetchFromBible()}
                    disabled={busy || fetching || !citation.trim()}
                    title={citation.trim() ? t('fetchBibleTip') : t('citationFirst')}
                    className={`${button} !border-accent/50 !text-accent`}
                  >
                    {fetching ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Zap size={14} aria-hidden />} {t('fetchBible')}
                  </button>
                  <label className="flex items-center gap-2">
                    <span className={LABEL}>{t('bibleTranslation')}</span>
                    <select
                      value={translationId}
                      onChange={(e) => setTranslationId(e.target.value)}
                      className="h-9 rounded-md border border-fg/15 bg-panel-2 px-2 text-xs text-fg outline-none focus:border-accent"
                    >
                      {(translations.length > 0 ? translations : [{ id: translationId, name: translationId }]).map((tr) => (
                        <option key={tr.id} value={tr.id}>{tr.name}</option>
                      ))}
                    </select>
                  </label>
                  {otherLanguage && (
                    <span className="text-xs text-warn">
                      {t('savedLanguage', { language: LANGUAGE_NAME[otherLanguage] })}
                      {matchingBible && (
                        <button type="button" onClick={() => setTranslationId(matchingBible)} className="ml-2 inline-flex items-center rounded-full border border-accent/50 bg-accent/10 px-2.5 py-1 text-xs font-bold text-accent transition hover:bg-accent/20 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
                          {t('switchBible', { language: LANGUAGE_NAME[otherLanguage] })}
                        </button>
                      )}
                    </span>
                  )}
                  {bibleSource && <span className="text-xs text-accent">{t('fetchedNotice', { translation: nameOf(bibleSource) })}</span>}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={autoPaginate} disabled={!master.trim()} className={button}>
                  <Sparkles size={14} aria-hidden /> {t('autoPaginate')}
                </button>
                <button type="button" onClick={insertBreak} disabled={!master.trim()} className={button}>
                  <Scissors size={14} aria-hidden /> {t('breakAtCursor')}
                </button>
                <button type="button" onClick={stripNumbers} disabled={unnumbered === master} className={button}>
                  <Eraser size={14} aria-hidden /> {t('stripVerseNumbers')}
                </button>
                {isPrayers && (
                  <button type="button" onClick={insertResponseEnding} className={button}>
                    <Plus size={14} aria-hidden /> {t('insertResponseEnding')}
                  </button>
                )}
                {slides.length > 0 && (
                  <span className="ml-auto text-xs text-muted tabular-nums">{slides.length === 1 ? t('slideOne') : t('slideMany', { n: slides.length })}</span>
                )}
              </div>

              {/* The slide style is set once per reading, so it stays folded away until it is needed. */}
              <details className="group rounded-lg border border-line bg-fg/[0.03]">
                <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                  <span className={LABEL}>{t('stylePanel')}</span>
                  <ChevronDown size={16} className="text-muted transition group-open:rotate-180" aria-hidden />
                </summary>
                <div className="flex flex-col gap-2 border-t border-line p-3">
                  <StyleToolbar style={readingStyle} onChange={(patch) => edit(() => setReadingStyle((s) => ({ ...s, ...patch })))} />
                  <ColorField
                    label="Background colour"
                    prefix="Background"
                    value={readingStyle.bgColor}
                    presets={BACKGROUND_COLORS}
                    onChange={(hex) => edit(() => setReadingStyle((s) => ({ ...s, bgColor: hex })))}
                    clearLabel="No colour"
                  />
                </div>
              </details>
            </div>

            <div className="flex min-w-0 flex-col gap-3 2xl:sticky 2xl:top-5 2xl:self-start">
              <div className="flex items-center justify-between gap-2">
                <span className={LABEL}>{t('preview')}</span>
                {slides.length > 0 && <span className="font-mono text-xs text-muted tabular-nums">{current + 1} / {slides.length}</span>}
              </div>
              <div className="relative">
                {withResponse ? (
                  <PsalmPreview
                    response={response}
                    text={slides[current]?.text ?? ''}
                    style={checked}
                    refrainSlide={slides[current]?.refrain}
                    header={!slides.some((s) => s.refrain)}
                    missing={t('previewNoRefrain')}
                  />
                ) : (
                  <SlidePreview text={slides[current]?.text ?? ''} bgSrc={null} style={checked} className="aspect-video w-full rounded-[10px] border border-fg/15" />
                )}
                {pages.length === 0 && (
                  <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center text-sm text-white/70">{t('previewEmpty')}</div>
                )}
              </div>
              {slides.length > 1 && (
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => goTo(current - 1)} disabled={current === 0} aria-label={t('previous')} className="grid size-8 shrink-0 place-items-center rounded-md border border-fg/15 bg-panel-2 text-fg/80 transition hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-40">
                    <ChevronLeft size={14} aria-hidden />
                  </button>
                  <div role="group" aria-label={t('slidesAria')} className="flex flex-1 flex-wrap justify-center gap-1.5">
                    {slides.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => goTo(i)}
                        aria-current={i === current ? 'true' : undefined}
                        className={`grid size-8 place-items-center rounded-md border font-mono text-xs font-bold tabular-nums transition ${
                          i === current ? 'border-accent bg-accent text-on-accent' : 'border-fg/15 bg-panel-2 text-fg/75 hover:border-accent/50 hover:text-accent'
                        }`}
                      >
                        {i + 1}
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={() => goTo(current + 1)} disabled={current >= slides.length - 1} aria-label={t('next')} className="grid size-8 shrink-0 place-items-center rounded-md border border-fg/15 bg-panel-2 text-fg/80 transition hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-40">
                    <ChevronRight size={14} aria-hidden />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* The actions stay at the bottom of the window while the editor scrolls, so Stage and Take Live are never below the fold. */}
          <div className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-auto flex flex-wrap items-center justify-end gap-3 rounded-b-[10px] border-t border-line bg-panel px-5 py-3">
            <button type="button" onClick={clearSlot} disabled={busy || !day?.readings.find((r) => r.readingType === slot)?.rawText} className={`${button} mr-auto !text-danger`}>
              <Trash2 size={14} aria-hidden /> {t('clearSlot')}
            </button>
            <button type="button" onClick={save} disabled={busy || (!dirty && !bibleSource)} title={`${t('save')} (Ctrl+S)`} className={`${button} ${bibleSource ? '!border-[#e5a93c] !bg-[#e5a93c] !text-black hover:brightness-110' : ''}`}>
              <Save size={14} aria-hidden /> {t('save')}
            </button>
            <button
              type="button"
              onClick={stageReading}
              disabled={busy || pages.length === 0}
              title={pages.length === 0 ? t('pasteFirst') : t('stageTip')}
              className={`${button} h-10 px-5`}
            >
              {t('stage')}
            </button>
            <button
              type="button"
              onClick={(e) => takeLive(e.shiftKey)}
              disabled={busy || !canTakeLive}
              aria-live="polite"
              title={
                !canTakeLive
                  ? t(pages.length === 0 || !master.trim() ? 'liveNeedsText' : 'liveNeedsResponse')
                  : needsConfirm
                    ? t('liveConfirmTip')
                    : t('liveTip')
              }
              className={`flex h-10 items-center gap-2 rounded-md border px-5 text-xs font-extrabold tracking-wider text-canvas uppercase shadow-md transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none ${
                armed ? 'animate-pulse border-warn bg-warn' : 'border-ok bg-ok'
              }`}
            >
              <Play size={14} fill="currentColor" aria-hidden /> {armed ? t('liveConfirm') : tAnn('play')}
            </button>
          </div>
        </section>
      </div>

      <FullReadings
        date={date}
        dateLabel={dateLabel}
        day={day}
        unsavedSlot={dirty ? slot : null}
        draftText={dirty ? master : null}
        drafts={drafts}
        draftResponse={dirty && isPsalm ? response : null}
        draftSource={nameOf(translationId)}
        onEdit={editFromCard}
      />
    </div>
  );
}

/**
 * Psalm preview: the whole refrain in gold above the verses, wrapping onto as many lines as it needs, or alone on its own slide. The verses
 * take the room that is left.
 */
function PsalmPreview({ response, text, style = null, refrainSlide = false, header = true, missing }: { response: string; text: string; style?: TextStyle | null; refrainSlide?: boolean; header?: boolean; missing: string }) {
  const line = refrainLine(refrainSlide ? text : response);
  return (
    <div className="slide-face relative flex aspect-video w-full flex-col overflow-hidden rounded-[10px] border border-fg/15 bg-black px-[6%] py-[3%]" style={{ containerType: 'inline-size', backgroundColor: style?.bgColor }}>
      {(header || refrainSlide) && (
        <p className={`text-center leading-[1.2] font-extrabold break-words text-accent normal-case ${refrainSlide ? 'my-auto' : 'shrink-0'} ${line ? '' : 'opacity-50'}`} style={{ fontSize: '3.6cqw' }}>
          {line || missing}
        </p>
      )}
      {!refrainSlide && (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <p className="text-center leading-[1.22] font-medium whitespace-pre-line text-white" style={{ fontSize: '4.1cqw', color: style?.textColor, fontFamily: fontCss(style), textAlign: style?.textAlign }}>
            {text}
          </p>
        </div>
      )}
    </div>
  );
}
