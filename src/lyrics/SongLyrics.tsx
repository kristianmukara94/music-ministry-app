import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { stanzaFrame } from './frames';
import { ArrowDown, ArrowUp, Clock, Globe, GripVertical, Guitar, ListMusic, Music, Play, Printer, Search, Send, Trash2, Type } from 'lucide-react';
import {
  estimateSongSeconds,
  firstSungStanza,
  formatDuration,
  goLiveNowActions,
  goLiveNowCutsRun,
  goLiveOffActions,
  lyricsOnAir,
  nextSungStanza,
  presentSongStanzaActions,
  sectionChip,
  setlistOnAir,
  setlistStanzaFrame,
  type SetlistPlace,
} from '../../shared/lyrics-live.js';
import { liveLyrics } from '../live/liveSongEdits';
import { revealStaged } from '../live/previewChannel';
import { useMinistryName } from '../context/ChurchProfileContext';
import { useProjectionLocked } from '../live/license';
import { quickLiveBand } from '../praise-worship/useQuickLiveController';
import { LiveOutputCard, LiveStatusBadge } from './LiveOutputCard';
import { clampTranspose, filterSetlist, transposeId } from '../../shared/setlist-tools.js';
import { hasSungWords, operatorText } from '../../shared/chords.js';
import { LiveQuickControls } from './LiveQuickControls';
import { KeyStepper } from './KeyStepper';
import { BACKGROUND_COLORS, sanitizeTextStyle } from '../../shared/text-style.js';
import type { TextStyle } from '../../shared/text-style';
import { ColorField, StyleToolbar } from '../announcements/StyleControls';
import { bridge } from '../live/bridge';
import { dispatch, useLive } from '../live/store';
import { setUi, useUi } from '../state/ui';
import { ShowAllVerses } from '../components/ShowAllVerses';
import { RecentlyDeleted } from './RecentlyDeleted';
import { useAnnT } from '../announcements/strings';
import { AddSongModal, type AddSongTab } from './AddSongModal';
import { HymnLibraryHeader, type LibraryTab } from './HymnLibraryHeader';
import { SongCategoriesEditor } from './SongCategoriesEditor';
import { SongFilterBar } from './SongFilterBar';
import { SongRow, type SongRowActions } from './SongRow';
import { useSongFilter } from './useSongFilter';
import { useLyT } from './strings';
import type { Hymn, HymnSummary, Setlist, SetlistEntry } from './types';
import { setlistQueueRows } from '../../shared/hymnal-cleanup.js';
import { addToQueue } from '../planner/plan-api';
import { PrintLineupDialog } from '../planner/PrintLineup';
import { usePrintSongs } from '../planner/usePrintSongs';
import { setlistPrintLineup } from '../../shared/print-lineup.js';
import { formatIsoDay } from '../state/region';
import { useRegion } from '../state/useRegion';
import { HymnalCleanupModal } from './HymnalCleanupModal';
import { BatchTagBar } from './BatchTagBar';
import { SongTransfer } from './SongTransfer';
import { confirmDialog } from '../components/AppDialog';
import { useOpenLists } from './find/addTargets';
import { openFindLyrics } from './find/open';
import { SECTION_BADGE, SECTION_TONE, sectionTone } from './sectionTone';

const api = bridge.lyrics;
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** How long the GO LIVE NOW button stays armed for its second press, when Holy Mass or Praise & Worship is on the projector. */
const GO_NOW_ARM_MS = 1500;
/** How long a GO LIVE NOW notice stays beside its song. */
const GO_NOW_NOTICE_MS = 4000;

/** A setlist row's number as the booth reads it: #01, #02 … */
const rowNumber = (index: number) => `#${String(index + 1).padStart(2, '0')}`;

/** The glass panel every column sits on. On a wide screen it takes the height left in the window and its own list scrolls. */
const PANEL = 'flex min-h-[420px] max-xl:max-h-[75vh] xl:min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-xl shadow-black/30 backdrop-blur-md';

/** Today's date in local time (toISOString would give yesterday's date before 08:00 in Manila). */
const todayIso = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** How a setlist song opened by double-click or by the filter's Enter goes out: straight on air, or staged for Play. */
type OpenMode = 'project' | 'stage';

/** What is being dragged: a library hymn, or a row already in the setlist. */
type DragSource = { kind: 'library'; hymnId: number } | { kind: 'setlist'; index: number };

const selectClass = 'h-9 rounded-md border border-fg/15 bg-panel-2 px-2 text-xs text-fg outline-none focus:border-accent';

export function SongLyrics() {
  const t = useLyT();
  // The page's eyebrow names the parish's own ministry, from the profile.
  const ministryName = useMinistryName();
  const tAnn = useAnnT();
  const openedFromQueue = useRef(false);
  // Whether the hymn on screen came from the Mass Queue. Its takes stay on the queue's account; any other hymn is a direct take.
  const hymnFromQueue = useRef(false);
  // The Add song dialog, open on one of its tabs; null when closed.
  const [adding, setAdding] = useState<AddSongTab | null>(null);
  // What the library panel shows: the songs, or the song categories.
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('library');
  const [editing, setEditing] = useState<Hymn | null>(null);
  // Clean & Auto-Tag Hymnal, and the library songs ticked for a batch change.
  const [cleaning, setCleaning] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  // Library
  // The search, the scope (General, Mass, Praise & Worship) and the song category, with the list they give. It is read again when the tab changes.
  const filter = useSongFilter({ refreshKey: libraryTab });
  const { hymns, query } = filter;
  // A new filter starts the list from its top, so the first result of the new list is the one in view.
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [filter.scope, filter.songCategory, filter.language]);

  // Setlist
  const [setlists, setSetlists] = useState<Setlist[]>([]);
  const [setlistId, setSetlistId] = useState<number | null>(null);
  const [entries, setEntries] = useState<SetlistEntry[]>([]);
  const [newSetlist, setNewSetlist] = useState(false);
  const [setlistName, setSetlistName] = useState('');
  const [setlistDate, setSetlistDate] = useState(todayIso());
  const [dropAt, setDropAt] = useState<number | null>(null);

  // Cue controller
  const [selected, setSelected] = useState<number | null>(null);
  // Kept for the session only (the UI store is not persisted), so a restart shows one verse at a time again.
  const showAllVerses = useUi((s) => s.showAllVerses);
  // Hidden until opened. Kept for the session in the UI store, shared with the Text Slide editor, and not persisted.
  const styleOpen = useUi((s) => s.slideStyleOpen);
  const [hymn, setHymn] = useState<Hymn | null>(null);
  const [cue, setCue] = useState(-1);
  // Go Live: armed, a stanza pick goes straight to the projector. Off, it is only staged. Session only.
  const goLive = useUi((s) => s.lyricsGoLive);
  const projector = useLive((s) => s.state.projector);
  const projectorOn = useLive((s) => s.state.outputs.projector);
  // The song and stanza on the projector, read from the live frame every window shares (also from behind a blackout).
  const onAir = lyricsOnAir(projector);
  // The song to send out once it has loaded: a setlist row double-clicked (project) or picked from the filter (stage) before its stanzas were read.
  const openOnLoad = useRef<{ hymnId: number; mode: OpenMode } | null>(null);
  // The in-setlist filter. Rows keep their own numbers while it is on.
  const [setlistQuery, setSetlistQuery] = useState('');
  const shownEntries = filterSetlist(entries, setlistQuery);
  // The key stepper: semitones the open song is moved by, for this setlist and this session.
  const transpose = useUi((s) => s.transpose);

  const [error, setError] = useState<string | null>(null);
  // What the last song export or import did; it clears itself.
  const [transferNotice, setTransferNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!transferNotice) return undefined;
    const timer = window.setTimeout(() => setTransferNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [transferNotice]);
  const dragRef = useRef<DragSource | null>(null);
  const fail = (err: unknown) => setError(errorText(err));
  // The song import's confirmation box, which owns the keyboard while it is up.
  const [importing, setImporting] = useState(false);
  // Find Lyrics, the Chord Editor and its song form own the keyboard too while they are over this page.
  const covered = useUi((s) => s.findLyrics?.view === 'lyrics' || s.chordEditor !== null || s.songForm !== null);
  // The setlist's print preview, and the songs on it with their chords.
  const [printing, setPrinting] = useState(false);
  const printSongs = usePrintSongs(entries.map((e) => e.hymnId), printing);
  const region = useRegion();
  const modalOpen = adding !== null || editing !== null || cleaning || importing || printing || covered;
  const inSetlist = new Set(entries.map((e) => e.hymnId));
  const liveFromSetlist = setlistOnAir(projector, setlistId);
  const projectionLocked = useProjectionLocked();

  // Ctrl + F (Cmd + F) jumps to the library search, as in the Praise & Worship Library. Ctrl + K stays the app's command palette.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && searchRef.current) {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // GO LIVE NOW: the song being read (its button shows a spinner), the song armed for a second press, and a short notice beside a song.
  const [goNowPending, setGoNowPending] = useState<number | null>(null);
  const [goNowArmed, setGoNowArmed] = useState<number | null>(null);
  const [goNowNotice, setGoNowNotice] = useState<{ hymnId: number; text: string; tone: 'warn' | 'danger' } | null>(null);
  const goNowTimers = useRef<{ arm?: number; notice?: number }>({});
  useEffect(() => () => {
    window.clearTimeout(goNowTimers.current.arm);
    window.clearTimeout(goNowTimers.current.notice);
  }, []);
  // A song GO LIVE NOW already read from the session copy. The cue panel opens on it as it is, rather than reading the library again.
  const preloaded = useRef<Hymn | null>(null);

  const goNowSay = (hymnId: number, text: string, tone: 'warn' | 'danger') => {
    setGoNowNotice({ hymnId, text, tone });
    window.clearTimeout(goNowTimers.current.notice);
    goNowTimers.current.notice = window.setTimeout(() => setGoNowNotice(null), GO_NOW_NOTICE_MS);
  };

  /**
   * GO LIVE NOW on a library song: its first sung verse goes straight to the projector, and a lower third naming it goes up with it, without the
   * song being added to a setlist. Go Live is armed, so every stanza chip after it goes straight out too, and the song opens in Live Cues.
   *
   * Copy-on-write: the song is read through liveLyrics (the stored song plus this run's on-air edits) and nothing is written to Song Lyrics.
   * When Holy Mass or Praise & Worship is on the projector, the first press only arms the button; a second press (or Shift + click) cuts in.
   */
  const handleGoLiveNow = async (summary: HymnSummary, force = false) => {
    if (goNowPending !== null) return;
    window.clearTimeout(goNowTimers.current.arm);
    if (!force && goNowArmed !== summary.id && goLiveNowCutsRun(useLive.getState().state.projector)) {
      setGoNowArmed(summary.id);
      goNowTimers.current.arm = window.setTimeout(() => setGoNowArmed(null), GO_NOW_ARM_MS);
      return;
    }
    setGoNowArmed(null);
    setGoNowPending(summary.id);
    setError(null);
    try {
      const song = await liveLyrics.getHymn(summary.id);
      if (!song || song.deletedAt) {
        goNowSay(summary.id, t('goLiveNowGone', { title: summary.title }), 'danger');
        return;
      }
      const actions = goLiveNowActions({ hymn: song, band: quickLiveBand(song), bandStageOnly: projectionLocked });
      if (!actions) {
        goNowSay(summary.id, t('goLiveNowEmpty', { title: song.title }), 'warn');
        return;
      }
      // The song is not from the queue or a setlist row, so its takes are direct projections and its frames carry no setlist place.
      openedFromQueue.current = false;
      hymnFromQueue.current = false;
      openOnLoad.current = null;
      preloaded.current = song;
      setUi({ lyricsGoLive: true });
      actions.forEach(dispatch);
      setSelected(null);
      setFocusedId(song.id);
      setQueueRequest((n) => n + 1);
      if (!useLive.getState().state.outputs.projector) goNowSay(song.id, t('goLiveNowOutputOff'), 'warn');
    } catch (err) {
      goNowSay(summary.id, errorText(err), 'danger');
    } finally {
      setGoNowPending(null);
    }
  };

  // A hymn opened from the Service Queue. Its cues load even if it is not in this setlist.
  const [focusedId, setFocusedId] = useState<number | null>(null);
  // Counts each queue request, so queueing the same song again still reloads it and takes its first stanza.
  const [queueRequest, setQueueRequest] = useState(0);
  const pendingFocus = useUi((s) => s.pendingFocus);
  useEffect(() => {
    if (pendingFocus?.kind !== 'hymn') return;
    setUi({ pendingFocus: null });
    openedFromQueue.current = true;
    setFocusedId(pendingFocus.id);
    setQueueRequest((n) => n + 1);
  }, [pendingFocus]);
  // Choosing a setlist row takes over from the queue request.
  useEffect(() => {
    if (selected !== null) setFocusedId(null);
  }, [selected]);

  const reloadHymns = filter.reload;
  // A song saved elsewhere (Find Lyrics, the Chord Editor, another window): the library lists it as it is now. Several at once are read once.
  useEffect(() => {
    let timer: number | undefined;
    const stop = api.onChanged(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(reloadHymns, 200);
    });
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [reloadHymns]);

  /** Reloads the setlist names and selects `preferId`, or the first setlist when it is null. */
  const reloadSetlists = (preferId: number | null) =>
    api.listSetlists().then((list) => {
      setSetlists(list);
      setSetlistId(preferId ?? list[0]?.id ?? null);
    }).catch(fail);

  useEffect(() => {
    void reloadSetlists(null);
  }, []);

  // Read by callbacks that finish later, so they see the song opened since they started.
  const focusedRef = useRef(focusedId);
  focusedRef.current = focusedId;
  const openedSetlist = useRef<number | null>(null);

  useEffect(() => {
    setSelected(null);
    setHymn(null);
    setCue(-1);
    setSetlistQuery('');
    // Moving to another setlist leaves a song opened from the library; the first load keeps one sent here by the Mass Queue.
    if (openedSetlist.current !== null && openedSetlist.current !== setlistId) {
      setFocusedId(null);
      focusedRef.current = null;
    }
    openedSetlist.current = setlistId;
    if (setlistId == null) {
      setEntries([]);
      return undefined;
    }
    let cancelled = false;
    api
      .getSetlist(setlistId)
      .then((rows) => {
        if (cancelled) return;
        setEntries(rows);
        // With nothing chosen yet, Live Cues opens on the setlist song on air, else on #01. Opening it never sends anything out.
        if (focusedRef.current !== null || openedFromQueue.current || useUi.getState().pendingFocus?.kind === 'hymn') return;
        const air = lyricsOnAir(useLive.getState().state.projector);
        const index = air?.setlistId === setlistId && air.songIndex !== null ? air.songIndex : rows.findIndex((row) => !row.deleted);
        if (index >= 0) setSelected((current) => current ?? index);
      })
      .catch(fail);
    return () => {
      cancelled = true;
    };
  }, [setlistId]);

  /** A library song clicked: its stanzas open in Live Cues. Nothing is sent out. */
  const openFromLibrary = (id: number) => {
    if (activeHymnId === id) return;
    openedFromQueue.current = false;
    hymnFromQueue.current = false;
    openOnLoad.current = null;
    setSelected(null);
    setFocusedId(id);
    setQueueRequest((n) => n + 1);
  };

  // Load the hymn behind the selected setlist row (or the queue request), and reset the cue position.
  const selectedHymnId = selected == null ? null : entries[selected]?.hymnId ?? null;
  const activeHymnId = focusedId ?? selectedHymnId;
  useEffect(() => {
    setCue(-1);
    hymnFromQueue.current = openedFromQueue.current;
    if (activeHymnId == null) {
      setHymn(null);
      return;
    }
    // GO LIVE NOW already read this song from the session copy and put its first verse on air: open it as it is, cued on that verse.
    const pre = preloaded.current;
    if (pre && pre.id === activeHymnId) {
      preloaded.current = null;
      hymnFromQueue.current = false;
      setHymn(pre);
      setCue(firstSungStanza(pre.stanzas));
      return;
    }
    api
      .getHymn(activeHymnId)
      .then((loaded) => {
        setHymn(loaded);
        // A setlist song double-clicked in Go Live (projected), or picked with Enter in the setlist filter (staged): its first sung verse
        // goes out as soon as its stanzas are read.
        const pending = openOnLoad.current;
        if (loaded && pending?.hymnId === loaded.id) {
          openOnLoad.current = null;
          if (!loaded.deletedAt && (pending.mode === 'stage' || useUi.getState().lyricsGoLive)) sendFirst(loaded, placeOf(loaded.id), pending.mode);
          return;
        }
        // A hymn opened from the Service Queue takes its first stanza live straight away, on the queue's account.
        if (loaded && openedFromQueue.current) {
          openedFromQueue.current = false;
          const frame = stanzaFrame(loaded, 0);
          if (frame) {
            dispatch({ type: 'projector/stage', frame });
            dispatch({ type: 'projector/take', source: 'MASS_QUEUE' });
            setCue(0);
          }
        }
      })
      .catch(fail);
  }, [activeHymnId, queueRequest]);

  // The open song changed somewhere else (split from the mirror, edited on air from a cue panel): its cues are read again, on the same stanza.
  const openHymnId = hymn?.id ?? null;
  useEffect(() => {
    if (openHymnId === null) return undefined;
    return api.onChanged((id) => {
      if (id !== openHymnId) return;
      api
        .getHymn(id)
        .then((fresh) => fresh && !fresh.deletedAt && setHymn(fresh))
        .catch(() => undefined);
    });
  }, [openHymnId]);

  /**
   * Where a song sits in the open setlist, for the frame it is sent in, so every window can tell which setlist song is on air. Null for a
   * song opened from the Mass Queue or a file, or when the selected row no longer holds that song.
   */
  const placeOf = (hymnId: number): SetlistPlace | null =>
    focusedId == null && selected != null && setlistId != null && entries[selected]?.hymnId === hymnId
      ? { id: setlistId, index: selected, count: entries.length }
      : null;

  /** Stages one stanza. It shows in the staged slot, and the screen does not change until it is taken live. */
  const stage = (index: number) => {
    if (!hymn) return;
    const frame = setlistStanzaFrame(hymn, index, placeOf(hymn.id));
    if (!frame) return;
    revealStaged(frame);
    setCue(index);
  };

  /** Sends the staged stanza to the projector and the mirror. */
  const takeLive = () => dispatch({ type: 'projector/take', source: hymnFromQueue.current ? 'MASS_QUEUE' : 'DIRECT_DECK' });

  /** Puts a stanza on the projector at once. A queue song stays on the queue's account; any other is a direct projection. */
  const showNow = (index: number) => {
    if (!hymn) return;
    if (hymnFromQueue.current) {
      stage(index);
      takeLive();
      return;
    }
    const actions = presentSongStanzaActions({ hymn, stanzaIndex: index, setlist: placeOf(hymn.id) });
    if (!actions) return;
    actions.forEach(dispatch);
    setCue(index);
  };

  // A song from the Mass Queue is already live, so its stanzas always go straight out. Otherwise Go Live decides: on air, or staged.
  const direct = goLive || hymnFromQueue.current;
  /** A stanza picked by click or key: straight to the projector in Go Live, else staged for Play. */
  const pick = (index: number) => (direct ? showNow(index) : stage(index));

  /**
   * The ON AIR / GO LIVE toggle. Off: the song Song Lyrics put on the projector comes off the screen at once (a Mass Queue or Praise &
   * Worship song stays). On: the cued stanza goes straight out. The setlist row and the cue are kept either way, so Go Live resumes in place.
   */
  const toggleGoLive = () => {
    if (useUi.getState().lyricsGoLive) {
      setUi({ lyricsGoLive: false });
      goLiveOffActions(useLive.getState().state.projector).forEach(dispatch);
      return;
    }
    setUi({ lyricsGoLive: true });
    if (hymn && !hymn.deletedAt && cue >= 0 && !hymnFromQueue.current && !(onAir && !onAir.blackout && onAir.hymnId === hymn.id && onAir.stanzaIndex === cue)) {
      showNow(cue);
    }
  };

  /** Sends a song's first sung verse out: projected at once, or only staged for Play. */
  function sendFirst(song: Hymn, place: SetlistPlace | null, mode: OpenMode) {
    const first = firstSungStanza(song.stanzas);
    if (mode === 'project') {
      presentSongStanzaActions({ hymn: song, stanzaIndex: first, setlist: place })?.forEach(dispatch);
    } else {
      const frame = setlistStanzaFrame(song, first, place);
      if (!frame) return;
      revealStaged(frame);
    }
    setCue(first);
  }

  /** Opens a setlist row and sends its first sung verse out, now when the song is already open, else once it has loaded. */
  const openEntry = (index: number, mode: OpenMode) => {
    const entry = entries[index];
    setSelected(index);
    openOnLoad.current = null;
    if (!entry || entry.deleted || setlistId == null) return;
    hymnFromQueue.current = false;
    if (hymn && hymn.id === entry.hymnId) sendFirst(hymn, { id: setlistId, index, count: entries.length }, mode);
    else openOnLoad.current = { hymnId: entry.hymnId, mode };
  };

  /** A setlist song double-clicked: in Go Live it is opened and its first sung verse projected. Otherwise it is only opened. */
  const projectEntry = (index: number) => {
    if (useUi.getState().lyricsGoLive) openEntry(index, 'project');
    else setSelected(index);
  };

  // The stanza on air moved somewhere else (the preview's step keys, a phone, a live edit): the cue follows it, so every view agrees.
  const onAirHymnId = onAir?.hymnId ?? null;
  const onAirStanza = onAir?.stanzaIndex ?? null;
  useEffect(() => {
    if (onAirHymnId === null || onAirStanza === null || hymn?.id !== onAirHymnId) return;
    setCue(onAirStanza);
  }, [onAirHymnId, onAirStanza, hymn?.id]);

  // The setlist song on air is the selected row: on return to Song Lyrics, and when another window moves to the next song. Each on-air
  // song is applied once, so picking another row to prepare the next song is never snapped back.
  const onAirSetlistId = onAir?.setlistId ?? null;
  const onAirSongIndex = onAir?.songIndex ?? null;
  const syncedSong = useRef<string | null>(null);
  useEffect(() => {
    if (onAirSetlistId === null || onAirSongIndex === null || onAirSetlistId !== setlistId) return;
    // A song opened from the Mass Queue keeps the cue panel.
    if (focusedId !== null || openedFromQueue.current) return;
    const key = `${onAirSetlistId}:${onAirSongIndex}:${onAirHymnId}`;
    if (syncedSong.current === key || entries[onAirSongIndex]?.hymnId !== onAirHymnId) return;
    syncedSong.current = key;
    setSelected(onAirSongIndex);
  }, [onAirSetlistId, onAirSongIndex, onAirHymnId, setlistId, entries, focusedId]);

  // Keyboard: Space or Down steps to the next stanza, Up steps back, 1 to 9 pick a stanza by its pill, and Enter takes the staged
  // stanza. In Go Live (or for a queue song) each step goes on air; otherwise it is staged. Ignored while typing or while a dialog is open.
  useEffect(() => {
    if (!hymn || modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        // An intro or instrumental has nothing to sing, so the keys step over it, as Next does everywhere else.
        const next = nextSungStanza(hymn.stanzas, cue, 1);
        if (next !== cue) pick(next);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const previous = nextSungStanza(hymn.stanzas, cue, -1);
        if (cue > 0 && previous !== cue) pick(previous);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (cue >= 0) takeLive();
      } else if (/^[1-9]$/.test(e.key) && !e.repeat) {
        const index = Number(e.key) - 1;
        if (hasSungWords(hymn.stanzas[index]?.lyricsText)) {
          e.preventDefault();
          pick(index);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hymn, cue, modalOpen, goLive, selected, entries, setlistId, focusedId]);

  /** Saves a new order. The setlist is re-read afterwards so the list always matches the database. */
  const applyOrder = async (ids: number[]) => {
    if (setlistId == null) return;
    setError(null);
    // The open setlist song stays open wherever it moved; if it was taken out, the first song is opened.
    const kept = selected == null ? null : entries[selected]?.hymnId ?? null;
    try {
      await api.saveSetlist(setlistId, ids);
      const rows = await api.getSetlist(setlistId);
      setEntries(rows);
      if (focusedRef.current !== null) setSelected(null);
      else {
        const same = selected != null && rows[selected]?.hymnId === kept ? selected : rows.findIndex((row) => row.hymnId === kept);
        const index = same >= 0 ? same : rows.findIndex((row) => !row.deleted);
        setSelected(index >= 0 ? index : null);
      }
    } catch (err) {
      fail(err);
    }
  };

  /** `index` is the slot the item lands in, before the item that was there. */
  const dropOnSetlist = (index: number) => {
    const source = dragRef.current;
    dragRef.current = null;
    setDropAt(null);
    if (!source || setlistId == null) return;
    const ids = entries.map((e) => e.hymnId);
    if (source.kind === 'library') {
      ids.splice(index, 0, source.hymnId);
    } else {
      const [moved] = ids.splice(source.index, 1);
      ids.splice(index > source.index ? index - 1 : index, 0, moved);
    }
    void applyOrder(ids);
  };

  /** Moves a setlist row one place up or down, and keeps it selected. Drag and drop does the same for longer moves. */
  const moveEntry = (index: number, delta: -1 | 1) => {
    const to = index + delta;
    if (to < 0 || to >= entries.length) return;
    const ids = entries.map((e) => e.hymnId);
    [ids[index], ids[to]] = [ids[to], ids[index]];
    void applyOrder(ids).then(() => setSelected(to));
  };

  const removeFromSetlist = (index: number) => void applyOrder(entries.filter((_, i) => i !== index).map((e) => e.hymnId));

  const createSetlist = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const created = await api.createSetlist({ name: setlistName, date: setlistDate });
      setSetlistName('');
      setNewSetlist(false);
      await reloadSetlists(created.id);
    } catch (err) {
      fail(err);
    }
  };

  const deleteSetlist = async () => {
    if (setlistId == null || !(await confirmDialog(t('confirmDeleteSetlist')))) return;
    try {
      await api.deleteSetlist(setlistId);
      await reloadSetlists(null);
    } catch (err) {
      fail(err);
    }
  };

  const deleteHymn = async (summary: HymnSummary) => {
    if (!(await confirmDialog(t('confirmDeleteHymn', { title: summary.title })))) return;
    try {
      await api.deleteHymn(summary.id);
      await reloadHymns();
      if (setlistId != null) setEntries(await api.getSetlist(setlistId));
      if (hymn?.id === summary.id) {
        setSelected(null);
        setFocusedId(null);
      }
      setPicked((current) => new Set([...current].filter((id) => id !== summary.id)));
    } catch (err) {
      fail(err);
    }
  };

  /** Opens the edit dialog with the hymn's stored data. */
  const startEdit = async (summary: HymnSummary) => {
    try {
      const full = await api.getHymn(summary.id);
      if (full) setEditing(full);
    } catch (err) {
      fail(err);
    }
  };

  /** After an edit, the stanzas may have changed, so the open cue card is reloaded too. */
  const afterSave = async () => {
    setAdding(null);
    setEditing(null);
    await reloadHymns();
    if (setlistId != null) setEntries(await api.getSetlist(setlistId));
    if (hymn) setHymn(await api.getHymn(hymn.id));
  };

  /** After the cleanup tool or a batch change: the library and the open setlist are read again. */
  const afterBulkChange = async () => {
    reloadHymns();
    if (setlistId != null) setEntries(await api.getSetlist(setlistId));
    if (hymn) {
      const fresh = await api.getHymn(hymn.id);
      if (fresh && !fresh.deletedAt) setHymn(fresh);
      else {
        setSelected(null);
        setFocusedId(null);
      }
    }
  };

  // Send to Go Live Queue: the setlist's songs are added to the Holy Mass loaded in the queue. Nothing is put on the screen.
  const sending = useRef(false);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  useEffect(() => setQueueNotice(null), [setlistId, entries]);
  const sendToQueue = async () => {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    try {
      const planId = useLive.getState().state.queuePlanId;
      const { rows, skipped } = setlistQueueRows(entries, planId == null ? [] : (await bridge.plans.get(planId)).items);
      if (rows.length) await addToQueue(rows);
      setQueueNotice(t('queueSent', { n: rows.length, skipped }));
    } catch (err) {
      fail(err);
    } finally {
      sending.current = false;
    }
  };

  const addToSetlist = (hymnId: number) => void applyOrder([...entries.map((e) => e.hymnId), hymnId]);

  // Find Lyrics can save a song straight into the open setlist. Through the ref, so it adds to the setlist as it is then, not as it was drawn.
  const latestEntries = useRef(entries);
  latestEntries.current = entries;
  const setlistTitle = setlists.find((s) => s.id === setlistId)?.name ?? '';
  useEffect(() => {
    if (setlistId === null) return undefined;
    const open = {
      id: setlistId,
      name: setlistTitle,
      add: async (song: { id: number }) => {
        await api.saveSetlist(setlistId, [...latestEntries.current.map((e) => e.hymnId), song.id]);
        setEntries(await api.getSetlist(setlistId));
        return '';
      },
    };
    useOpenLists.setState({ setlist: open });
    return () => useOpenLists.setState((s) => (s.setlist === open ? { setlist: null } : s));
  }, [setlistId, setlistTitle]);

  // The library rows are memoised, so they get one actions object that never changes; each call reaches this render's handlers through
  // the ref, so no row acts on old state. A row then redraws only when its own song or state changes.
  const latestRowActions = useRef<SongRowActions | null>(null);
  latestRowActions.current = {
    dragStart: (hymnId) => { dragRef.current = { kind: 'library', hymnId }; },
    dragEnd: () => { dragRef.current = null; setDropAt(null); },
    open: (hymnId) => openFromLibrary(hymnId),
    add: (hymnId) => addToSetlist(hymnId),
    togglePick: (hymnId) =>
      setPicked((current) => {
        const next = new Set(current);
        if (!next.delete(hymnId)) next.add(hymnId);
        return next;
      }),
    edit: (summary) => void startEdit(summary),
    chords: (hymnId) => setUi({ chordEditor: hymnId }),
    remove: (summary) => void deleteHymn(summary),
    goLiveNow: (summary, force) => void handleGoLiveNow(summary, force),
  };
  const songRowActions = useMemo<SongRowActions>(
    () => ({
      dragStart: (hymnId) => latestRowActions.current?.dragStart(hymnId),
      dragEnd: () => latestRowActions.current?.dragEnd(),
      open: (hymnId) => latestRowActions.current?.open(hymnId),
      add: (hymnId) => latestRowActions.current?.add(hymnId),
      togglePick: (hymnId) => latestRowActions.current?.togglePick(hymnId),
      edit: (summary) => latestRowActions.current?.edit(summary),
      chords: (hymnId) => latestRowActions.current?.chords(hymnId),
      remove: (summary) => latestRowActions.current?.remove(summary),
      goLiveNow: (summary, force) => latestRowActions.current?.goLiveNow(summary, force),
    }),
    [],
  );

  // The song's style, as it will be saved and drawn. Changing it saves the song and updates whatever is on the screen.
  const hymnStyle: TextStyle = hymn?.style ?? {};

  const changeStyle = (patch: TextStyle) => {
    if (!hymn) return;
    const next = sanitizeTextStyle({ ...hymnStyle, ...patch });
    setHymn({ ...hymn, style: next });
    api.setStyle(hymn.id, next).catch(fail);
    // The lyric on the screen or the staged slot picks up the new look straight away.
    if (cue >= 0) {
      const frame = stanzaFrame({ ...hymn, style: next }, cue);
      if (frame) dispatch({ type: isLive(cue) ? 'projector/show' : 'projector/stage', frame });
    }
  };

  // Read from the frame's song and stanza position, so two stanzas with the same words are told apart. A blacked-out stanza is not live.
  const isLive = (index: number) => hymn !== null && onAir !== null && !onAir.blackout && onAir.hymnId === hymn.id && onAir.stanzaIndex === index;

  // The open song's transposition: per setlist and song for a setlist song, per song for one opened from the queue or a file.
  const keyId = transposeId(focusedId == null ? setlistId : null, hymn?.id ?? 0);
  const setTranspose = (semitones: number) => {
    const next = { ...useUi.getState().transpose };
    const n = clampTranspose(semitones);
    if (n === 0) delete next[keyId];
    else next[keyId] = n;
    setUi({ transpose: next });
  };

  /** Whether a setlist row is the song on air: by its place in this setlist when it was sent from here, else by the song. */
  const rowOnAir = (entry: SetlistEntry, index: number) =>
    onAir !== null && onAir.hymnId === entry.hymnId && (onAir.setlistId === setlistId ? onAir.songIndex === index : onAir.setlistId === null);

  // The cued stanza's card is kept in view as the keys step through the song.
  // Only the Live Cues list scrolls, never the page, and the card stops below the preview where that one stays on top.
  const cueCard = useRef<HTMLLIElement>(null);
  const cueScroller = useRef<HTMLDivElement>(null);
  const cuePreview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = cueScroller.current;
    const card = cueCard.current;
    if (!scroller || !card) return;
    const box = scroller.getBoundingClientRect();
    const at = card.getBoundingClientRect();
    const covered = cuePreview.current && getComputedStyle(cuePreview.current).position === 'sticky' ? cuePreview.current.offsetHeight : 0;
    if (at.top < box.top + covered) scroller.scrollTop += at.top - box.top - covered;
    else if (at.bottom > box.bottom) scroller.scrollTop += Math.min(at.bottom - box.bottom, at.top - box.top - covered);
  }, [cue]);

  // The preview shows the staged stanza while it is not the one on screen, else what the projector shows.
  const previewIndex = hymn ? (cue >= 0 ? cue : firstSungStanza(hymn.stanzas)) : -1;
  const stagedPreview =
    hymn && !hymn.deletedAt && projector.live.kind !== 'blackout' && !isLive(previewIndex) && (cue >= 0 || projector.live.kind === 'idle')
      ? setlistStanzaFrame(hymn, previewIndex, placeOf(hymn.id))
      : null;

  // The setlist's rough running time, from each song's stanza count. Deleted songs are left out.
  const setlistSeconds = entries.reduce((sum, e) => sum + (e.deleted ? 0 : estimateSongSeconds(e.stanzaCount)), 0);

  return (
    <div className="flex flex-1 flex-col xl:min-h-0 xl:overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-4 px-5 pt-5 pb-4 short:pt-1 short:pb-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold tracking-wider text-accent uppercase">{ministryName}</div>
          <h1 className="font-display mt-1 text-4xl leading-tight font-extrabold tracking-tight text-fg xl:text-[44px] short:text-2xl xl:short:text-2xl">{t('title')}</h1>
          <p className="mt-1 text-sm text-fg/70 short:hidden">{t('subtitle')}</p>
        </div>
        <LiveStatusBadge t={t} />
      </header>

      {(error ?? filter.error) && (
        <div role="alert" className="mx-5 mb-4 rounded-lg border border-danger/50 bg-danger/10 px-4 py-2 text-sm text-danger">
          {error ?? filter.error}
        </div>
      )}
      {transferNotice && (
        <div role="status" className="mx-5 mb-4 rounded-lg border border-ok/50 bg-ok/10 px-4 py-2 text-sm font-semibold text-ok">
          {transferNotice}
        </div>
      )}

      <div className="grid min-h-0 grid-cols-1 gap-5 px-5 pb-5 xl:flex-1 xl:grid-rows-[minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_minmax(0,1.1fr)] 2xl:grid-cols-[400px_minmax(0,1fr)_minmax(0,1.1fr)] min-[131rem]:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.1fr)]">
        {/* ── Library ── */}
        <section className={PANEL}>
          <div className="flex flex-col gap-3 border-b border-line p-4">
            <HymnLibraryHeader tab={libraryTab} onTab={setLibraryTab} count={hymns.length} onAdd={setAdding} onCleanup={() => setCleaning(true)} onFind={() => openFindLyrics({ scope: filter.scope })} t={t} />
            {libraryTab === 'library' && (
            <>
            <div className="flex gap-2">
            <label className="relative min-w-0 flex-1">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => filter.setQuery(e.target.value)}
                placeholder={t('search')}
                aria-keyshortcuts="Control+F"
                title={t('searchShortcut')}
                className="peer h-10 w-full rounded-md border border-fg/15 bg-panel-2 pr-3 pl-9 text-sm outline-none focus:border-accent 2xl:pr-20"
              />
              <span aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 gap-0.5 peer-focus:opacity-0 2xl:flex">
                <span className="kbd">Ctrl</span>
                <span className="kbd">F</span>
              </span>
            </label>
            <button
              type="button"
              onClick={() => openFindLyrics({ scope: filter.scope })}
              title={t('flButtonHint')}
              data-find-lyrics-button
              className="flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-accent/60 bg-accent/10 px-3 text-xs font-bold whitespace-nowrap text-accent transition hover:bg-accent/20 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
            >
              <Globe size={14} aria-hidden /> {t('flTitle')}
            </button>
            </div>
            <SongFilterBar filter={filter} t={t} actions={
              <SongTransfer
                pickedIds={[...picked]}
                filteredIds={filter.filtered ? hymns.map((h) => h.id) : null}
                onImportOpen={setImporting}
                onImported={() => void afterBulkChange().catch(fail)}
                onNotice={setTransferNotice}
                onError={fail}
                onStart={() => setError(null)}
                t={t}
              />
            } />
            </>
            )}
          </div>

          {libraryTab === 'categories' ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <SongCategoriesEditor />
            </div>
          ) : (
          <>
          <ul ref={listRef} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
            {hymns.length === 0 && (
              <li className="flex flex-col items-start gap-3 p-4 text-sm text-muted">
                {t('noHymns')}
                {query.trim() && (
                  <button type="button" onClick={() => openFindLyrics({ query, scope: filter.scope })} className="flex items-center gap-1.5 text-left font-semibold text-accent hover:underline">
                    <Globe size={14} aria-hidden className="shrink-0" /> {t('flSearchFor', { query: query.trim() })}
                  </button>
                )}
              </li>
            )}
            {hymns.map((h) => (
              <SongRow
                key={h.id}
                hymn={h}
                live={onAir !== null && !onAir.blackout && onAir.hymnId === h.id}
                highlighted={focusedId === h.id}
                picked={picked.has(h.id)}
                inSetlist={inSetlist.has(h.id)}
                setlistOpen={setlistId != null}
                armed={goNowArmed === h.id}
                pending={goNowPending === h.id}
                goNowBusy={goNowPending !== null && goNowPending !== h.id}
                notice={goNowNotice?.hymnId === h.id ? goNowNotice : null}
                actions={songRowActions}
              />
            ))}
          </ul>
          {picked.size > 0 && (
            <BatchTagBar
              ids={[...picked]}
              categoryNames={filter.categories.map((c) => c.name)}
              onSelectAll={() => setPicked((current) => new Set([...current, ...hymns.map((h) => h.id)]))}
              onClear={() => setPicked(new Set())}
              onDone={() => {
                setPicked(new Set());
                void afterBulkChange().catch(fail);
              }}
              onError={fail}
              t={t}
            />
          )}
          <RecentlyDeleted onRestored={() => void reloadHymns()} />
          </>
          )}
        </section>

        {/* ── Sunday setlist ── */}
        <section className={PANEL}>
          <div className="flex flex-col gap-3 border-b border-line p-4">
            {/* One row at every column width: a narrow column drops the icons, then the title and running time, never a button. */}
            <div data-setlist-header className="@container">
            <div className="flex flex-nowrap items-center gap-1.5 @max-[21rem]:gap-1">
              <ListMusic size={16} aria-hidden className="shrink-0 @max-[22rem]:hidden" />
              <span className="min-w-0 truncate text-[11px] font-semibold tracking-wider text-accent uppercase @max-[24rem]:sr-only">{t('setlistTitle')}</span>
              {setlistId != null && <span className="shrink-0 rounded-full bg-fg/10 px-2 py-px @max-[15rem]:hidden font-mono text-[10px] font-bold text-fg/70 tabular-nums">{entries.length}</span>}
              {setlistSeconds > 0 && (
                <span
                  aria-label={t('setlistDuration', { time: formatDuration(setlistSeconds) })}
                  title={`${t('setlistDuration', { time: formatDuration(setlistSeconds) })}. ${t('durationHint')}`}
                  className="flex shrink-0 items-center gap-1 font-mono text-[10px] whitespace-nowrap text-muted tabular-nums @max-[30rem]:hidden"
                >
                  <Clock size={11} aria-hidden /> ≈{formatDuration(setlistSeconds)}
                </span>
              )}
              {goLive ? (
                <button
                  type="button"
                  onClick={toggleGoLive}
                  aria-pressed
                  title={liveFromSetlist ? t('onAirHint') : t('armedHint')}
                  className="ml-auto flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-danger bg-danger px-2 @max-[21rem]:px-1 @max-[21rem]:text-[10px] @max-[21rem]:tracking-normal @max-[21rem]:normal-case whitespace-nowrap text-[11px] font-extrabold tracking-wider text-white uppercase shadow-md transition hover:brightness-110"
                >
                  <span aria-hidden className={`size-2 rounded-full bg-white ${liveFromSetlist ? 'animate-pulse' : 'opacity-70'}`} />
                  {t('onAir')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={toggleGoLive}
                  aria-pressed={false}
                  title={t('goLiveHint')}
                  className="ml-auto flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-ok bg-ok px-2 @max-[21rem]:px-1 @max-[21rem]:text-[10px] @max-[21rem]:tracking-normal @max-[21rem]:normal-case whitespace-nowrap text-[11px] font-extrabold tracking-wider text-canvas uppercase shadow-md transition hover:brightness-110"
                >
                  <Play size={12} fill="currentColor" aria-hidden className="@max-[22rem]:hidden" /> {t('goLive')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setNewSetlist((open) => !open)}
                className="h-9 shrink-0 rounded-md border border-fg/15 bg-panel-2 px-2 @max-[21rem]:px-1 @max-[21rem]:text-[10px] @max-[21rem]:tracking-normal @max-[21rem]:normal-case text-[11px] font-semibold whitespace-nowrap uppercase transition hover:bg-fg/10"
              >
                {newSetlist ? t('cancel') : t('newSetlist')}
              </button>
              <button
                type="button"
                onClick={() => void sendToQueue()}
                disabled={!entries.some((e) => !e.deleted)}
                title={`${t('sendToQueueFull')}. ${t('sendToQueueHint')}`}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-accent px-2 @max-[21rem]:px-1 @max-[21rem]:text-[10px] @max-[21rem]:tracking-normal @max-[21rem]:normal-case text-[11px] font-bold whitespace-nowrap text-accent uppercase transition hover:bg-accent/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send size={12} aria-hidden className="@max-[22rem]:hidden" /> {t('sendToQueue')}
              </button>
            </div>
            </div>
            {queueNotice && <p role="status" className="text-[11px] font-semibold text-ok">{queueNotice}</p>}
            {goLive && (
              <p role="status" className={`text-[11px] ${projectorOn ? 'text-fg/70' : 'text-warn'}`}>
                {projectorOn ? (liveFromSetlist ? t('onAirHint') : t('armedHint')) : t('projectorOffWarn')}
              </p>
            )}

            {setlists.length > 0 ? (
              <div className="flex gap-2">
                <select
                  value={setlistId ?? ''}
                  onChange={(e) => setSetlistId(Number(e.target.value))}
                  className={`${selectClass} min-w-0 flex-1`}
                  aria-label={t('setlistLabel')}
                >
                  {setlists.map((s) => (
                    <option key={s.id} value={s.id}>{s.date} · {s.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setPrinting(true)}
                  disabled={!entries.some((e) => !e.deleted)}
                  aria-label={t('printSetlist')}
                  title={t('printSetlistHint')}
                  data-print-setlist
                  className="grid size-9 shrink-0 place-items-center rounded-md border border-fg/15 text-muted hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Printer size={14} aria-hidden />
                </button>
                <button type="button" onClick={deleteSetlist} aria-label={t('deleteSetlist')} title={t('deleteSetlist')} className="grid size-9 place-items-center rounded-md border border-fg/15 text-muted hover:text-danger">
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            ) : (
              !newSetlist && <p className="text-sm text-muted">{t('setlistEmpty')}</p>
            )}

            {/* The in-setlist filter: rows keep their own numbers. Enter opens the first match and stages its first verse; Esc clears. */}
            {setlistId != null && entries.length > 0 && (
              <label className="relative">
                <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" aria-hidden />
                <input
                  type="search"
                  value={setlistQuery}
                  onChange={(e) => setSetlistQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const first = shownEntries.find((row) => !row.entry.deleted);
                      if (first && setlistQuery.trim()) openEntry(first.index, 'stage');
                    } else if (e.key === 'Escape' && setlistQuery) {
                      e.preventDefault();
                      setSetlistQuery('');
                    }
                  }}
                  placeholder={t('filterSetlist')}
                  aria-label={t('filterSetlist')}
                  title={t('filterSetlistHint')}
                  className="h-9 w-full rounded-md border border-fg/15 bg-panel-2 pr-3 pl-8 text-xs outline-none focus:border-accent"
                />
              </label>
            )}

            {newSetlist && (
              <form onSubmit={createSetlist} className="flex flex-col gap-2">
                <input
                  required
                  maxLength={120}
                  value={setlistName}
                  onChange={(e) => setSetlistName(e.target.value)}
                  placeholder={t('setlistName')}
                  className="h-9 rounded-md border border-fg/15 bg-panel-2 px-3 text-sm outline-none focus:border-accent"
                />
                <div className="flex gap-2">
                  <input
                    type="date"
                    required
                    aria-label={t('date')}
                    value={setlistDate}
                    onChange={(e) => setSetlistDate(e.target.value)}
                    className="h-9 rounded-md border border-fg/15 bg-panel-2 px-2 text-sm outline-none focus:border-accent"
                  />
                  <button type="submit" disabled={!setlistName.trim()} className="h-9 flex-1 rounded-md bg-accent text-xs font-extrabold uppercase text-on-accent disabled:opacity-40">
                    {t('create')}
                  </button>
                </div>
              </form>
            )}
          </div>

          {setlistId != null && (
            <ol className="min-h-0 flex-1 overflow-y-auto p-2" onDragLeave={() => setDropAt(null)}>
              {entries.length === 0 && <li className="grid min-h-40 place-items-center rounded-[10px] border-2 border-dashed border-fg/20 p-6 text-center text-sm text-muted">{t('dropHere')}</li>}
              {entries.length > 0 && shownEntries.length === 0 && <li className="p-4 text-center text-sm text-muted">{t('noSetlistMatch')}</li>}
              {/* `i` is the row's place in the whole setlist, so a filtered row keeps its number and drops land in the right slot. */}
              {shownEntries.map(({ entry, index: i }) => (
                <li
                  key={`${entry.position}-${entry.hymnId}`}
                  draggable
                  onDragStart={() => { dragRef.current = { kind: 'setlist', index: i }; }}
                  onDragEnd={() => { dragRef.current = null; setDropAt(null); }}
                  onDragOver={(e) => {
                    if (!dragRef.current) return;
                    e.preventDefault();
                    setDropAt(i);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    dropOnSetlist(i);
                  }}
                  className={`group flex items-center gap-2 rounded-lg border-t-2 border-l-[3px] px-2 py-2 transition ${
                    dropAt === i ? 'border-t-accent' : 'border-t-transparent'
                  } ${
                    rowOnAir(entry, i)
                      ? goLive
                        ? 'border-l-danger bg-gradient-to-r from-danger/20 to-danger/5 ring-2 ring-danger/60'
                        : 'border-l-ok bg-gradient-to-r from-ok/15 to-ok/5 ring-2 ring-ok/50'
                      : selected === i
                        ? 'border-l-accent bg-gradient-to-r from-accent/20 to-accent/5'
                        : 'border-l-transparent hover:bg-fg/[0.06]'
                  }`}
                >
                  <span aria-hidden title={t('dragHandle')} className="-mr-1 shrink-0 cursor-grab text-faint transition group-hover:text-fg/70 active:cursor-grabbing">
                    <GripVertical size={14} />
                  </span>
                  <span className="w-8 shrink-0 text-center font-mono text-xs font-bold text-faint tabular-nums">
                    {rowOnAir(entry, i) ? <span className={`mx-auto block size-2.5 animate-pulse rounded-full ${goLive ? 'bg-danger' : 'bg-ok'}`} title={t('live')} /> : rowNumber(i)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusedId(null);
                      setSelected(i);
                    }}
                    onDoubleClick={() => projectEntry(i)}
                    title={goLive ? t('dblProjectHint') : undefined}
                    className="min-w-0 flex-1 text-left"
                    aria-current={selected === i}
                  >
                    <div className={`truncate text-sm font-semibold ${selected === i ? 'text-accent' : 'text-fg'}`}>{entry.title}</div>
                    {entry.deleted && <div className="text-[11px] text-danger">{t('deletedHymnStatus')}</div>}
                    <div className="flex min-w-0 items-center gap-2 text-[11px] text-muted">
                      {entry.musicalKey && <span className="shrink-0 font-mono font-bold text-accent">{t('keyMeta', { key: entry.musicalKey })}</span>}
                      <span className="truncate">{[entry.composer, t(`cat_${entry.category}`)].filter(Boolean).join(' · ')}</span>
                      {!entry.deleted && estimateSongSeconds(entry.stanzaCount) > 0 && (
                        <span title={t('durationHint')} className="ml-auto flex shrink-0 items-center gap-1 font-mono tabular-nums">
                          <Clock size={10} aria-hidden /> {formatDuration(estimateSongSeconds(entry.stanzaCount))}
                        </span>
                      )}
                    </div>
                  </button>
                  {/* The move arrows take no room until the row is hovered or one of them has focus, so the title keeps the width in a narrow column. */}
                  <div className="flex w-0 shrink-0 overflow-hidden opacity-0 transition-opacity group-hover:w-auto group-hover:opacity-100 focus-within:w-auto focus-within:opacity-100">
                    <button type="button" onClick={() => moveEntry(i, -1)} disabled={i === 0} aria-label={t('moveUp')} title={t('moveUp')} className="focus-inset grid size-7 place-items-center rounded text-muted hover:text-fg disabled:opacity-30">
                      <ArrowUp size={13} aria-hidden />
                    </button>
                    <button type="button" onClick={() => moveEntry(i, 1)} disabled={i === entries.length - 1} aria-label={t('moveDown')} title={t('moveDown')} className="focus-inset grid size-7 place-items-center rounded text-muted hover:text-fg disabled:opacity-30">
                      <ArrowDown size={13} aria-hidden />
                    </button>
                  </div>
                  {/* No undo or question behind this one, so it stays small and stands clear of the song and the arrows. */}
                  <button type="button" onClick={() => removeFromSetlist(i)} aria-label={t('removeHymn', { title: entry.title })} className="ml-2 grid size-7 shrink-0 place-items-center rounded text-muted hover:text-danger">
                    <Trash2 size={13} aria-hidden />
                  </button>
                </li>
              ))}
              <li
                onDragOver={(e) => {
                  if (!dragRef.current) return;
                  e.preventDefault();
                  setDropAt(entries.length);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  dropOnSetlist(entries.length);
                }}
                className={`h-12 rounded-md border-t-2 ${dropAt === entries.length ? 'border-accent' : 'border-transparent'}`}
              />
            </ol>
          )}
        </section>

        {/* ── Live cue controller ── */}
        <section className={`${PANEL} xl:min-h-0`}>
          {/* Now Playing: the open song, its key (with the stepper) and its category and language. */}
          <div className={`shrink-0 border-b border-line p-4 short:p-2 ${hymn && onAir?.hymnId === hymn.id && !onAir.blackout ? 'bg-gradient-to-r from-danger/15 to-transparent' : ''}`}>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-accent uppercase">{t('cuesTitle')}</span>
              {hymn && (
                <span className="text-[10px] font-bold tracking-wider text-muted uppercase">
                  · {focusedId !== null && !hymnFromQueue.current ? t('fromLibrary') : t('nowPlaying')}
                </span>
              )}
            </div>
            {hymn ? (
              <>
                {/* The key signature is the stepper's badge below: it shows the key as transposed for this setlist. */}
                <h2 className="mt-1 min-w-0 truncate text-2xl font-bold tracking-tight short:mt-0 short:text-lg">{hymn.title}</h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <KeyStepper musicalKey={hymn.musicalKey} semitones={transpose[keyId] ?? 0} onChange={setTranspose} t={t} />
                  {!hymn.deletedAt && (
                    <button type="button" onClick={() => setUi({ chordEditor: hymn.id })} className="flex h-6 items-center gap-1 rounded border border-fg/15 bg-panel-2 px-2 font-semibold text-fg/80 hover:border-accent hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none">
                      <Guitar size={12} aria-hidden /> {t('ceTitle')}
                    </button>
                  )}
                  <span>{[hymn.composer, hymn.categories?.length ? hymn.categories.join(', ') : hymn.songCategory || t(`cat_${hymn.category}`), t(`lang_${hymn.language}`)].filter(Boolean).join(' · ')}</span>
                </div>
              </>
            ) : (
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-muted">{t('noHymn')}</h2>
            )}
          </div>

          {hymn && (
            <>
              {!direct && <p className="shrink-0 border-b border-line bg-fg/[0.03] px-3 py-2 text-[11px] text-muted short:py-0.5">{t('stageMode')}</p>}
              {/* Section pills: in Go Live one press takes a whole section live; otherwise it is staged. Keys 1 to 9 press them too, and
                  each of the first nine wears its number. The colours are in sectionTone.ts; a slide for the band alone cannot go out. */}
              <div role="toolbar" aria-label="Sections" className="flex shrink-0 flex-wrap gap-x-3 gap-y-2.5 border-b border-line px-3 pt-4 pb-3 short:pt-2.5 short:pb-1.5">
                {hymn.stanzas.map((stanza, i) => {
                  const chip = sectionChip(stanza.stanzaType);
                  return (
                  <button
                    key={stanza.id}
                    type="button"
                    onClick={() => pick(i)}
                    disabled={!hasSungWords(stanza.lyricsText)}
                    aria-label={`${direct ? 'Take live' : 'Stage'}: ${stanza.stanzaType}`}
                    aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
                    title={i < 9 ? `${stanza.stanzaType} (${i + 1})` : stanza.stanzaType}
                    className={`relative min-h-9 min-w-11 rounded-full border px-3 py-1.5 font-mono text-xs font-extrabold transition-colors disabled:cursor-default disabled:opacity-60 ${SECTION_TONE[chip.kind]} ${
                      isLive(i) ? 'ring-2 ring-danger shadow-[0_0_10px_color-mix(in_oklab,var(--color-danger)_45%,transparent)]' : cue === i ? 'ring-2 ring-fg/40' : ''
                    }`}
                  >
                    {chip.label}
                    {/* The hotkey badge sits on a solid canvas disc, so it reads over every chip colour, live, selected or not. */}
                    {i < 9 && (
                      <span
                        aria-hidden
                        data-hotkey-badge
                        className={`pointer-events-none absolute -top-2 -right-2 grid size-4 place-items-center rounded-full border bg-canvas font-mono text-[9px] leading-none font-bold tabular-nums shadow-sm ${
                          isLive(i) ? 'border-danger text-danger' : cue === i ? 'border-fg/50 text-fg' : 'border-fg/25 text-muted'
                        }`}
                      >
                        {i + 1}
                      </span>
                    )}
                  </button>
                  );
                })}
              </div>
            </>
          )}

          {/* The emergency bar (Blackout, Clear text, the Lower 3rd, text size), always at hand, with its keys while Go Live is armed. */}
          <LiveQuickControls hymn={hymn} keys={goLive && !modalOpen} t={t} />
          {hymn ? (
            <>
              {/* The middle scrolls: the preview, the style panel, the checkbox and the verse list. The bar below stays fixed. */}
              <div ref={cueScroller} className="min-h-0 flex-1 overflow-y-auto max-xl:max-h-[50vh]">
              {/* On a tall window the preview stays in view while the verses scroll under it. */}
              <div ref={cuePreview} className="bg-surface [@media(min-height:960px)]:sticky [@media(min-height:960px)]:top-0 [@media(min-height:960px)]:z-10">
                <LiveOutputCard t={t} staged={stagedPreview} />
              </div>
              {/* The Style button. Its open state is kept for the session, as in the Text Slide editor. */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line p-3 short:py-1.5">
                <button
                  type="button"
                  aria-expanded={styleOpen}
                  aria-controls="lyr-style-panel"
                  onClick={() => setUi({ slideStyleOpen: !styleOpen })}
                  className="flex h-9 w-fit items-center gap-2 rounded-md border border-fg/15 bg-panel-2 px-3 text-xs font-semibold tracking-wide uppercase short:h-7 transition hover:bg-fg/10"
                >
                  <Type size={14} aria-hidden /> {t('styleToggle')}
                </button>
                {/* By default the list shows the live verse and the next one. The checkbox lists them all. The projector is unchanged. */}
                <ShowAllVerses label={t('showAllVerses')} />
              </div>

                <div id="lyr-style-panel" hidden={!styleOpen} className="flex shrink-0 flex-col gap-2 border-b border-line p-3">
                  <StyleToolbar style={hymnStyle} onChange={changeStyle} />
                  <ColorField
                    label="Background colour"
                    prefix="Background"
                    value={hymnStyle.bgColor}
                    presets={BACKGROUND_COLORS}
                    onChange={(hex) => changeStyle({ bgColor: hex })}
                    clearLabel="No colour"
                  />
                </div>

              <ol className="p-3 short:p-2">
                {hymn.stanzas.map((stanza, i) => {
                  const live = isLive(i);
                  // The selected verse is the one the operator picked (the cue). It stays selected until another is picked.
                  const selected = cue === i;
                  const next = i > cue && i === nextSungStanza(hymn.stanzas, cue, 1);
                  const sung = hasSungWords(stanza.lyricsText);
                  // One verse at a time: the selected verse, the live verse and the next one. Before the first cue, the first verse is the next one.
                  if (!showAllVerses && !live && !next && !selected) return null;
                  return (
                    <li key={stanza.id} ref={selected ? cueCard : undefined} className="relative mb-2">
                      <button
                        type="button"
                        onClick={() => showNow(i)}
                        hidden={!sung}
                        title={t('projectStanzaHint')}
                        aria-label={`${t('projectStanza')}: ${stanza.stanzaType}`}
                        className="absolute top-1.5 right-2 flex h-9 items-center gap-1 rounded-md border border-ok [&[hidden]]:hidden bg-surface px-2 text-[10px] font-extrabold tracking-wider text-ok uppercase transition hover:bg-ok/15"
                      >
                        <Play size={11} fill="currentColor" aria-hidden /> {t('projectStanza')}
                      </button>
                      <button
                        type="button"
                        onClick={() => pick(i)}
                        disabled={!sung}
                        aria-pressed={live}
                        aria-current={selected ? 'true' : undefined}
                        className={`w-full rounded-lg border p-4 text-left transition ${
                          selected
                            ? 'border-accent bg-accent/15 ring-2 ring-accent'
                            : live
                              ? 'border-ok bg-ok/10'
                              : next
                                ? 'border-dashed border-fg/15 bg-panel-2'
                                : 'border-line bg-panel hover:border-fg/15'
                        }`}
                      >
                        <div className="mb-2 flex items-center gap-2 pr-36">
                          <span className={`${SECTION_BADGE} ${sectionTone(stanza.stanzaType)}`}>{stanza.stanzaType}</span>
                          {!sung && <span className="text-xs text-muted">{t('ceBandOnly')}</span>}
                          {live && <span className="rounded bg-ok px-1.5 py-0.5 text-[10px] font-extrabold text-on-accent uppercase">{t('live')}</span>}
                          {next && !live && <span className="text-[10px] font-bold text-muted uppercase">{t('next')}</span>}
                        </div>
                        <p className="line-clamp-4 text-md leading-snug whitespace-pre-line">{operatorText(stanza.lyricsText)}</p>
                      </button>
                    </li>
                  );
                })}
              </ol>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-4 py-3 short:py-1.5">
                <p className="min-w-[15rem] flex-1 text-xs text-muted short:hidden">
                  <span className="kbd">Space</span> / <span className="kbd">↓</span> {t('hintNext')} ·<span className="kbd">↑</span> {t('hintPrev')} ·{' '}
                  <span className="kbd">1</span>–<span className="kbd">9</span> {t('hintStanzaKeys')} · <span className="kbd">Enter</span> {tAnn('play')}
                </p>
                <button
                  type="button"
                  onClick={takeLive}
                  disabled={cue < 0}
                  className="ml-auto flex h-10 shrink-0 items-center gap-2 rounded-md border border-ok bg-ok px-5 text-xs font-extrabold tracking-wider text-canvas uppercase shadow-md transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Play size={14} fill="currentColor" aria-hidden /> {tAnn('play')}
                </button>
              </div>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto p-8 text-center text-sm text-muted">
              <div className="w-full">
                <LiveOutputCard t={t} />
              </div>
              <span className="grid size-12 place-items-center rounded-[10px] border border-line text-faint">
                <Music size={22} aria-hidden />
              </span>
              <p className="max-w-xs">{t('selectHint')}</p>
            </div>
          )}
        </section>
      </div>

      {printing && setlistId != null && (
        <PrintLineupDialog
          onClose={() => setPrinting(false)}
          // The setlist as arranged, each song's key and intro in the key the stepper has it in here.
          lineup={setlistPrintLineup(entries, {
            title: setlists.find((s) => s.id === setlistId)?.name ?? '',
            subtitle: formatIsoDay(setlists.find((s) => s.id === setlistId)?.date ?? '', region),
            songs: printSongs,
            semitonesOf: (id) => transpose[transposeId(setlistId, id)] ?? 0,
          })}
        />
      )}
      {cleaning && <HymnalCleanupModal onClose={() => setCleaning(false)} onChanged={() => void afterBulkChange().catch(fail)} t={t} />}

      {(adding || editing) && (
        <AddSongModal
          key={editing ? `edit-${editing.id}` : 'add'}
          hymn={editing}
          initialTab={adding ?? 'type'}
          onClose={() => {
            setAdding(null);
            setEditing(null);
          }}
          onSaved={() => void afterSave()}
          onImported={() => void reloadHymns()}
        />
      )}
    </div>
  );
}
