import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, EyeOff, Guitar, Loader2, Minus, Plus, Trash2, X } from 'lucide-react';
import {
  BAND_PARTS,
  addBandSlide,
  canRemoveSlide,
  capoKey,
  capoView,
  chordsChanged,
  chordsToSave,
  editSlide,
  openChords,
  removeBandSlide,
  setSongKey,
  transposeSong,
  type ChordEditorState,
  type ChordSlide,
} from '../../../shared/chord-editor.js';
import { hasSungWords } from '../../../shared/chords.js';
import { MAX_CUE } from '../../../shared/chordpro.js';
import { parseKey, transposeLabel } from '../../../shared/setlist-tools.js';
import { bridge } from '../../live/bridge';
import { confirmDialog, isAppDialogOpen } from '../../components/AppDialog';
import { NO_DRAG } from '../../components/appRegion';
import { SECTION_BADGE, sectionTone } from '../sectionTone';
import { useLyT, type LyT } from '../strings';
import type { Hymn } from '../types';
import { ChordTextArea } from './ChordTextArea';
import { KeySelect } from './KeySelect';
import { LeadSheet } from './LeadSheet';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const FOCUS = 'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none';
const CAPTION = 'text-[11px] font-semibold tracking-wider text-muted uppercase';
const SELECT = `h-9 rounded-md border border-line-strong bg-surface-2 px-2 text-sm text-fg outline-none focus:border-accent ${FOCUS}`;
const STEP = `grid size-9 place-items-center border-line-strong bg-surface-2 text-fg transition hover:bg-fg/10 hover:text-accent disabled:pointer-events-none disabled:opacity-40 ${FOCUS}`;
const BTN = `h-9 rounded-md border px-4 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;

/** What the preview shows: the chords or the words alone, and the shapes for a capo. Nothing here changes the song. */
function ChordSets({ shown, onShown, capo, onCapo, musicalKey, t }: { shown: boolean; onShown: (on: boolean) => void; capo: number; onCapo: (fret: number) => void; musicalKey: string; t: LyT }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);
  return (
    <div
      ref={wrap}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`${BTN} flex items-center gap-1.5 !px-3 ${capo > 0 || !shown ? 'border-info/60 bg-info/10 text-info' : 'border-line-strong bg-surface-2 text-fg hover:bg-fg/10'}`}>
        {shown ? <Guitar size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}
        {t('ceSets')}
        {capo > 0 && <span className="font-mono">· {t('ceCapo')} {capo}</span>}
        <ChevronDown size={13} aria-hidden className={`transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute top-full right-0 z-10 mt-1.5 flex w-72 flex-col gap-3 rounded-lg border border-line-strong bg-surface p-3 shadow-2xl shadow-black/50">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-fg">
            <input type="checkbox" checked={shown} onChange={(e) => onShown(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
            {t('ceShow')}
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={CAPTION}>{t('ceCapo')}</span>
            <select value={capo} onChange={(e) => onCapo(Number(e.target.value))} disabled={!parseKey(musicalKey)} className={SELECT}>
              <option value={0}>{t('ceNoCapo')}</option>
              {[1, 2, 3, 4, 5, 6, 7].map((fret) => (
                <option key={fret} value={fret}>
                  {t('ceCapoFret', { n: fret, key: capoKey(fret, musicalKey) })}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted">{t('ceCapoHint')}</p>
        </div>
      )}
    </div>
  );
}

/** One slide on the left: its section, its words with their chords, and a note for the band. */
function SlideCard({ slide, n, current, onCurrent, onText, onCue, onRemove, t }: { slide: ChordSlide; n: number; current: boolean; onCurrent: () => void; onText: (text: string) => void; onCue: (cue: string) => void; onRemove: () => void; t: LyT }) {
  const band = !slide.sung && !hasSungWords(slide.text);
  const [noting, setNoting] = useState(false);
  return (
    <li className={`flex flex-col gap-2 rounded-lg border bg-panel p-3 transition-colors ${current ? 'border-accent/60' : 'border-line'}`} onFocus={onCurrent} data-chord-slide={slide.key}>
      <div className="flex min-h-6 items-center gap-2">
        <span className={`${SECTION_BADGE} ${sectionTone(slide.stanzaType)}`}>{slide.stanzaType}</span>
        <span className="text-xs text-faint tabular-nums">{t('ceSlideOf', { n })}</span>
        {band && <span className="text-xs text-muted">· {t('ceBandOnly')}</span>}
        {canRemoveSlide(slide) && (
          <button type="button" onClick={onRemove} aria-label={`${t('ceRemoveSlide')}: ${slide.stanzaType}`} title={t('ceRemoveSlide')} className={`-my-1.5 ml-auto grid size-9 place-items-center rounded text-muted hover:bg-fg/10 hover:text-danger ${FOCUS}`}>
            <Trash2 size={13} aria-hidden />
          </button>
        )}
      </div>
      {band && <p className="text-xs text-muted">{t('ceBandHint')}</p>}
      <ChordTextArea value={slide.text} onChange={onText} label={t('ceWords', { n, part: slide.stanzaType })} placeholder={band ? 'C  G  D' : undefined} minRows={band ? 1 : 2} />
      {band || slide.cue || noting ? (
        <label className="flex flex-col gap-1">
          <span className={CAPTION}>{t('ceCue')}</span>
          <input
            autoFocus={noting && !slide.cue}
            value={slide.cue}
            maxLength={MAX_CUE}
            onChange={(e) => onCue(e.target.value)}
            onBlur={() => setNoting(false)}
            placeholder={t('ceCuePlaceholder')}
            className="h-9 rounded-md border border-line-strong bg-surface-2 px-3 text-sm text-fg italic outline-none placeholder:text-faint focus:border-accent"
          />
        </label>
      ) : (
        <button type="button" onClick={() => setNoting(true)} className={`flex w-fit items-center gap-1 rounded text-xs font-semibold text-muted hover:text-accent ${FOCUS}`}>
          <Plus size={12} aria-hidden /> {t('ceAddCue')}
        </button>
      )}
    </li>
  );
}

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 pt-title-bar backdrop-blur-sm" style={NO_DRAG} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex h-[min(1100px,100%)] w-full max-w-[1280px] flex-col min-[1800px]:max-w-[1560px] overflow-hidden rounded-xl border border-line-strong bg-surface shadow-2xl">
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * The Chord Editor: the song's slides with their chords on the left, and on the right the lead sheet the band reads, drawn again on every
 * letter. Transpose moves every chord of the song and its key together. Saving writes the song on this computer only: chords are never sent
 * to the website, and the projector never shows them.
 */
export function ChordEditorModal({ hymnId, onClose }: { hymnId: number; onClose: () => void }) {
  const t = useLyT();
  const [hymn, setHymn] = useState<Hymn | null>(null);
  const [state, setState] = useState<ChordEditorState | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [shown, setShown] = useState(true);
  /** Which half shows on a window too narrow for both (below 1100px). Wider, both do. */
  const [pane, setPane] = useState<'edit' | 'preview'>('edit');
  const [capo, setCapo] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const slides = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let live = true;
    bridge.lyrics
      .getHymn(hymnId)
      .then((song) => {
        if (!live) return;
        if (!song || song.deletedAt) return setError(t('ceMissing'));
        setHymn(song);
        setState(openChords(song));
      })
      .catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [hymnId]);

  // Focus goes back where it was when the editor closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.();
  }, []);

  const change = (next: (s: ChordEditorState) => ChordEditorState) => {
    setError(null);
    setState((s) => (s ? next(s) : s));
  };

  const close = async () => {
    if (saving) return;
    if (hymn && state && chordsChanged(state, hymn) && !(await confirmDialog(t('ceDiscard')))) return;
    onClose();
  };

  const save = async () => {
    if (!state || !hymn || saving) return;
    setSaving(true);
    setError(null);
    try {
      await bridge.lyrics.saveChords(hymn.id, chordsToSave(state));
      onClose();
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isAppDialogOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        void close();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The preview keeps the slide being edited in view.
  useEffect(() => {
    if (current) preview.current?.querySelector(`[data-sheet="${current}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [current, pane]);

  const addSlide = (part: string) => {
    if (!state) return;
    const added = addBandSlide(state, part, current);
    setState(added.state);
    setCurrent(added.key);
    requestAnimationFrame(() => slides.current?.querySelector<HTMLTextAreaElement>(`[data-chord-slide="${added.key}"] textarea`)?.focus());
  };

  const title = hymn ? t('ceOpen', { title: hymn.title }) : t('ceTitle');
  const moved = state ? transposeLabel(state.semitones) : '';

  return (
    <Shell title={title} onClose={() => void close()}>
      {/* Cancel and Save keep the top-right corner of the dialog at every width. Below 1100px the key and transpose tools, with the switch between
          the two halves, are a row of their own under them. */}
      <header data-chord-header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-line px-5 py-3 short:py-2.5">
        <div className="min-w-0 flex-1">
          <p className={CAPTION}>{t('ceTitle')}</p>
          <h2 title={hymn?.title} className="truncate text-lg font-bold text-fg">{hymn?.title ?? '…'}</h2>
        </div>
        {state && (
          <div className="flex min-w-0 items-center gap-x-4 gap-y-2 max-[1099px]:order-last max-[1099px]:w-full max-[1099px]:flex-wrap">
            <div role="tablist" aria-label={t('ceTitle')} className="mr-auto inline-flex rounded-lg border border-line-strong bg-surface-2 p-0.5 min-[1100px]:hidden">
              {(['edit', 'preview'] as const).map((id) => (
                <button key={id} type="button" role="tab" id={`chord-tab-${id}`} data-chord-pane={id} aria-selected={pane === id} aria-controls={`chord-pane-${id}`} onClick={() => setPane(id)} className={`h-9 rounded-md px-3 text-xs font-bold whitespace-nowrap transition ${FOCUS} ${pane === id ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}>
                  {t(id === 'edit' ? 'ceTabEdit' : 'ceTabPreview')}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2">
              <span className={CAPTION}>{t('fieldKey')}</span>
              <KeySelect value={state.musicalKey} onChange={(key) => change((s) => setSongKey(s, key))} none={t('keyNone')} label={t('fieldKey')} title={t('ceKeyHint')} className={`${SELECT} w-24 font-mono font-bold`} />
            </label>
            <div role="group" aria-label={t('ceTranspose')} className="flex items-center gap-2">
              <span className={CAPTION}>{t('ceTranspose')}</span>
              <div className="flex">
                <button type="button" onClick={() => change((s) => transposeSong(s, -1))} aria-label={t('ceDown')} title={t('ceDown')} className={`${STEP} rounded-l-md border`}>
                  <Minus size={14} aria-hidden />
                </button>
                <output aria-live="polite" className="grid h-9 w-10 place-items-center border-y border-line-strong bg-surface-2 font-mono text-xs font-bold text-accent tabular-nums">
                  {moved || '0'}
                </output>
                <button type="button" onClick={() => change((s) => transposeSong(s, 1))} aria-label={t('ceUp')} title={t('ceUp')} className={`${STEP} rounded-r-md border`}>
                  <Plus size={14} aria-hidden />
                </button>
              </div>
            </div>
            <ChordSets shown={shown} onShown={setShown} capo={capo} onCapo={setCapo} musicalKey={state.musicalKey} t={t} />
          </div>
        )}
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => void close()} disabled={saving} className={`${BTN} border-line-strong bg-surface-2 text-fg hover:bg-fg/10`}>
            {t('cancel')}
          </button>
          <button type="button" onClick={() => void save()} disabled={!state || saving} className={`${BTN} border-accent bg-accent text-on-accent hover:brightness-110`}>
            {saving ? t('saving') : t('imSave')}
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="flex items-start justify-between gap-3 border-b border-danger/50 bg-danger/10 px-5 py-2.5 text-sm text-danger">
          {error}
          <button type="button" onClick={() => setError(null)} aria-label={t('close')} className={`shrink-0 rounded ${FOCUS}`}>
            <X size={15} aria-hidden />
          </button>
        </p>
      )}

      {!state && !error && (
        <p className="grid flex-1 place-items-center text-sm text-muted">
          <span className="flex items-center gap-2">
            <Loader2 size={16} className="animate-spin" aria-hidden /> {t('ceLoading')}
          </span>
        </p>
      )}

      {state && (
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] min-[1100px]:grid-cols-2">
          <section id="chord-pane-edit" aria-label={t('ceSlides')} className={`flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto border-line p-4 min-[1100px]:border-r ${pane === 'edit' ? '' : 'max-[1099px]:hidden'}`}>
            <div>
              <h3 className={CAPTION}>{t('ceSlides')}</h3>
              <p className="mt-1 text-xs text-muted">{t('ceSlidesHint')}</p>
            </div>
            <ol ref={slides} className="flex flex-col gap-3">
              {state.slides.map((slide, i) => (
                <SlideCard
                  key={slide.key}
                  slide={slide}
                  n={i + 1}
                  current={current === slide.key}
                  onCurrent={() => setCurrent(slide.key)}
                  onText={(text) => change((s) => editSlide(s, slide.key, { text }))}
                  onCue={(cue) => change((s) => editSlide(s, slide.key, { cue }))}
                  onRemove={() => change((s) => removeBandSlide(s, slide.key))}
                  t={t}
                />
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-line-strong p-3">
              <span className="text-xs text-muted">{t('ceAddSlide')}</span>
              {BAND_PARTS.map((part) => (
                <button key={part} type="button" onClick={() => addSlide(part)} className={`flex h-9 items-center gap-1 rounded-md border border-line-strong bg-surface-2 px-3 text-xs font-semibold text-fg hover:border-accent hover:text-accent ${FOCUS}`}>
                  <Plus size={12} aria-hidden /> {part}
                </button>
              ))}
            </div>
          </section>

          <section id="chord-pane-preview" aria-label={t('cePreview')} className={`flex min-h-0 min-w-0 flex-col bg-canvas ${pane === 'preview' ? '' : 'max-[1099px]:hidden'}`}>
            <div className="shrink-0 border-b border-line px-5 py-3">
              <h3 className={`${CAPTION} flex flex-wrap items-center gap-2`}>
                {t('cePreview')}
                {state.musicalKey && <span className="font-mono text-warn">{t('keyMeta', { key: state.musicalKey })}</span>}
                {capo > 0 && <span className="font-mono text-info normal-case">{t('ceCapoFret', { n: capo, key: capoKey(capo, state.musicalKey) })}</span>}
              </h3>
              <p className="mt-1 text-xs text-muted">{t('cePreviewHint')}</p>
            </div>
            <div ref={preview} data-lead-sheet className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 text-lg text-fg">
              {state.slides.map((slide) => (
                <div key={slide.key} data-sheet={slide.key} className={`flex flex-col gap-1.5 border-l-2 pl-3 transition-colors ${current === slide.key ? 'border-accent' : 'border-line'}`}>
                  <span className={`${SECTION_BADGE} ${sectionTone(slide.stanzaType)}`}>{slide.stanzaType}</span>
                  {slide.cue.trim() && shown && <p className="text-sm text-muted italic">{slide.cue}</p>}
                  <LeadSheet text={capoView(slide.text, capo, state.musicalKey)} chords={shown} />
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </Shell>
  );
}
