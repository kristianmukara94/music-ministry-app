import { useEffect, useState } from 'react';
import { Minus, Paintbrush, Plus } from 'lucide-react';
import { bridge } from '../live/bridge';
import {
  clampVerseRange,
  defaultDisplayMode,
  normalizeReadingDisplay,
  rangePresets,
  rangeReference,
  rangeText,
  readingUnits,
  unitBounds,
  type ReadingDisplay,
  type VerseBounds,
  type VerseRange,
} from '../../shared/reading-display.js';
import { describeCardBackground, type CardBackground } from '../../shared/card-background.js';
import { CardBackgroundPicker } from './CardBackgroundPicker';
import { PsalmResponseNotice } from './PsalmResponseNotice';
import type { PlannerT } from './strings';

interface Props {
  t: PlannerT;
  /** The row's source id, `YYYY-MM-DD|Reading Type`: the saved reading the range is picked from. */
  sourceId: string;
  /** The reading's name in the plan's language, for the controls' labels. */
  name: string;
  display: ReadingDisplay | undefined;
  disabled?: boolean;
  onChange: (display: ReadingDisplay) => void;
}

interface Loaded {
  citation: string;
  kind: 'verse' | 'part';
  bounds: VerseBounds | null;
}

/**
 * A Holy Mass reading slot's display choice, under its title in the planner: the reference only (the default), or Show Full Text with quick
 * ranges (All, 1–2, 1–3, 2–4) and Start / End steppers. The bounds come from the reading saved in the Lectionary: its verse numbers, or its
 * stanzas when it has none. Only the choice is saved with the plan; the words stay in the Lectionary.
 */
export function ReadingDisplayControl({ t, sourceId, name, display, disabled = false, onChange }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [picking, setPicking] = useState(false);
  const choice = normalizeReadingDisplay(display);
  // The slot's background rides with every display change, so switching Show Full Text or the range never drops it.
  const bg = choice.cardBackground ? { cardBackground: choice.cardBackground } : {};
  const withBackground = (background: CardBackground | null): ReadingDisplay => {
    const { cardBackground: _old, ...rest } = choice;
    return background ? { ...rest, cardBackground: background } : rest;
  };
  const full = choice.displayMode === 'fullText';
  const [date, readingType] = sourceId.split('|');

  useEffect(() => {
    if (!full) return;
    let cancelled = false;
    void bridge.lectionary
      .getDay(date)
      .then((day) => {
        if (cancelled) return;
        const row = day.readings.find((r) => r.readingType === readingType);
        const parsed = readingUnits(row?.rawText ?? '');
        setLoaded({ citation: row?.citation.trim() ?? '', kind: parsed.kind, bounds: unitBounds(parsed) });
      })
      .catch(() => !cancelled && setLoaded({ citation: '', kind: 'verse', bounds: null }));
    return () => {
      cancelled = true;
    };
  }, [full, date, readingType]);

  const bounds = loaded?.bounds ?? null;
  const range = full && bounds ? clampVerseRange(choice.verseRange, bounds) : null;
  const verse = loaded?.kind !== 'part';
  const setRange = (next: VerseRange | null) => {
    const fitted = next && bounds ? clampVerseRange(next, bounds) : null;
    onChange(fitted ? { displayMode: 'fullText', verseRange: fitted, ...bg } : { displayMode: 'fullText', ...bg });
  };
  const current = range ?? (bounds ? { start: bounds.min, end: bounds.max } : null);
  // A step moves one end; the other end moves with it rather than let the range turn round.
  const step = (end: 'start' | 'end', delta: number) => {
    if (!current) return;
    const value = current[end] + delta;
    setRange(end === 'start' ? { start: value, end: Math.max(value, current.end) } : { start: Math.min(value, current.start), end: value });
  };

  const switchId = `reading-full-${sourceId}`;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5" onClick={(e) => e.stopPropagation()}>
      <label htmlFor={switchId} className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-bold text-fg/85">
        <button
          id={switchId}
          type="button"
          role="switch"
          aria-checked={full}
          disabled={disabled}
          onClick={() => onChange(full ? { displayMode: defaultDisplayMode(readingType), ...bg } : { displayMode: 'fullText', ...(choice.verseRange ? { verseRange: choice.verseRange } : {}), ...bg })}
          className={`relative h-4 w-7 shrink-0 rounded-full transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-40 ${full ? 'bg-accent' : 'bg-fg/25'}`}
        >
          <span aria-hidden className={`absolute top-0.5 left-0.5 size-3 rounded-full transition-transform ${full ? 'translate-x-3 bg-on-accent' : 'bg-fg'}`} />
        </button>
        {t('readingShowFullText')}
      </label>

      {!full && <span className="text-[11px] text-muted">{t(defaultDisplayMode(readingType) === 'response' ? 'readingReferenceResponse' : 'readingReferenceOnly')}</span>}

      <button
        type="button"
        disabled={disabled}
        onClick={() => setPicking(true)}
        title={choice.cardBackground ? describeCardBackground(choice.cardBackground) : t('cardBgSummaryNone')}
        className={`inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-bold transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-40 ${
          choice.cardBackground ? 'border-gold/60 text-gold' : 'border-fg/20 text-fg/85 hover:border-accent hover:text-accent'
        }`}
      >
        <Paintbrush size={12} aria-hidden />
        {t('cardBgModify')}
        {choice.cardBackground?.perVerse && <span className="font-mono tabular-nums">· {Object.keys(choice.cardBackground.perVerse).length}</span>}
      </button>
      {picking && <CardBackgroundPicker t={t} sourceId={sourceId} name={name} display={choice} onApply={(background) => onChange(withBackground(background))} onClose={() => setPicking(false)} />}

      {full && loaded && !bounds && <span className="text-[11px] text-muted">{t('readingNoUnits')}</span>}

      {full && bounds && (
        <>
          <div role="group" aria-label={t('readingRangeGroup', { reading: name })} className="flex flex-wrap gap-1">
            {rangePresets(bounds).map((preset) => {
              const on = preset.range ? range?.start === preset.range.start && range?.end === preset.range.end : range === null;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={on}
                  disabled={disabled}
                  onClick={() => setRange(preset.range)}
                  className={`h-6 rounded-full border px-2.5 font-mono text-[11px] font-bold tabular-nums transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-40 ${
                    on ? 'border-accent bg-accent text-on-accent' : 'border-fg/20 bg-panel text-fg/85 hover:border-accent hover:text-accent'
                  }`}
                >
                  {preset.range ? preset.label : t('readingAll')}
                </button>
              );
            })}
          </div>
          {current && (
            <div className="flex flex-wrap items-center gap-2">
              <Stepper
                label={t(verse ? 'readingStartVerse' : 'readingStartStanza')}
                value={current.start}
                disabled={disabled}
                canDown={current.start > bounds.min}
                canUp={current.start < bounds.max}
                onStep={(d) => step('start', d)}
              />
              <Stepper
                label={t(verse ? 'readingEndVerse' : 'readingEndStanza')}
                value={current.end}
                disabled={disabled}
                canDown={current.end > bounds.min}
                canUp={current.end < bounds.max}
                onStep={(d) => step('end', d)}
              />
            </div>
          )}
          <span className="text-[11px] text-muted" aria-live="polite">
            {range
              ? `${t(verse ? 'readingVersesShown' : 'readingStanzasShown', { range: rangeText(range) })}${verse && loaded?.citation ? ` · ${rangeReference(loaded.citation, range)}` : ''}`
              : t('readingAllShown')}
          </span>
        </>
      )}

      {/* The psalm's response has the row under the controls to itself. */}
      {!full && defaultDisplayMode(readingType) === 'response' && <PsalmResponseNotice t={t} date={date} readingType={readingType} display={choice} disabled={disabled} />}
    </div>
  );
}

function Stepper({ label, value, disabled, canDown, canUp, onStep }: { label: string; value: number; disabled: boolean; canDown: boolean; canUp: boolean; onStep: (delta: number) => void }) {
  const button = 'grid size-6 place-items-center rounded text-muted hover:text-accent disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none';
  return (
    <span role="group" aria-label={label} className="inline-flex items-center gap-1 rounded-md border border-fg/15 bg-panel pl-2 text-[11px] font-semibold text-muted">
      {label}
      <button type="button" className={button} disabled={disabled || !canDown} aria-label={`${label} −1`} onClick={() => onStep(-1)}>
        <Minus size={12} aria-hidden />
      </button>
      <output className="min-w-6 text-center font-mono text-xs font-bold text-fg tabular-nums" aria-live="polite">
        {value}
      </output>
      <button type="button" className={button} disabled={disabled || !canUp} aria-label={`${label} +1`} onClick={() => onStep(1)}>
        <Plus size={12} aria-hidden />
      </button>
    </span>
  );
}
