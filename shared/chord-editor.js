// The Chord Editor's working copy of a song: its slides with their chords, moved between keys, edited, and given back for the save. Pure and
// tested without React (shared/chord-editor.test.js). Nothing here writes: electron/lyrics.js saveChords does, when the operator presses Save.
import { hasSungWords, isChordLine, isChordToken, isDirective, labelledChords } from './chords.js';
import { bandCueOf, chordsIn, detectKey, transposeText, withBandCue, withoutBandCue } from './chordpro.js';
import { sectionHeader } from './lyrics-parser.js';
import { parseKey, transposeKey } from './setlist-tools.js';

/** The slides the band can be given of its own, with nothing to sing. */
export const BAND_PARTS = ['Intro', 'Interlude', 'Instrumental', 'Outro'];

const slideOf = (stanza) => {
  const original = String(stanza.lyricsText ?? '');
  const text = withoutBandCue(original);
  const cue = bandCueOf(original);
  return { key: `s${stanza.id}`, id: stanza.id, stanzaType: stanza.stanzaType, text, cue, original: { text, cue, lyricsText: original }, sung: hasSungWords(original) };
};

/** The song's key, or the likely one when none is set, so a move always knows whether to write sharps or flats. */
const keyFor = (musicalKey, slides) => (parseKey(musicalKey) ? musicalKey : detectKey(slides.flatMap((s) => chordsIn(s.text))));

/** A state whose slides and key are the starting point of the next transpose. */
const settled = (state) => ({ ...state, semitones: 0, base: { musicalKey: state.musicalKey, texts: Object.fromEntries(state.slides.map((s) => [s.key, s.text])) } });

/** The editor as it opens on a song. A song with chords and no key yet starts with the likely one. */
export function openChords(hymn) {
  const slides = (hymn?.stanzas ?? []).map(slideOf);
  const set = String(hymn?.musicalKey ?? '').trim();
  return settled({ musicalKey: set || detectKey(slides.flatMap((s) => chordsIn(s.text))), slides, added: 0 });
}

/**
 * Every chord of the song moved by `delta` semitones, and the key with them. Each step is counted from where the last edit left the song, so
 * up and back down again is exactly the song as it was, spelling included.
 */
export function transposeSong(state, delta) {
  const next = state.semitones + Math.trunc(Number(delta) || 0);
  const semitones = next % 12 || 0;
  const from = keyFor(state.base.musicalKey, state.slides.map((s) => ({ ...s, text: state.base.texts[s.key] ?? s.text })));
  const slides = state.slides.map((s) => ({ ...s, text: transposeText(state.base.texts[s.key] ?? s.text, semitones, { fromKey: from }) }));
  const musicalKey = semitones === 0 ? state.base.musicalKey : from ? transposeKey(from, semitones) : state.musicalKey;
  return { ...state, slides, musicalKey, semitones };
}

/** The song's key as the operator names it. The chords stay as they are. */
export const setSongKey = (state, musicalKey) => settled({ ...state, musicalKey });

/** One slide's words with chords, or its band cue, as typed. */
export function editSlide(state, key, patch) {
  const slides = state.slides.map((s) => (s.key === key ? { ...s, ...(patch.text === undefined ? {} : { text: patch.text }), ...(patch.cue === undefined ? {} : { cue: patch.cue }) } : s));
  // A cue is not a chord: it does not end a transpose.
  return patch.text === undefined ? { ...state, slides } : settled({ ...state, slides });
}

/** A new slide for the band after the slide `afterKey`. An intro always goes first and an outro last. */
export function addBandSlide(state, part, afterKey = null) {
  const key = `new${state.added + 1}`;
  const slide = { key, id: null, stanzaType: BAND_PARTS.includes(part) ? part : 'Instrumental', text: '', cue: '', original: null, sung: false };
  const after = state.slides.findIndex((s) => s.key === afterKey);
  const at = part === 'Intro' ? 0 : part === 'Outro' || after < 0 ? state.slides.length : after + 1;
  return { state: settled({ ...state, added: state.added + 1, slides: [...state.slides.slice(0, at), slide, ...state.slides.slice(at)] }), key };
}

/** Whether a slide can be taken out here: only one with nothing to sing. A slide with words is removed in the song form. */
export const canRemoveSlide = (slide) => !slide.sung && !hasSungWords(slide.text);

export function removeBandSlide(state, key) {
  const slide = state.slides.find((s) => s.key === key);
  return slide && canRemoveSlide(slide) ? settled({ ...state, slides: state.slides.filter((s) => s.key !== key) }) : state;
}

const lyricsOf = (slide) => (slide.original && slide.text === slide.original.text && slide.cue === slide.original.cue ? slide.original.lyricsText : withBandCue(slide.text, slide.cue));

/** What saveChords takes. A slide nobody changed goes back exactly as it is stored. */
export const chordsToSave = (state) => ({
  musicalKey: state.musicalKey,
  stanzas: state.slides.map((s) => ({ id: s.id, stanzaType: s.stanzaType, lyricsText: lyricsOf(s) })),
});

/** Whether closing now would lose something. A key the editor found by itself is not a change the operator made. */
export function chordsChanged(state, hymn) {
  const opened = openChords(hymn);
  return JSON.stringify(chordsToSave(state)) !== JSON.stringify(chordsToSave(opened));
}

/** The chords as played with a capo on fret `capo`, and the key they are played in. The stored chords stay as they sound. */
export function capoView(text, capo, musicalKey) {
  const fret = Math.min(11, Math.max(0, Math.trunc(Number(capo) || 0)));
  return fret === 0 ? text : transposeText(text, -fret, { fromKey: musicalKey });
}
export const capoKey = (capo, musicalKey) => (parseKey(musicalKey) ? transposeKey(musicalKey, -Math.min(11, Math.max(0, Math.trunc(Number(capo) || 0)))) : '');

/**
 * The text in pieces for the coloured layer behind a lyrics box: chords, section tags (with `tagged`), notes to the band, and the rest
 * (kind null). Joined back together the pieces are the text, letter for letter, so the colours always sit on their own words.
 */
export function highlightPieces(text, { tagged = false } = {}) {
  const out = [];
  const push = (piece, kind) => {
    if (!piece) return;
    const last = out.at(-1);
    if (last && last.kind === kind && kind === null) last.text += piece;
    else out.push({ text: piece, kind });
  };
  String(text ?? '')
    .split('\n')
    .forEach((line, i) => {
      if (i > 0) push('\n', null);
      if (tagged && sectionHeader(line)?.kind) return push(line, 'tag');
      if (isDirective(line)) return push(line, 'cue');
      const label = labelledChords(line) === null ? 0 : line.search(/[:\-–]/) + 1;
      if (label > 0 || isChordLine(line)) {
        push(line.slice(0, label), null);
        for (const token of line.slice(label).split(/(\s+)/)) push(token, token.trim() ? 'chord' : null);
        return undefined;
      }
      let from = 0;
      for (const m of line.matchAll(/\[([^\][\n]*)\]/g)) {
        if (!isChordToken(m[1])) continue;
        push(line.slice(from, m.index), null);
        push(m[0], 'chord');
        from = m.index + m[0].length;
      }
      return push(line.slice(from), null);
    });
  return out;
}
