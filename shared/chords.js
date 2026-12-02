// Guitar chords in a song's words, and where a stanza too long for one slide is cut. A song keeps its chords as stored: the congregation's
// screens leave them out as they draw. Pure: no Electron or browser imports.

// One chord as written: C, Am, F#m7, Bb, Gsus4, Cadd9, Dmaj7, A6/B, B7. Case matters, so words such as "be" or "Amen" are not chords.
export const CHORD = /^[A-G](?:#|b|♯|♭)?(?:maj|min|dim|aug|m|M|\+|°)?(?:2|4|5|6|7|9|11|13)?(?:(?:sus|add|maj)(?:2|4|7|9|11|13)?)?(?:\/[A-G](?:#|b|♯|♭)?)?$/;

// What may stand among the chords of a chord line without being a chord: a repeat mark or "no chord".
const CHORD_LINE_MARK = /^(?:\(?(?:x\d+|\d+x)\)?|N\.?C\.?)$/i;
const INLINE = /\[([^\][\n]*)\]/g;

/** True for a line of nothing but chords ("Bb F", "Gm C C7"). "I will sing" and "A mighty fortress" have words in them, so they are lyrics. */
export function isChordLine(line) {
  const tokens = String(line ?? '').split(/[\s|,\-–[\]]+/).filter(Boolean);
  const chords = tokens.filter((t) => !CHORD_LINE_MARK.test(t));
  return chords.length > 0 ? chords.every((token) => CHORD.test(token.replace(/^\((.+)\)$/, '$1'))) : tokens.some((t) => /^N\.?C\.?$/i.test(t));
}

/** The line without its bracketed chords ([G], [F#m7], [C/E]). Other brackets, such as [x2], stay. */
function withoutInline(line) {
  const out = line.replace(INLINE, (whole, inside) => (CHORD.test(inside.trim()) ? '' : whole));
  return out === line ? line : out.replace(/[ \t]{2,}/g, ' ').trim();
}

/** The words without chord lines and bracketed chords. Text with no chords comes back exactly as given. */
export function stripChords(text) {
  const source = String(text ?? '');
  const out = [];
  let changed = false;
  for (const line of source.split(/\r?\n/)) {
    if (isChordLine(line)) {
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
    if (isChordLine(line)) {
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
