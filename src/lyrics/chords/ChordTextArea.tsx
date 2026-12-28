import { forwardRef, useImperativeHandle, useMemo, useRef, type ClipboardEvent } from 'react';
import { highlightPieces } from '../../../shared/chord-editor.js';

// The box and its coloured layer must wrap at exactly the same letter, so both take every one of these.
const TYPE = 'col-start-1 row-start-1 m-0 w-full min-w-0 border-0 px-3 py-2.5 font-mono text-sm leading-[1.7] break-words whitespace-pre-wrap [tab-size:4]';
const PIECE = { chord: 'rounded-[3px] bg-warn/15 text-warn', tag: 'rounded-[3px] bg-info/10 text-info', cue: 'text-muted italic' } as const;

export interface ChordTextAreaHandle {
  focus(): void;
  /** Puts the caret at a letter of the text and brings that line into view. */
  goTo(index: number): void;
}

/**
 * A lyrics box that shows its chords in amber as they are typed: [C] in the words, or a line of chords. With `tagged`, the section tags
 * ([Verse 1], [Chorus]) stand out too. A plain text box lies over a coloured copy of the same text and grows with it, so typing, undo,
 * selection and the screen reader are the browser's own.
 */
export const ChordTextArea = forwardRef<ChordTextAreaHandle, {
  value: string;
  onChange: (value: string) => void;
  label: string;
  tagged?: boolean;
  placeholder?: string;
  minRows?: number;
  invalid?: boolean;
  onFocus?: () => void;
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
}>(function ChordTextArea({ value, onChange, label, tagged = false, placeholder, minRows = 2, invalid = false, onFocus, onPaste }, ref) {
  const box = useRef<HTMLTextAreaElement>(null);
  const layer = useRef<HTMLPreElement>(null);
  const pieces = useMemo(() => {
    let at = 0;
    return highlightPieces(value, { tagged }).map((piece) => {
      const start = at;
      at += piece.text.length;
      return { ...piece, start };
    });
  }, [value, tagged]);

  useImperativeHandle(ref, () => ({
    focus: () => box.current?.focus(),
    goTo: (index) => {
      box.current?.focus({ preventScroll: true });
      box.current?.setSelectionRange(index, index);
      // The coloured copy has the same lines in the same places, and unlike the box its pieces can be measured.
      const spans = [...(layer.current?.querySelectorAll<HTMLElement>('[data-at]') ?? [])];
      const found = spans.filter((span) => Number(span.dataset.at) <= index).at(-1);
      (found ?? box.current)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    },
  }), []);

  return (
    <div className={`grid min-w-0 rounded-lg border bg-surface-2 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent/40 ${invalid ? 'border-danger' : 'border-line-strong'}`}>
      <pre ref={layer} aria-hidden className={`${TYPE} pointer-events-none overflow-hidden text-fg`} style={{ minHeight: `calc(${minRows} * 1.7em + 20px)` }}>
        {pieces.map((piece) => (
          <span key={piece.start} data-at={piece.start} className={piece.kind ? PIECE[piece.kind] : undefined}>
            {piece.text}
          </span>
        ))}
        {/* A last empty line needs something on it to take up its height. */}
        {'\u200b'}
      </pre>
      <textarea
        ref={box}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onPaste={onPaste}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        autoComplete="off"
        className={`${TYPE} resize-none overflow-hidden bg-transparent text-transparent caret-fg outline-none placeholder:text-faint selection:bg-accent/40 selection:text-transparent`}
      />
    </div>
  );
});
