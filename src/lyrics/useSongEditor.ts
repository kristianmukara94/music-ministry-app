import { useEffect, useMemo, useRef, useState } from 'react';
import { duplicateSlide, lyricSlides, moveSlide, removeSlide, setSlidePart, slidesToSaved, slidesToText, withContinuations, type LyricSlide } from '../../shared/lyric-slides.js';
import { isSongCategoryMissing, isSongCategoryRefusal } from '../../shared/hymn-category.js';
import { bridge } from '../live/bridge';
import type { Hymn, HymnLanguage, NewHymn, PrimaryCategory, SongCategory } from './types';
import { normalizePrimary } from './songTaxonomy';
import { clampFontScale, normalizeCategories, withCategory, withoutCategory } from '../../shared/song-filing.js';

const api = bridge.lyrics;

/** How long after the last keystroke a draft is put aside. */
const DRAFT_DELAY_MS = 400;
const DRAFT_PREFIX = 'apcc.songDraft.';

/** Everything typed into the song form. */
export interface SongFields {
  title: string;
  composer: string;
  musicalKey: string;
  hymnalCode: string;
  language: HymnLanguage;
  /** The primary song category: always the first of `categories`, kept for the code that reads one category. */
  songCategory: string;
  /** Every song category the song is filed under, primary first. */
  categories: string[];
  /** The projector font size, as a multiple of the theme's lyric size (1 = the theme's own). */
  fontScale: number;
  /** Where the song is used: General, Mass, or Praise & Worship. */
  primaryCategory: PrimaryCategory;
  raw: string;
}

/** A draft put aside in this browser, with the song as it was when the draft began, so an outdated draft is not offered. */
interface StoredDraft {
  fields: SongFields;
  base: SongFields;
  savedAt: number;
}

/** One slide as it will be cued: its label, its lines, and whether it carries on the part before it. */
export type PreviewStanza = LyricSlide;

/** Where this computer keeps the "Auto-split long stanzas" choice. */
const AUTO_SPLIT_KEY = 'apcc.lyricsAutoSplit';
export function readAutoSplit(): boolean {
  try {
    return window.localStorage.getItem(AUTO_SPLIT_KEY) !== 'off';
  } catch {
    return true;
  }
}
function writeAutoSplit(on: boolean) {
  try {
    window.localStorage.setItem(AUTO_SPLIT_KEY, on ? 'on' : 'off');
  } catch {
    // A blocked store only means the choice is not remembered.
  }
}

export type SongProblem = 'titleMissing' | 'noStanzas' | 'songCategoryMissing';

const fieldsOf = (hymn: Hymn | null | undefined): SongFields => ({
  title: hymn?.title ?? '',
  composer: hymn?.composer ?? '',
  musicalKey: hymn?.musicalKey ?? '',
  hymnalCode: hymn?.hymnalCode ?? '',
  language: hymn?.language ?? 'EN',
  songCategory: hymn?.songCategory ?? '',
  categories: normalizeCategories(hymn?.categories ?? [hymn?.songCategory]),
  fontScale: clampFontScale(hymn?.fontScale),
  primaryCategory: normalizePrimary(hymn?.primaryCategory),
  raw: hymn ? slidesToText(withContinuations(hymn.stanzas)) : '',
});

const same = (a: SongFields, b: SongFields) =>
  (Object.keys(a) as (keyof SongFields)[]).every((k) => (Array.isArray(a[k]) ? JSON.stringify(a[k]) === JSON.stringify(b[k]) : a[k] === b[k]));

/** The draft for this song in this browser, read safely: a blocked or damaged store simply has none. */
function readDraft(key: string): StoredDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as StoredDraft;
    if (!draft || typeof draft.fields?.title !== 'string' || typeof draft.fields?.raw !== 'string') return null;
    // A draft put aside before songs had a scope has none; it reads as General, as a song saved before then does. One from before the Mass slot
    // followed the song category carries a slot, which is dropped so the form never sends it.
    const clean = (f: SongFields): SongFields => {
      const { category: _slot, ...rest } = f as SongFields & { category?: unknown };
      // A draft from before songs had several categories or their own font size has one category and the theme's size.
      const categories = normalizeCategories(Array.isArray(rest.categories) ? rest.categories : [rest.songCategory]);
      return { ...rest, hymnalCode: rest.hymnalCode ?? '', categories, songCategory: categories[0] ?? '', fontScale: clampFontScale(rest.fontScale), primaryCategory: normalizePrimary(rest.primaryCategory) };
    };
    return { ...draft, fields: clean(draft.fields), base: clean(draft.base ?? draft.fields) };
  } catch {
    return null;
  }
}
function writeDraft(key: string, draft: StoredDraft | null) {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch {
    // A full or blocked store only means the draft is not kept.
  }
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/**
 * The song form: its fields, its lyrics taken apart into stanzas as they are typed, what stops it from being saved, and the save itself.
 *
 * What is typed is put aside in this browser a moment after each change, so closing the form by accident loses nothing: opening it again
 * brings the draft back. A new song has one draft; an existing song has its own, offered only while the song is still as it was when the
 * draft began. Saving, or discarding the changes, clears the draft.
 */
export function useSongEditor(hymn: Hymn | null | undefined) {
  const initial = useMemo(() => fieldsOf(hymn), [hymn]);
  const draftKey = `${DRAFT_PREFIX}${hymn ? hymn.id : 'new'}`;
  // A draft from an earlier visit is brought back, unless the song has changed since it began.
  const [restored] = useState(() => {
    const draft = readDraft(draftKey);
    if (!draft || !same(draft.base, initial) || same(draft.fields, initial)) return null;
    return draft;
  });
  const [fields, setFields] = useState<SongFields>(restored?.fields ?? initial);
  const [draftNotice, setDraftNotice] = useState<number | null>(restored?.savedAt ?? null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [songCategories, setSongCategories] = useState<SongCategory[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Shown once a save is tried with something missing, so the form does not start out red.
  const [triedSave, setTriedSave] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  // The draft write the timer is waiting to make, so a form closed before the timer fires still keeps its last keystrokes.
  const pendingDraft = useRef<(() => number | null) | null>(null);
  // A save on its way: a second Ctrl+Enter (or key repeat) before the form re-renders must not save the song twice.
  const saving = useRef(false);

  useEffect(() => {
    let live = true;
    api
      .listSongCategories()
      .then((list) => live && setSongCategories(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const dirty = !same(fields, initial);

  // The draft follows the typing; a form back to how it started has no draft.
  useEffect(() => {
    window.clearTimeout(timer.current);
    const write = () => {
      pendingDraft.current = null;
      if (!dirty) {
        writeDraft(draftKey, null);
        return null;
      }
      const savedAt = Date.now();
      writeDraft(draftKey, { fields, base: initial, savedAt });
      return savedAt;
    };
    pendingDraft.current = write;
    timer.current = window.setTimeout(() => setDraftSavedAt(write()), DRAFT_DELAY_MS);
    return () => window.clearTimeout(timer.current);
  }, [fields]);

  // Closed before the timer fired: the draft is written now.
  useEffect(() => () => void pendingDraft.current?.(), []);

  const set = <K extends keyof SongFields>(key: K, value: SongFields[K]) => {
    setFields((f) => ({ ...f, [key]: value }));
    setError(null);
  };

  /** Files the song under these categories, the first being the primary one. */
  const setCategories = (list: string[]) => {
    const categories = normalizeCategories(list);
    setFields((f) => ({ ...f, categories, songCategory: categories[0] ?? '' }));
    setError(null);
  };
  const addCategory = (name: string) => setCategories(withCategory(fields.categories, name));
  /** Takes a category off the song. The last one stays: a song needs at least one. */
  const removeCategory = (name: string) => setCategories(withoutCategory(fields.categories, name));
  const setFontScale = (scale: number) => set('fontScale', clampFontScale(scale));

  const [autoSplit, setAutoSplitState] = useState(readAutoSplit);
  const setAutoSplit = (on: boolean) => {
    setAutoSplitState(on);
    writeAutoSplit(on);
  };
  const parsed = useMemo(() => lyricSlides(fields.raw, { autoSplit }), [fields.raw, autoSplit]);
  const stanzas: PreviewStanza[] = parsed.slides;
  const parseError = fields.raw.trim() ? parsed.errors[0] ?? null : null;

  const problems: SongProblem[] = [];
  if (!fields.title.trim()) problems.push('titleMissing');
  if (stanzas.length === 0) problems.push('noStanzas');
  if (isSongCategoryMissing(fields.categories[0])) problems.push('songCategoryMissing');
  const canSave = !busy && problems.length === 0 && !parseError;

  /** Rewrites the lyrics from a new list of slides, each part under its tag, so the box and the cards always agree. */
  const setStanzas = (next: PreviewStanza[]) => set('raw', slidesToText(next));
  const stanzaActions = {
    move: (from: number, to: number) => {
      if (to < 0 || to >= stanzas.length) return;
      setStanzas(moveSlide(stanzas, from, to));
    },
    remove: (index: number) => setStanzas(removeSlide(stanzas, index)),
    duplicate: (index: number) => setStanzas(duplicateSlide(stanzas, index)),
    /** Gives slide `index` a part, or CONTINUATION to carry on the part before it; the tags in the lyrics box follow. */
    setPart: (index: number, part: string) => setStanzas(setSlidePart(stanzas, index, part)),
  };

  /** Clears the draft and puts the form back as it started. */
  const discardChanges = () => {
    window.clearTimeout(timer.current);
    pendingDraft.current = null;
    writeDraft(draftKey, null);
    setFields(initial);
    setDraftNotice(null);
    setDraftSavedAt(null);
    setTriedSave(false);
    setError(null);
  };

  /** Saves the song. Resolves to true when it was saved; the draft is then cleared. */
  const save = async (): Promise<boolean> => {
    setTriedSave(true);
    if (!canSave) return false;
    // A held Ctrl+Enter repeats the save before the first one finishes; only one goes through.
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      // The slides are saved as shown: every slide under its own tag, a continuation under the part it carries on.
      const input: NewHymn = { ...fields, songCategory: fields.categories[0] ?? '', raw: slidesToSaved(stanzas) };
      if (hymn) await api.editHymn(hymn.id, input);
      else await api.createHymn(input);
      window.clearTimeout(timer.current);
      pendingDraft.current = null;
      writeDraft(draftKey, null);
      return true;
    } catch (err) {
      const message = errorText(err);
      // The service refuses a missing category too; the form shows its own prompt for that.
      if (!isSongCategoryRefusal(message)) setError(message);
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return {
    fields,
    set,
    setFields,
    stanzas,
    warnings: parsed.warnings,
    parseError,
    problems,
    triedSave,
    canSave,
    busy,
    error,
    setError,
    dirty,
    songCategories,
    setCategories,
    addCategory,
    removeCategory,
    setFontScale,
    /** When the form came back with a draft from an earlier visit: the time it was put aside. */
    draftNotice,
    dismissDraftNotice: () => setDraftNotice(null),
    /** When the current changes were last put aside, or null when there is nothing to keep. */
    draftSavedAt,
    discardChanges,
    stanzaActions,
    /** Whether a part longer than four lines is cut into slides of up to four. Remembered on this computer. */
    autoSplit,
    setAutoSplit,
    save,
  };
}

export type SongEditor = ReturnType<typeof useSongEditor>;
