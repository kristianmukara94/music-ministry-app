import { useMemo } from 'react';
import { chordRows, type ChordPiece } from '../../../shared/chordpro.js';

const CHORD = 'font-mono font-bold text-warn whitespace-pre';

/** One word: each chord stands over the letter it is played on, and a wide chord pushes the next one along instead of covering it. */
function Word({ pieces, chords }: { pieces: ChordPiece[]; chords: boolean }) {
  return (
    <span className="inline-flex items-end whitespace-pre">
      {pieces.map((piece, i) => (
        <span key={i} className="inline-flex flex-col">
          {chords && (
            <span className={`${CHORD} h-[1.35em] pr-[0.35em] text-[0.82em] leading-[1.35]`} data-chord={piece.chord ?? undefined}>
              {piece.chord?.replace(/^\*/, '') ?? ''}
            </span>
          )}
          <span className="leading-[1.35]">{piece.text || (piece.chord ? ' ' : '')}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * A slide as a lead sheet for the band: every chord in amber straight above its syllable, lines of chords for an intro or instrumental, and
 * the notes to the band. `chords` off shows the words alone. For the booth and the musicians only; the projector never draws this.
 */
export function LeadSheet({ text, chords = true, className = '' }: { text: string; chords?: boolean; className?: string }) {
  const rows = useMemo(() => chordRows(text), [text]);
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      {rows.map((row, i) => {
        if (row.kind === 'cue') return chords ? <p key={i} className="text-[0.85em] text-muted italic">{row.text}</p> : null;
        if (row.kind === 'chords') {
          return chords ? (
            <p key={i} className={`${CHORD} flex flex-wrap gap-x-[1.4em]`}>
              {row.chords.map((chord, j) => (
                <span key={j}>{chord}</span>
              ))}
            </p>
          ) : null;
        }
        // A line with no chord on it needs no room above it.
        const above = chords && row.words.some((word) => word.some((piece) => piece.chord));
        return (
          <p key={i} className="flex flex-wrap items-end">
            {row.words.map((word, j) => (
              <Word key={j} pieces={word} chords={above} />
            ))}
          </p>
        );
      })}
    </div>
  );
}
