import { memo, useMemo } from 'react';
import { chordRows } from '../../shared/chordpro.js';
import { playedText, type SongMove } from '../../shared/musician-page.js';

// The same layout as the booth's LeadSheet (src/lyrics/chords/LeadSheet.tsx), in the page's own plain styles: each chord stands over the letter it is
// played on, and a wide chord pushes the next letters along instead of covering them.

/** A space that keeps its width at the edge of its box. */
const solid = (text: string) => text.replace(/\s/g, '\u00a0');
const plainChord = (chord: string) => chord.replace(/^\*/, '');

interface SheetProps {
  text: string;
  /** The song's saved key, which decides between sharps and flats after a move. */
  songKey: string;
  move: SongMove;
  /** Off shows the words alone: no chords, no instrumental lines, no notes to the band. */
  chords: boolean;
}

export const Sheet = memo(function Sheet({ text, songKey, move, chords }: SheetProps) {
  const rows = useMemo(() => chordRows(playedText(text, songKey, move)), [text, songKey, move]);
  const shown = rows.filter((row) => chords || row.kind === 'lyric');
  if (!shown.length) return <p className="band-only">{rows.length ? 'Band only' : ''}</p>;
  return (
    <div className="sheet">
      {shown.map((row, i) => {
        if (row.kind === 'cue') return <p key={i} className="cue">{row.text}</p>;
        if (row.kind === 'chords') {
          return (
            <p key={i} className="chord-line">
              {row.chords.map((chord, j) => <span key={j} className="chord">{plainChord(chord)}</span>)}
            </p>
          );
        }
        // A line with no chord on it needs no room above it.
        const above = chords && row.words.some((word) => word.some((piece) => piece.chord));
        return (
          <p key={i} className="lyric-line">
            {row.words.map((word, j) => (
              <span key={j} className="word">
                {word.map((piece, k) => (
                  <span key={k} className="piece">
                    {above && <span className="chord over">{piece.chord ? plainChord(piece.chord) : ''}</span>}
                    <span className="syllable">{solid(piece.text) || (piece.chord ? '\u00a0' : '')}</span>
                  </span>
                ))}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
});

/** The chords of an instrumental section in one row, or the first line of a sung one: enough to see what is coming. */
export function glimpse(text: string, songKey: string, move: SongMove): { chords: string[] } | { words: string } {
  const rows = chordRows(playedText(text, songKey, move));
  for (const row of rows) if (row.kind === 'lyric') return { words: row.words.flat().map((piece) => piece.text).join('').trim() };
  return { chords: rows.flatMap((row) => (row.kind === 'chords' ? row.chords.map(plainChord) : [])) };
}
