import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ImageIcon, Palette, RotateCcw, Sparkles, Upload, X } from 'lucide-react';
import {
  AUTO_SEASON,
  CARD_PRESETS,
  DEFAULT_OVERLAY,
  OVERLAY_MAX,
  OVERLAY_MIN,
  cardBackgroundForVerse,
  normalizeCardBackground,
  resolveCardBackdrop,
  setVerseBackground,
  applyToAllVerses,
  type CardBackground,
  type CardBackgroundChoice,
  type CardBackgroundType,
} from '../../shared/card-background.js';
import { normalizeReadingDisplay, type ReadingDisplay } from '../../shared/reading-display.js';
import type { Frame } from '../../shared/live.js';
import { bridge } from '../live/bridge';
import { NO_DRAG } from '../components/appRegion';
import { FramePreview } from '../output/ProjectorView';
import { getSlideImageUrl } from '../output/slideImage';
import type { MediaAsset } from '../media/types';
import { readingRowSlides } from './routing';
import type { PlannerT } from './strings';

const FOCUS = 'focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none';
const LABEL = 'text-xs font-bold tracking-wider text-fg/80 uppercase';
const chip = (on: boolean) =>
  `inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${FOCUS} ${on ? 'border-accent bg-accent text-on-accent shadow' : 'border-fg/20 bg-surface text-fg hover:border-fg/40'}`;

interface Props {
  t: PlannerT;
  /** The row's source id, `YYYY-MM-DD|Reading Type`. */
  sourceId: string;
  name: string;
  display: ReadingDisplay | undefined;
  onApply: (background: CardBackground | null) => void;
  onClose: () => void;
}

interface Slides {
  slides: Frame[];
  verses: (number | null)[];
  kind: 'verse' | 'part';
}

/**
 * Modify Background for one Holy Mass reading: Auto Season Theme, a liturgical preset or a picture from the Media Library, with the overlay
 * dimmer. When Show Full Text splits the reading into slides, the choice goes to all its verses or to the one verse picked. The preview is the
 * projector's own renderer, so what is seen here is what the congregation sees. Nothing is saved until Apply.
 */
export function CardBackgroundPicker({ t, sourceId, name, display, onApply, onClose }: Props) {
  const choice = normalizeReadingDisplay(display);
  const [draft, setDraft] = useState<CardBackground | null>(choice.cardBackground ?? null);
  const [loaded, setLoaded] = useState<Slides | null | 'none'>(null);
  const [scope, setScope] = useState<'all' | 'verse'>('all');
  const [slideIndex, setSlideIndex] = useState(0);
  // Custom Image opened before a picture is picked: the library shows, and the choice changes once one is clicked.
  const [imageTab, setImageTab] = useState(false);

  // The slides as they play with the draft background, rebuilt as the draft changes.
  const draftDisplay = useMemo<ReadingDisplay>(() => ({ ...choice, ...(draft ? { cardBackground: draft } : {}) }), [JSON.stringify(choice), JSON.stringify(draft)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let cancelled = false;
    const { cardBackground: _bg, ...plain } = draftDisplay;
    void readingRowSlides(sourceId, draft ? draftDisplay : plain)
      .then((read) => !cancelled && setLoaded(read ?? 'none'))
      .catch(() => !cancelled && setLoaded('none'));
    return () => {
      cancelled = true;
    };
  }, [sourceId, draftDisplay, draft]);

  const slides = loaded && loaded !== 'none' ? loaded : null;
  const verseSlides = slides ? slides.verses.map((verse, index) => ({ verse, index })).filter((s): s is { verse: number; index: number } => s.verse !== null) : [];
  const perVerseOn = verseSlides.length > 1;
  const index = Math.min(slideIndex, Math.max(0, (slides?.slides.length ?? 1) - 1));
  const verse = slides?.verses[index] ?? null;
  const editingVerse = scope === 'verse' && perVerseOn && verse !== null;
  const verseOwn = editingVerse && Boolean(draft?.perVerse?.[String(verse)]);
  const overrides = Object.keys(draft?.perVerse ?? {}).length;

  // What the controls show: the verse's background when one verse is being edited, else the reading's.
  const current: CardBackgroundChoice | null = editingVerse ? cardBackgroundForVerse(draft, verse) : draft ? cardBackgroundForVerse({ ...draft, perVerse: undefined }, null) : null;

  const put = (next: CardBackgroundChoice | null) => {
    if (editingVerse) setDraft(setVerseBackground(draft, verse!, next));
    else if (next === null) setDraft(null);
    // The reading's own background: kept with its verses' backgrounds unless the operator asked for all verses.
    else setDraft(normalizeCardBackground({ ...next, ...(draft?.perVerse ? { perVerse: draft.perVerse } : {}) }));
  };
  const patch = (fields: Partial<CardBackgroundChoice>) => {
    const base = current ?? { type: 'season' as CardBackgroundType, value: AUTO_SEASON, overlayOpacity: DEFAULT_OVERLAY };
    put({ ...base, ...fields });
  };

  // Escape closes without saving.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const preview = slides?.slides[index] ?? null;
  const unit = slides?.kind === 'part' ? 'cardBgStanza' : 'cardBgVerse';

  return createPortal(
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/75 p-4 pt-title-bar" style={NO_DRAG} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="card-bg-title" className="flex max-h-dialog w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-2xl" style={NO_DRAG}>
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 id="card-bg-title" className="text-lg font-bold tracking-tight text-fg">
            {t('cardBgTitle', { reading: name })}
          </h2>
          <button type="button" onClick={onClose} aria-label={t('cardBgCancel')} className={`grid size-9 place-items-center rounded-full hover:bg-fg/10 ${FOCUS}`}>
            <X size={16} aria-hidden />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-5 md:grid-cols-[1.15fr_1fr]">
          {/* The preview: the projector's own renderer, on the slide being edited. */}
          <section className="space-y-2">
            <span className={LABEL}>{t('cardBgPreview')}</span>
            <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-line bg-black" data-card-bg-preview>
              {preview ? <FramePreview frame={preview} /> : <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-white/80">{loaded === 'none' ? t('cardBgNoText') : '…'}</p>}
            </div>
            {perVerseOn && (
              <div role="listbox" aria-label={t('cardBgScopeVerse')} className="flex flex-wrap gap-1">
                {slides!.verses.map((v, i) => {
                  const own = v !== null && Boolean(draft?.perVerse?.[String(v)]);
                  return (
                    <button
                      key={i}
                      type="button"
                      role="option"
                      aria-selected={i === index}
                      onClick={() => setSlideIndex(i)}
                      className={`relative h-7 min-w-9 rounded-md border px-2 font-mono text-[11px] font-bold tabular-nums ${FOCUS} ${i === index ? 'border-accent bg-accent text-on-accent' : 'border-fg/20 bg-panel text-fg/85 hover:border-accent'}`}
                      title={v !== null ? t(unit, { n: v }) : undefined}
                    >
                      {v ?? '·'}
                      {own && <span aria-hidden className="absolute -top-1 -right-1 size-2.5 rounded-full border border-surface bg-gold" />}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-4">
            {perVerseOn && (
              <div className="space-y-1.5">
                <span className={LABEL}>{t('cardBgScope')}</span>
                <div role="radiogroup" aria-label={t('cardBgScope')} className="grid grid-cols-2 gap-1 rounded-full border border-fg/20 bg-panel-2 p-1">
                  {(['all', 'verse'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={scope === s}
                      onClick={() => {
                        setScope(s);
                        // "All verses in reading" means all of them: the verses' own backgrounds go, the reading's stays.
                        if (s === 'all' && draft?.perVerse) setDraft(applyToAllVerses(draft, cardBackgroundForVerse({ ...draft, perVerse: undefined }, null)));
                      }}
                      className={`h-9 rounded-full text-xs font-bold transition ${FOCUS} ${scope === s ? 'bg-accent text-on-accent shadow' : 'text-fg hover:bg-fg/10'}`}
                    >
                      {s === 'all' ? t('cardBgScopeAll') : verse !== null ? `${t('cardBgScopeVerse')} · ${verse}` : t('cardBgScopeVerse')}
                    </button>
                  ))}
                </div>
                {scope === 'verse' && overrides > 0 && <p className="text-[11px] text-muted">{t('cardBgClearsVerses', { count: overrides })}</p>}
                {editingVerse && (
                  <p className="flex items-center gap-2 text-[11px] text-muted">
                    {verseOwn ? t('cardBgVerseOwn') : t('cardBgVerseFollow')}
                    {verseOwn && (
                      <button type="button" className={chip(false)} onClick={() => put(null)}>
                        <RotateCcw size={13} aria-hidden />
                        {t('cardBgVerseFollow')}
                      </button>
                    )}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <span className={LABEL}>{t('cardBgSource')}</span>
              <div className="flex flex-wrap gap-1.5">
                {!editingVerse && (
                  <button type="button" className={chip(draft === null)} onClick={() => (setImageTab(false), setDraft(null))}>
                    <RotateCcw size={13} aria-hidden />
                    {t('cardBgPlanDefault')}
                  </button>
                )}
                <button type="button" className={chip(current?.type === 'season' && !imageTab)} onClick={() => (setImageTab(false), patch({ type: 'season', value: AUTO_SEASON }))}>
                  <Sparkles size={13} aria-hidden />
                  {t('cardBgSeason')}
                </button>
                <button type="button" className={chip(current?.type === 'preset' && !imageTab)} onClick={() => (setImageTab(false), patch({ type: 'preset', value: current?.type === 'preset' ? current.value : CARD_PRESETS[0].id }))}>
                  <Palette size={13} aria-hidden />
                  {t('cardBgPresets')}
                </button>
                <button type="button" className={chip(current?.type === 'image' || imageTab)} onClick={() => current?.type !== 'image' && setImageTab(true)}>
                  <ImageIcon size={13} aria-hidden />
                  {t('cardBgImage')}
                </button>
              </div>
              {current?.type === 'season' && <p className="text-[11px] text-muted">{t('cardBgSeasonHint')}</p>}
            </div>

            {current?.type === 'preset' && !imageTab && <PresetGrid value={current.value} onPick={(value) => patch({ type: 'preset', value })} />}

            {(current?.type === 'image' || imageTab) && (
              <ImagePicker t={t} value={current?.type === 'image' ? current.value : null} onPick={(src) => (setImageTab(false), patch({ type: 'image', value: src }))} />
            )}

            {current && (
              <label className="block space-y-1">
                <span className="flex items-center justify-between text-sm font-semibold">
                  {t('cardBgOverlay')}
                  <span className="font-mono text-xs">{Math.round(current.overlayOpacity * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={OVERLAY_MIN}
                  max={OVERLAY_MAX}
                  step={0.05}
                  value={current.overlayOpacity}
                  onChange={(e) => patch({ overlayOpacity: Number(e.target.value) })}
                  className="w-full accent-[var(--color-accent)]"
                  style={{ ...NO_DRAG, touchAction: 'pan-y' }}
                />
                <span className="block text-[11px] text-muted">{t('cardBgOverlayHint')}</span>
              </label>
            )}
          </section>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className={`h-9 rounded-full border border-fg/20 px-4 text-sm font-bold hover:border-fg/40 ${FOCUS}`}>
            {t('cardBgCancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(normalizeCardBackground(draft));
              onClose();
            }}
            className={`h-9 rounded-full bg-accent px-5 text-sm font-bold text-on-accent shadow ${FOCUS}`}
          >
            {t('cardBgApply')}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** The built-in liturgical backdrops as swatches, each drawn with its own CSS. */
function PresetGrid({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  return (
    <div role="listbox" aria-label="Liturgical presets" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {CARD_PRESETS.map((preset) => {
        const on = preset.id === value;
        return (
          <button
            key={preset.id}
            type="button"
            role="option"
            aria-selected={on}
            onClick={() => onPick(preset.id)}
            className={`relative aspect-video overflow-hidden rounded-md border-2 text-left transition ${FOCUS} ${on ? 'border-accent' : 'border-transparent hover:border-fg/40'}`}
            style={{ background: resolveCardBackdrop({ type: 'preset', value: preset.id, overlayOpacity: OVERLAY_MIN })!.css }}
          >
            <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">{preset.name}</span>
            {on && (
              <span className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent">
                <Check size={12} aria-hidden />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Pictures from the Media Library, with an import that picks the new picture in one step. */
function ImagePicker({ t, value, onPick }: { t: PlannerT; value: string | null; onPick: (src: string) => void }) {
  const [media, setMedia] = useState<MediaAsset[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void bridge.media
      .list()
      .then(setMedia)
      .catch(() => setMedia([]));
  }, []);
  const images = (media ?? []).filter((m) => m.mediaType === 'image');

  const importOne = async () => {
    setImporting(true);
    setError(null);
    try {
      const before = new Set((media ?? []).map((m) => m.id));
      const result = await bridge.media.importMedia(null);
      const list = await bridge.media.list();
      setMedia(list);
      const added = list.filter((m) => !before.has(m.id) && m.mediaType === 'image').sort((a, b) => b.id - a.id)[0];
      if (added) onPick(added.src);
      if (result.failed.length > 0) setError(result.failed.join(', '));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{t('cardBgImage')}</span>
        <button type="button" onClick={() => void importOne()} disabled={importing} className={chip(false)}>
          <Upload size={13} aria-hidden />
          {importing ? t('cardBgImporting') : t('cardBgImport')}
        </button>
      </div>
      {media !== null && images.length === 0 ? (
        <p className="rounded-lg border border-dashed border-fg/25 px-3 py-4 text-center text-sm text-fg/80">{t('cardBgNoImages')}</p>
      ) : (
        <div role="listbox" aria-label={t('cardBgImage')} className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto pr-1">
          {images.map((asset) => {
            const on = value === asset.src;
            return (
              <button
                key={asset.id}
                type="button"
                role="option"
                aria-selected={on}
                title={asset.filename}
                onClick={() => onPick(asset.src)}
                className={`relative aspect-video overflow-hidden rounded-md border-2 bg-black transition ${FOCUS} ${on ? 'border-accent' : 'border-transparent hover:border-fg/40'}`}
              >
                <img src={getSlideImageUrl(asset.thumbSrc ?? asset.src)} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
                {on && (
                  <span className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent">
                    <Check size={12} aria-hidden />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {!value && images.length > 0 && <p className="text-[11px] text-muted">{t('cardBgPickImage')}</p>}
      {error && (
        <p role="alert" className="text-xs font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
