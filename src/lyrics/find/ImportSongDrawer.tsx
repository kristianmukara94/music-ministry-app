import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Guitar, Loader2, PenLine, Plus, Search, Undo2, X } from 'lucide-react';
import { hasChords, hasSungWords } from '../../../shared/chords.js';
import { withoutChords } from '../../../shared/chordpro.js';
import { legacyCategoryFor } from '../../../shared/song-taxonomy.js';
import { cleanSongTitle, importTitleProblem, songFromPaste, type ImportedSong } from '../../../shared/lyrics-extract.js';
import { lyricSlides, slidesToSaved } from '../../../shared/lyric-slides.js';
import { sectionChip } from '../../../shared/lyrics-live.js';
import { LANGUAGES } from '../../../shared/lyrics-parser.js';
import { suggestFromPaste } from '../../../shared/song-form.js';
import { bridge } from '../../live/bridge';
import { useLive } from '../../live/store';
import { usePw } from '../../praise-worship/store';
import { setUi, type ViewKey } from '../../state/ui';
import { CategorySelectGroup } from '../CategorySelectGroup';
import { ChordTextArea, type ChordTextAreaHandle } from '../chords/ChordTextArea';
import { KeySelect } from '../chords/KeySelect';
import { SECTION_TONE } from '../sectionTone';
import { useLyT } from '../strings';
import type { HymnLanguage, PrimaryCategory, SongCategory, SongMatch } from '../types';
import { readAutoSplit } from '../useSongEditor';
import { readAddTargets, useOpenLists, type AddTarget } from './addTargets';

const FOCUS = 'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none';
const CAPTION = 'flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase';
const FIELD = 'h-10 w-full rounded-lg border bg-surface-2 px-3 text-sm text-fg outline-none placeholder:text-faint focus:border-accent focus:ring-1 focus:ring-accent/40';
const BTN = `flex h-10 min-w-0 items-center justify-center gap-2 rounded-md border px-4 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
const PLAIN = `${BTN} border-line-strong bg-surface-2 text-fg hover:border-accent hover:text-accent`;
const PRIMARY = `${BTN} border-accent bg-accent text-on-accent hover:brightness-110`;
const LINK = `font-bold underline underline-offset-2 ${FOCUS}`;
const MATCH_DELAY_MS = 250;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

function Amber({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-warn/50 bg-warn/10 px-3 py-2.5 text-sm text-warn">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const TARGET_LABEL = { mass: 'imTargetMass', pw: 'imTargetPw', setlist: 'imTargetSetlist' } as const;

/**
 * The song just read from a page (or, with no `song`, an empty form to paste one into), beside the browser: its details, its words with their
 * chords, and the slides they make. Nothing is in the library until Save. Every guess (title, key, language, category) is a start the operator
 * can change, and one that is not sure is left empty instead of being made up.
 */
export function ImportSongDrawer({
  song,
  from,
  scope: startScope,
  view,
  onUnsaved,
  onClose,
  onAnother,
}: {
  song: ImportedSong | null;
  /** The site the song was read from. */
  from: string;
  scope: PrimaryCategory;
  /** The page Find Lyrics is over: its own plan or setlist is offered first. */
  view: ViewKey;
  /** Whether closing now would lose something. */
  onUnsaved: (unsaved: boolean) => void;
  onClose: () => void;
  onAnother: () => void;
}) {
  const t = useLyT();
  const [title, setTitle] = useState(song?.title ?? '');
  const [artist, setArtist] = useState(song?.artist ?? '');
  const [code, setCode] = useState(song?.code ?? '');
  const [musicalKey, setMusicalKey] = useState(song?.key ?? '');
  const [language, setLanguage] = useState<HymnLanguage | ''>(song?.language ?? '');
  const [scope, setScope] = useState<PrimaryCategory>(startScope);
  const [categories, setCategories] = useState<string[]>([]);
  const [raw, setRaw] = useState(song?.raw ?? '');
  const [capo, setCapo] = useState(song?.capo ?? 0);
  // The words as they were before Remove chords, while that can still be undone.
  const [removed, setRemoved] = useState<{ before: string; after: string } | null>(null);

  const [known, setKnown] = useState<SongCategory[]>([]);
  const [matches, setMatches] = useState<SongMatch[]>([]);
  const [targets, setTargets] = useState<AddTarget[]>([]);
  const [targetId, setTargetId] = useState<AddTarget['id'] | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<'save' | 'add' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: number; title: string; added: string | null; problem: string | null } | null>(null);
  const words = useRef<ChordTextAreaHandle>(null);
  const titleBox = useRef<HTMLInputElement>(null);
  const drawer = useRef<HTMLElement>(null);

  const autoSplit = useMemo(readAutoSplit, []);
  const { slides, warnings } = useMemo(() => lyricSlides(raw, { autoSplit }), [raw, autoSplit]);
  const sung = slides.filter((s) => hasSungWords(s.lyricsText)).length;
  const chords = hasChords(raw);
  const titleProblem = importTitleProblem(cleanSongTitle(title).title);

  /** A category is only suggested: a song that clearly sings a part of the Mass, matched to the parish's own list. */
  const suggest = (list: SongCategory[], songTitle: string, text: string) => {
    if (scope === 'PRAISE_AND_WORSHIP') return;
    const { songCategory } = suggestFromPaste({ title: songTitle, raw: withoutChords(text) }, list.map((c) => c.name));
    if (songCategory) setCategories((current) => (current.length ? current : [songCategory]));
  };

  useEffect(() => {
    let live = true;
    bridge.lyrics
      .listSongCategories()
      .then((list) => {
        if (!live) return;
        setKnown(list);
        if (song) suggest(list, song.title, song.raw);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // Closing an empty form, or a song already saved, loses nothing.
  const unsaved = !saved && (title.trim() !== '' || raw.trim() !== '');
  useEffect(() => onUnsaved(unsaved), [unsaved]);

  // Songs the library already has under this title or hymnal number. A warning only: the operator may want the copy.
  useEffect(() => {
    if (saved) return undefined;
    let live = true;
    const timer = window.setTimeout(() => {
      const wanted = cleanSongTitle(title);
      bridge.lyrics
        .findSongMatches({ title: wanted.title, code: code.trim() || wanted.code })
        .then((found) => live && setMatches(found))
        .catch(() => live && setMatches([]));
    }, MATCH_DELAY_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [title, code, saved]);
  const sameTitle = matches.find((m) => m.by === 'title');
  const sameCode = sameTitle ? undefined : matches.find((m) => m.by === 'code');

  // What the song can go straight into, read again when a plan, a lineup or a setlist is opened or closed.
  const queuePlanId = useLive((s) => s.state.queuePlanId);
  const session = usePw((s) => (s.session ? `${s.session.id}:${s.session.name}` : ''));
  const lists = useOpenLists((s) => `${s.mass?.id}:${s.mass?.name}|${s.setlist?.id}:${s.setlist?.name}`);
  useEffect(() => {
    let live = true;
    readAddTargets(view).then((found) => live && setTargets(found)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [view, queuePlanId, session, lists]);
  const target = targets.find((x) => x.id === targetId) ?? targets[0] ?? null;
  const targetName = (x: AddTarget) => t(TARGET_LABEL[x.id], { name: x.name });

  // The saved song's title follows an edit made from here.
  const savedId = saved?.id ?? null;
  useEffect(() => {
    if (savedId === null) return undefined;
    drawer.current?.focus();
    return bridge.lyrics.onChanged((id) => {
      if (id !== savedId) return;
      bridge.lyrics.getHymn(id).then((now) => now && setSaved((s) => s && { ...s, title: now.title })).catch(() => undefined);
    });
  }, [savedId]);

  /** A title typed or pasted with its songbook number after it: the number goes to its own box. */
  const settleTitle = () => {
    const settled = cleanSongTitle(title);
    if (settled.title !== title) setTitle(settled.title);
    if (settled.code && !code.trim()) setCode(settled.code);
  };

  /** Words pasted into the empty box are read as a song: chords go into the words, and what the sheet names fills the empty fields. */
  const pasteSong = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (raw.trim()) return;
    const found = songFromPaste(e.clipboardData.getData('text'));
    if (!found) return;
    e.preventDefault();
    setRaw(found.raw);
    if (!title.trim()) setTitle(found.title);
    if (!artist.trim()) setArtist(found.artist);
    if (!code.trim()) setCode(found.code);
    if (!musicalKey) setMusicalKey(found.key);
    if (!language && found.language) setLanguage(found.language);
    setCapo(found.capo);
    suggest(known, found.title, found.raw);
  };

  const removeChords = () => {
    const after = withoutChords(raw);
    setRemoved({ before: raw, after });
    setRaw(after);
  };

  /** Brings a slide's words into view in the lyrics box. The slides hold the box's own lines, in the same order. */
  const goToSlide = (index: number) => {
    let at = 0;
    for (let i = 0; i <= index; i += 1) {
      const found = raw.indexOf(slides[i].lyricsText.split('\n')[0], at);
      if (found >= 0) at = i === index ? found : found + 1;
    }
    words.current?.goTo(at);
  };

  const save = async (addTo: AddTarget | null) => {
    setTried(true);
    setError(null);
    if (titleProblem) return titleBox.current?.focus();
    if (!categories.length) return document.getElementById('import-song-category')?.focus();
    if (!language) return document.getElementById('import-song-language')?.focus();
    if (sung === 0) return words.current?.focus();
    if (busy) return undefined;
    setBusy(addTo ? 'add' : 'save');
    const settled = cleanSongTitle(title);
    try {
      const { id } = await bridge.lyrics.importHymn({
        title: settled.title,
        composer: artist.trim(),
        language,
        musicalKey,
        hymnalCode: code.trim() || settled.code,
        songCategory: categories[0],
        categories,
        primaryCategory: scope,
        raw: slidesToSaved(slides),
      });
      let added: string | null = null;
      let problem: string | null = null;
      if (addTo) {
        const name = targetName(addTo);
        // The song is saved by now: a plan that cannot take it must not look like a save that failed.
        try {
          const slot = await addTo.add({ id, title: settled.title, categories, category: legacyCategoryFor(scope, categories[0]) });
          added = slot && slot !== settled.title ? t('imAddedSlot', { name, slot }) : t('imAddedTo', { name });
        } catch (err) {
          problem = t('imAddFailed', { name, error: errorText(err) });
        }
      }
      setSaved({ id, title: settled.title, added, problem });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
    return undefined;
  };

  const strip = (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs font-bold text-fg tabular-nums">{t('imSlides', { n: sung })}</span>
      {slides.map((slide, i) => {
        const chip = sectionChip(slide.stanzaType);
        return (
          <button
            key={i}
            type="button"
            onClick={() => goToSlide(i)}
            disabled={saved !== null}
            title={`${i + 1}. ${slide.stanzaType}${hasSungWords(slide.lyricsText) ? '' : ` (${t('ceBandOnly')})`}`}
            className={`min-w-8 rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold transition-colors ${SECTION_TONE[chip.kind]} ${FOCUS}`}
          >
            {slide.continuation ? '↳' : ''}
            {chip.label}
          </button>
        );
      })}
      {slides.length > sung && <span className="text-xs text-muted">{t('imBandSlides', { n: slides.length - sung })}</span>}
    </div>
  );

  return (
    <aside
      ref={drawer}
      tabIndex={-1}
      aria-label={t(song ? 'imTitle' : 'imPasteTitle')}
      data-import-drawer
      className="flex w-[clamp(380px,35vw,540px)] shrink-0 flex-col border-l border-line-strong bg-surface outline-none"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || saved) return;
        e.preventDefault();
        void save(null);
      }}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-fg">{t(song ? 'imTitle' : 'imPasteTitle')}</h2>
          {from && <p className="truncate text-xs text-muted">{t('imFrom', { site: from })}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label={t('imClose')} title={t('imClose')} className={`grid size-9 shrink-0 place-items-center rounded-md text-muted hover:bg-fg/10 hover:text-fg ${FOCUS}`}>
          <X size={17} aria-hidden />
        </button>
      </header>

      {saved ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          <div role="status" className="flex items-start gap-3 rounded-lg border border-ok/60 bg-ok/10 p-4">
            <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-ok" aria-hidden />
            <div className="min-w-0">
              <p className="text-base font-bold text-ok">{t('imSaved')}</p>
              <p className="text-sm break-words text-fg">{t('imSavedAs', { title: saved.title })}</p>
              {saved.added && <p className="text-sm break-words text-fg">{saved.added}</p>}
            </div>
          </div>
          {saved.problem && <Amber>{saved.problem}</Amber>}
          {strip}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setUi({ songForm: saved.id })} className={PLAIN}>
              <PenLine size={14} aria-hidden /> {t('imEditSong')}
            </button>
            <button type="button" onClick={() => setUi({ chordEditor: saved.id })} className={PLAIN}>
              <Guitar size={14} aria-hidden /> {t('ceTitle')}
            </button>
            <button type="button" onClick={onAnother} className={`${PRIMARY} col-span-2`}>
              <Search size={14} aria-hidden /> {t('imFindAnother')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          {song && <Amber>{t('imCheck')}</Amber>}
          {sameTitle && (
            <Amber>
              {t('imDuplicate')}{' '}
              <button type="button" onClick={() => setUi({ songForm: sameTitle.id })} className={LINK}>
                {t('imOpenIt')}
              </button>
            </Amber>
          )}
          {sameCode && (
            <Amber>
              {t('imDuplicateCode', { code: sameCode.hymnalCode, title: sameCode.title })}{' '}
              <button type="button" onClick={() => setUi({ songForm: sameCode.id })} className={LINK}>
                {t('imOpenIt')}
              </button>
            </Amber>
          )}

          <label className="flex flex-col gap-1.5">
            <span className={CAPTION}>
              {t('fieldTitle')} <span className="text-danger" aria-hidden>*</span>
            </span>
            <input
              ref={titleBox}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={settleTitle}
              aria-invalid={(titleProblem !== null && (tried || title.trim() !== '')) || undefined}
              className={`${FIELD} ${titleProblem && (tried || title.trim()) ? 'border-danger' : 'border-line-strong'}`}
            />
            {titleProblem && (tried || title.trim() !== '') && <span className="text-xs text-danger">{t(`imProblemTitle_${titleProblem}`)}</span>}
          </label>

          <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className={CAPTION}>{t('imArtist')}</span>
              <input maxLength={80} value={artist} onChange={(e) => setArtist(e.target.value)} className={`${FIELD} border-line-strong`} />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className={`${CAPTION} truncate`}>{t('fieldHymnalCode')}</span>
              <input maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} className={`${FIELD} border-line-strong`} />
            </label>
          </div>

          <CategorySelectGroup
            t={t}
            mode="form"
            required
            idPrefix="import-song"
            scope={scope}
            onScope={setScope}
            songCategory={categories[0] ?? ''}
            onSongCategory={(name) => setCategories(name ? [name] : [])}
            categoryList={categories}
            onCategories={setCategories}
            categories={known}
            invalid={tried && categories.length === 0}
          />

          <label className="flex flex-col gap-1.5">
            <span className={CAPTION}>
              {t('fieldLanguage')} <span className="text-danger" aria-hidden>*</span>
            </span>
            <select id="import-song-language" value={language} onChange={(e) => setLanguage(e.target.value as HymnLanguage | '')} className={`${FIELD} ${tried && !language ? 'border-danger' : 'border-line-strong'}`}>
              <option value="" disabled>
                {t('imChooseLanguage')}
              </option>
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {t(`lang_${l}`)}
                </option>
              ))}
            </select>
            {tried && !language && <span className="text-xs text-danger">{t('imChooseLanguage')}</span>}
          </label>

          {chords && (
            <div className="flex flex-col gap-2.5 rounded-lg border border-warn/50 bg-warn/10 p-3">
              <p className="flex items-start gap-2 text-sm font-semibold text-warn">
                <Guitar size={15} className="mt-0.5 shrink-0" aria-hidden /> {t('imChords')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className={CAPTION}>{t('fieldKey')}</span>
                <KeySelect value={musicalKey} onChange={setMusicalKey} none={t('keyNone')} label={t('fieldKey')} title={t('ceKeyHint')} className={`h-9 w-24 rounded-md border border-line-strong bg-surface-2 px-2 font-mono text-sm font-bold text-fg outline-none focus:border-accent ${FOCUS}`} />
                {capo > 0 && <span className="text-xs text-muted">{t('imCapo', { n: capo })}</span>}
                <button type="button" onClick={removeChords} className={`ml-auto flex h-9 items-center gap-1 rounded-md border border-line-strong bg-surface-2 px-3 text-xs font-bold text-fg hover:border-danger hover:text-danger ${FOCUS}`}>
                  <X size={13} aria-hidden /> {t('imRemoveChords')}
                </button>
              </div>
            </div>
          )}
          {removed && removed.after === raw && (
            <button type="button" onClick={() => { setRaw(removed.before); setRemoved(null); }} className={`flex w-fit items-center gap-1.5 rounded text-xs font-bold text-muted hover:text-accent ${FOCUS}`}>
              <Undo2 size={13} aria-hidden /> {t('imUndoRemove')}
            </button>
          )}

          <div className="flex flex-col gap-1.5">
            <span className={CAPTION}>
              {t('imLyrics')} <span className="text-danger" aria-hidden>*</span>
            </span>
            {/* The slides stay in view above a long song's words, so a section is one press away. */}
            {slides.length > 0 && <div className="sticky -top-4 z-10 -mx-4 border-b border-line bg-surface px-4 py-2">{strip}</div>}
            <ChordTextArea ref={words} value={raw} onChange={setRaw} onPaste={pasteSong} label={t('imLyrics')} tagged placeholder={t('imPasteHere')} minRows={8} invalid={tried && sung === 0} />
            {tried && sung === 0 && <span className="text-xs text-danger">{t('imProblemWords')}</span>}
            <p className="text-xs text-muted">{t('imLyricsHelp')}</p>
            {warnings.map((w) => (
              <p key={w} className="text-xs text-warn">{w}</p>
            ))}
          </div>
        </div>
      )}

      <footer className="flex shrink-0 flex-col gap-2.5 border-t border-line p-4 short:gap-2 short:py-3">
        {!saved && (
          <>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            {targets.length > 1 && target && (
              <label className="flex min-w-0 items-center gap-2">
                <span className={`${CAPTION} shrink-0`}>{t('imTarget')}</span>
                <select value={target.id} onChange={(e) => setTargetId(e.target.value as AddTarget['id'])} className={`h-9 min-w-0 flex-1 rounded-md border border-line-strong bg-surface-2 px-2 text-xs text-fg outline-none focus:border-accent ${FOCUS}`}>
                  {targets.map((x) => (
                    <option key={x.id} value={x.id}>
                      {targetName(x)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => void save(null)} disabled={busy !== null} className={`${PLAIN} shrink-0`}>
                {busy === 'save' && <Loader2 size={14} className="animate-spin" aria-hidden />} {t('imSave')}
              </button>
              <button type="button" onClick={() => target && void save(target)} disabled={busy !== null || !target} title={target ? targetName(target) : t('imNoTarget')} className={`${PRIMARY} flex-1`}>
                {busy === 'add' ? <Loader2 size={14} className="shrink-0 animate-spin" aria-hidden /> : <Plus size={14} strokeWidth={2.5} className="shrink-0" aria-hidden />}
                <span className="truncate">{target ? t('imSaveAdd', { name: target.name }) : t('imSaveAddNone')}</span>
              </button>
            </div>
            {!target && <p className="text-xs text-muted">{t('imNoTarget')}</p>}
          </>
        )}
        <p className="text-[11px] text-faint">{t('imLicence')}</p>
      </footer>
    </aside>
  );
}
