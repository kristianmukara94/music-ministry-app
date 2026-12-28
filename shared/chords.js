// Chords and band cues in a song's words, and where a stanza too long for one slide is cut. A song keeps its chords as stored: the
// congregation's screens leave them out as they draw. Pure: no Electron or browser imports. Reading and moving chords is in chordpro.js.

// What may follow a chord's root, once or several times: a quality (m, maj, dim, sus…), a number, an altered note (b5, #9) or "6/9".
const CHORD_PART = '(?:maj|min|dim|aug|sus|add|(?:omit|no)[35]|m|M|\\+|°|º|ø|Δ|6\\/9|13|11|2|4|5|6|7|9|[#b♯♭](?:5|9|11|13))';
/**
 * One chord as written: C, Am, F#m7, Bb, Gsus4, Cadd9, Dmaj7, F#m7b5, C6/9, Am7(b5), D/F#. Case matters, so words such as "be" or "Amen" are
 * not chords. Groups: the root, what follows it, and the bass note.
 */
export const CHORD = new RegExp(`^([A-G][#b♯♭]?)(${CHORD_PART}{0,5}(?:\\(${CHORD_PART}{1,3}(?:,${CHORD_PART}{1,3})*\\)${CHORD_PART}{0,2})?)(?:\\/([A-G][#b♯♭]?))?$`);

const NO_CHORD = /^N\.?C\.?$/i;
// What may stand among the chords of a chord line without being a chord: a repeat mark, "no chord", or a bar's beat marks.
const CHORD_LINE_MARK = /^(?:\(?(?:x\d+|\d+x)\)?|N\.?C\.?|[/%:‖]+)$/i;
const INLINE = /\[([^\][\n]*)\]/g;

/** True for a line of nothing but chords ("Bb F", "Gm C C7"). "I will sing" and "A mighty fortress" have words in them, so they are lyrics. */
export function isChordLine(line) {
  // A comma inside a chord's own brackets, as in A7(#9,b13), does not part two chords.
  const tokens = String(line ?? '').split(/(?:[\s|\-–[\]]|,(?![^\s()]*\)))+/).filter(Boolean);
  const chords = tokens.filter((t) => !CHORD_LINE_MARK.test(t));
  return chords.length > 0 ? chords.every((token) => CHORD.test(token) || CHORD.test(token.replace(/^\((.+)\)$/, '$1'))) : tokens.some((t) => NO_CHORD.test(t));
}

/** True for what stands in one chord bracket: a chord, several ("G D/F#"), "N.C.", or a ChordPro note to the band ("*Hold"). */
export const isChordToken = (inside) => /^\s*\*\s*\S/.test(String(inside ?? '')) || isChordLine(inside);

// A chord line with a word in front that says what it is for: "Intro: G - Dm7", "Interlude 2 - C G".
const LABELLED_CHORDS = /^\s*(?:intro|interlude|instrumental|instr|turnaround|solo|break|vamp|outro|ending|end|tag|bridge|verse|chorus|refrain|koro|coda|pre-?chorus)\.?\s*\d*\s*[:\-–]\s*(\S.*)$/i;
// The ChordPro directives that carry something for the band or about the song, never words to sing: {c: Drums in}, {key: G}, {soc}.
const DIRECTIVE =
  /^\s*\{\s*(?:(?:c|ci|cb|t|st|comment(?:_italic|_box)?|highlight|title|subtitle|artist|composer|lyricist|copyright|album|year|key|capo|tempo|time|duration|meta|define|chord|x_\w+)\s*:.*|(?:soc|eoc|sov|eov|sob|eob|sot|eot|np|new_page|column_break|chorus|(?:start|end)_of_\w+)\s*(?::.*)?)\}\s*$/i;

/** The chords of a line such as "Intro: G - Dm7", or null when it is not one. */
export function labelledChords(line) {
  const m = LABELLED_CHORDS.exec(String(line ?? ''));
  return m && isChordLine(m[1]) ? m[1].trim() : null;
}

/** True for a ChordPro directive on its own line, such as the band cue {c: Drums in the 2nd time}. */
export const isDirective = (line) => DIRECTIVE.test(String(line ?? ''));

/** True for a line that is only for the band: chords alone, chords with a label, or a directive. It never reaches the congregation. */
export const isBandLine = (line) => isChordLine(line) || isDirective(line) || labelledChords(line) !== null;

/** The line without its bracketed chords ([G], [F#m7], [C/E], [N.C.], [*Hold]). Other brackets, such as [x2], stay. */
function withoutInline(line) {
  const out = line.replace(INLINE, (whole, inside) => (isChordToken(inside) ? '' : whole));
  return out === line ? line : out.replace(/[ \t]{2,}/g, ' ').trim();
}

/** The words without chord lines, band cues and bracketed chords. Text with none of them comes back exactly as given. */
export function stripChords(text) {
  const source = String(text ?? '');
  const out = [];
  let changed = false;
  for (const line of source.split(/\r?\n/)) {
    if (isBandLine(line)) {
      changed = true;
      continue;
    }
    const clean = withoutInline(line);
    if (clean !== line) {
      changed = true;
      if (!clean) continue;
    }
    out.push(clean);
  }
  if (!changed) return source;
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const hasChords = (text) => stripChords(text) !== String(text ?? '');

/** True when there is something to sing once the chords and the band's cues are out. False for an instrumental slide, and for a blank one. */
export const hasSungWords = (text) => stripChords(text).trim() !== '';

/** True for an instrumental slide: something is written on it, and all of it is for the band. */
export const isBandOnly = (text) => String(text ?? '').trim() !== '' && !hasSungWords(text);

/**
 * A slide's words for the operator's lists and cards: what the congregation will see. An instrumental slide, which shows them nothing, reads
 * "♪ G  C  D", so its card is not taken for an empty one.
 */
export function operatorText(text) {
  if (!isBandOnly(text)) return stripChords(text);
  return `♪ ${String(text).split(/\r?\n/).map((line) => line.replace(/^\s*\{[^:}]*:?\s*|\}\s*$/g, '').replace(/[[\]]/g, ' ').trim()).filter(Boolean).join(' · ')}`;
}

/**
 * `text` with `change` (upper case, title case) made to the words only. Chords and band cues stay as written: "[Bb]" in capitals would be
 * "[BB]", which is no chord and would show on the projector. A change that alters a line's length leaves that line as it was.
 */
export function mapSungWords(text, change) {
  return String(text ?? '')
    .split('\n')
    .map((line) => {
      if (isBandLine(line)) return line;
      const chords = [...line.matchAll(INLINE)].filter((m) => isChordToken(m[1]));
      if (chords.length === 0) return change(line);
      let words = '';
      let from = 0;
      const marks = [];
      for (const m of chords) {
        words += line.slice(from, m.index);
        marks.push({ at: words.length, chord: m[0] });
        from = m.index + m[0].length;
      }
      words += line.slice(from);
      const next = change(words);
      if (next.length !== words.length) return line;
      return marks.reduceRight((out, { at, chord }) => out.slice(0, at) + chord + out.slice(at), next);
    })
    .join('\n');
}

/** A projector frame with the chords left out of its song words. Any other frame, or a song with none, is the same object. */
export function stripFrameChords(frame) {
  if (frame?.kind === 'lyrics') {
    const text = stripChords(frame.text);
    return text === frame.text ? frame : { ...frame, text };
  }
  if (frame?.kind === 'pw' && frame.slide?.kind === 'lyrics') {
    const text = stripChords(frame.slide.text);
    return text === frame.slide.text ? frame : { ...frame, slide: { ...frame.slide, text } };
  }
  return frame;
}

/** The most lyric lines a stanza made by splitCutStanza has. */
export const SPLIT_MAX_LINES = 6;

/**
 * A stanza too long for one slide, cut into two or more stanzas of up to six lyric lines (four to six where the line count allows), as even as
 * they go. Cuts prefer a blank line, then the end of a sentence. Chord lines are not counted and stay with the lyric line below them.
 * Null when there are fewer than two lyric lines, so there is nothing to cut.
 */
export function splitCutStanza(text) {
  const units = [];
  let chords = [];
  let gap = false;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) {
      gap = units.length > 0;
      continue;
    }
    if (isBandLine(line)) {
      chords.push(line);
      continue;
    }
    units.push({ lines: [...chords, line], gap });
    chords = [];
    gap = false;
  }
  const n = units.length;
  if (n < 2) return null;
  // Chords after the last lyric line (an ending) stay with it.
  units[n - 1].lines.push(...chords);

  const count = Math.max(2, Math.ceil(n / SPLIT_MAX_LINES));
  const even = n / count;
  // The price of cutting before unit i.
  const cut = (i) => (i === 0 || units[i].gap ? 0 : /[.!?;]["'”’]?\s*$/.test(units[i - 1].lines.at(-1)) ? 4 : 5);
  // best[k][j]: the cheapest way to make k stanzas of the first j lyric lines.
  const best = Array.from({ length: count + 1 }, () => Array(n + 1).fill(Infinity));
  const from = Array.from({ length: count + 1 }, () => Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let k = 1; k <= count; k += 1) {
    for (let j = 1; j <= n; j += 1) {
      for (let i = Math.max(0, j - SPLIT_MAX_LINES); i < j; i += 1) {
        const cost = best[k - 1][i] + (j - i - even) ** 2 + cut(i);
        if (cost < best[k][j]) {
          best[k][j] = cost;
          from[k][j] = i;
        }
      }
    }
  }
  const parts = [];
  for (let k = count, j = n; k > 0; j = from[k][j], k -= 1) {
    parts.unshift(units.slice(from[k][j], j).flatMap((u) => u.lines).join('\n'));
  }
  return parts;
}
