import { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';
import type { TextAlign, TextFontFamily, TextStyle } from '../../shared/text-style';
import { normalizeHex, TEXT_COLORS, TEXT_FONT_GROUPS, TEXT_FONTS, TEXT_SIZES } from '../../shared/text-style.js';

const CONTROL = 'h-8 rounded-md border border-fg/15 bg-panel-2 px-2 text-xs text-fg outline-none focus:border-accent';
// One height and padding for every toolbar button, and no wrapping inside a button, so "Extra Large [80px]" stays on one line.
const SEG = 'flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-3 text-xs font-medium';
const segClass = (on: boolean) => `${SEG} ${on ? 'border-accent/50 bg-accent/15 text-accent' : 'border-fg/15 bg-panel-2 text-fg/75 hover:bg-fg/10 hover:text-fg'}`;
const swatchClass = (on: boolean) => `size-7 rounded-md border ${on ? 'border-accent ring-2 ring-accent/40' : 'border-fg/25'}`;
const ALIGN_ICON = { left: AlignLeft, center: AlignCenter, right: AlignRight };

/**
 * A colour control: preset swatches, a custom swatch that opens the native colour wheel, and a #HEX text box. The three stay
 * in step. A preset or the wheel fills the text box, and a valid code updates the swatch and the colour straight away.
 */
export function ColorField({
  label,
  value,
  presets,
  onChange,
  prefix,
  clearLabel,
  hint,
}: {
  label: string;
  value: string | undefined;
  presets: { label: string; hex: string }[];
  onChange: (hex: string | undefined) => void;
  prefix?: string;
  clearLabel?: string;
  /** A muted note beside the label, e.g. why the colour is not visible. */
  hint?: string;
}) {
  const wheel = useRef<HTMLInputElement>(null);
  // The text as typed. It can be incomplete while the operator types, so it is kept apart from the colour itself.
  const [draft, setDraft] = useState(value ?? '');

  useEffect(() => {
    // Only a change to the colour itself refills the text box. A valid code being typed is never overwritten.
    if (normalizeHex(draft) !== (value ?? null)) setDraft(value ?? '');
  }, [value]);

  /** A bare 3- or 6-digit code gets its # as it is typed or pasted, so 1a2b3c becomes #1a2b3c. */
  const onDraft = (raw: string) => {
    const text = /^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw.trim()) ? `#${raw.trim()}` : raw;
    setDraft(text);
    const hex = normalizeHex(text);
    if (hex) onChange(hex);
  };

  const invalid = draft.trim() !== '' && !normalizeHex(draft);
  const custom = Boolean(value) && !presets.some((p) => p.hex === value);

  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {prefix && <span className="mr-1 text-[11px] font-semibold tracking-wider uppercase text-muted">{prefix}</span>}
      {hint && <span className="mr-1 text-[11px] text-muted italic">{hint}</span>}
      {presets.map((p) => (
        <button
          key={p.hex}
          type="button"
          aria-label={p.label}
          title={p.label}
          aria-pressed={value === p.hex}
          onClick={() => onChange(p.hex)}
          className={swatchClass(value === p.hex)}
          style={{ backgroundColor: p.hex }}
        />
      ))}
      <button
        type="button"
        aria-label={`Open the colour wheel: ${label.toLowerCase()}`}
        title="Choose any colour"
        onClick={() => wheel.current?.click()}
        className={swatchClass(custom)}
        style={{ background: custom && value ? value : 'conic-gradient(#ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)' }}
      />
      {/* The native colour wheel opens from the swatch above. The input itself is hidden. */}
      <input
        ref={wheel}
        type="color"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        value={value?.toLowerCase() ?? '#ffffff'}
        onChange={(e) => onChange(normalizeHex(e.target.value) ?? undefined)}
      />
      <input
        type="text"
        aria-label={`${label} hex code`}
        aria-invalid={invalid}
        placeholder={clearLabel ?? 'None'}
        maxLength={7}
        spellCheck={false}
        value={draft}
        onChange={(e) => onDraft(e.target.value)}
        className={`${CONTROL} w-24 font-mono uppercase ${invalid ? 'border-danger text-danger' : ''}`}
      />
      {invalid && <span className="text-xs text-danger">Use #RGB or #RRGGBB</span>}
      {clearLabel && value && (
        <button type="button" onClick={() => onChange(undefined)} className="ml-1 rounded-full border border-fg/15 bg-fg/5 px-2.5 py-0.5 text-xs font-medium text-muted transition hover:bg-fg/10 hover:text-fg">
          {clearLabel}
        </button>
      )}
    </div>
  );
}

/**
 * The typography row: font, size, alignment and text colour. `style` is the current choice, and `onChange` receives the
 * fields that changed. An unset font shows as "Default", which is the projector's own face.
 */
/** Smallest and largest custom sizes. The main process keeps only sizes in this range (text-style.js). */
const SIZE_MIN = 20;
const SIZE_MAX = 200;

/**
 * The custom size box. It keeps what is typed, so a number can be entered digit by digit. A value outside
 * the range is shown but not applied until it is in range, and an empty box means Default.
 */
function SizeInput({ value, onChange }: { value: number | undefined; onChange: (px: number | undefined) => void }) {
  const [draft, setDraft] = useState(value ? String(value) : '');

  // A preset click, or a saved style, changes the size from outside. The box shows it unless it already matches.
  useEffect(() => {
    setDraft((current) => (Number(current) === (value ?? 0) ? current : value ? String(value) : ''));
  }, [value]);

  const change = (text: string) => {
    setDraft(text);
    if (text.trim() === '') {
      onChange(undefined);
      return;
    }
    const px = Number(text);
    if (Number.isInteger(px) && px >= SIZE_MIN && px <= SIZE_MAX) onChange(px);
  };

  return (
    <span className="relative inline-flex shrink-0 items-center">
      <input
        type="number"
        inputMode="numeric"
        aria-label="Custom font size in pixels"
        title="Custom size in pixels (20 to 200)"
        min={SIZE_MIN}
        max={SIZE_MAX}
        placeholder="Auto"
        value={draft}
        onChange={(e) => change(e.target.value)}
        // Typing in the box must not trigger the operator's global shortcuts (arrows, space, numbers).
        onKeyDown={(e) => e.stopPropagation()}
        onBlur={() => {
          // Leaves an out-of-range entry without applying it: the box goes back to the size in use.
          const px = Number(draft);
          if (draft.trim() !== '' && !(Number.isInteger(px) && px >= SIZE_MIN && px <= SIZE_MAX)) setDraft(value ? String(value) : '');
        }}
        className="h-8 w-24 rounded-md border border-fg/15 bg-panel-2 pr-8 pl-3 text-xs text-fg outline-none focus:border-accent"
      />
      {/* The unit, so the number reads as a size on the 1920 slide and not as a percentage. */}
      <span aria-hidden className="pointer-events-none absolute right-2.5 text-[11px] font-medium text-muted">px</span>
    </span>
  );
}

export function StyleToolbar({ style, onChange }: { style: TextStyle; onChange: (patch: TextStyle) => void }) {
  return (
    <div role="toolbar" aria-label="Text formatting" className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-fg/[0.03] p-2">
      <select
        aria-label="Font family"
        value={style.fontFamily ?? ''}
        onChange={(e) => onChange({ fontFamily: (e.target.value || undefined) as TextFontFamily | undefined })}
        className={CONTROL}
      >
        <option value="">Default</option>
        {TEXT_FONT_GROUPS.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.keys.map((key) => (
              <option key={key} value={key}>{TEXT_FONTS[key].label}</option>
            ))}
          </optgroup>
        ))}
      </select>

      <div role="group" aria-label="Font size" className="flex flex-wrap items-center gap-1">
        <button type="button" aria-pressed={!style.fontSize} onClick={() => onChange({ fontSize: undefined })} className={segClass(!style.fontSize)}>
          Default
        </button>
        {TEXT_SIZES.map((size) => (
          <button
            key={size.key}
            type="button"
            aria-pressed={style.fontSize === size.px}
            onClick={() => onChange({ fontSize: size.px })}
            className={segClass(style.fontSize === size.px)}
          >
            {size.label} [{size.px}px]
          </button>
        ))}
        {/* A custom size, in pixels on the 1920 slide. Only sizes the main process keeps (20 to 200) are applied. */}
        <SizeInput value={style.fontSize} onChange={(px) => onChange({ fontSize: px })} />
      </div>

      <div role="group" aria-label="Alignment" className="flex shrink-0 gap-1">
        {(['left', 'center', 'right'] as TextAlign[]).map((align) => {
          const Icon = ALIGN_ICON[align];
          const on = (style.textAlign ?? 'center') === align;
          return (
            <button key={align} type="button" aria-label={`Align ${align}`} aria-pressed={on} onClick={() => onChange({ textAlign: align })} className={`${segClass(on)} w-9 justify-center px-0`}>
              <Icon size={14} aria-hidden />
            </button>
          );
        })}
      </div>

      <ColorField label="Text colour" value={style.textColor} presets={TEXT_COLORS} onChange={(hex) => onChange({ textColor: hex })} />
    </div>
  );
}
