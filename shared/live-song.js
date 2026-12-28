// What the projector shows for a song or prayer that is live when it is edited. Plain JS with no React, so the operator console and the
// tests share the rules. Nothing here changes the style of a live slide: a style change never alters what is on screen. The song's own font
// size is part of the song, saved with the song form, so a saved change to it does reach the live slide.
import { stripChords } from './chords.js';
import { clampFontScale } from './song-filing.js';

/**
 * Where the operator's place in a song goes once the song has been edited. The place is a stanza position (0-based), because an edit
 * gives every stanza a new id. A song with fewer stanzas moves to its last stanza, and the operator is told it moved. Otherwise the
 * place stays the same.
 */
export function stanzaTarget(position, count, newCount) {
  if (newCount <= 0) return null;
  if (newCount < count) return { position: newCount - 1, moved: true };
  return { position: Math.min(position, newCount - 1), moved: false };
}

const sung = (text) => stripChords(text).replace(/\s+/g, ' ').trim();

/**
 * Where a slide on screen goes when the song gained or lost stanzas: to the same words under the same part, when the change only pushed them
 * along (the Chord Editor added an intro for the band, a verse before this one was deleted). Otherwise as stanzaTarget. `shown` is the
 * slide's place, part and words; with `partial`, its words may be only some of the stanza's (one page of a long verse).
 */
export function followStanza(shown, stanzas, { partial = false } = {}) {
  const target = stanzaTarget(shown.position, shown.count, stanzas.length);
  const by = stanzas.length - shown.count;
  const words = sung(shown.text);
  if (!target || by === 0 || !words) return target;
  for (let step = 0; step <= Math.abs(by); step += 1) {
    const position = shown.position + Math.sign(by) * step;
    const stanza = stanzas[position];
    if (!stanza || stanza.stanzaType !== shown.label) continue;
    const own = sung(stanza.lyricsText);
    if (partial ? own.includes(words) : own === words) return { position, moved: false };
  }
  return target;
}

/**
 * The live lyrics frame after its song was edited, or null when nothing on screen changes. `frame.song` says which song and stanza
 * position it shows. `hymn` is the song as it is now. A deleted song (or one with no stanzas) also gives null: the slide stays on
 * screen, and the caller warns the operator. The result keeps the frame's style, and reports `changed` only when its text, title or font
 * size changed, so a style-only change is a no-op. A hymn that does not say its font size keeps the frame's.
 */
export function lyricsFrameAfterEdit(frame, hymn) {
  if (!frame || frame.kind !== 'lyrics' || !frame.song || !hymn) return null;
  if (hymn.deletedAt || hymn.id !== frame.song.hymnId) return null;
  const target = followStanza({ position: frame.song.position, count: frame.song.count, label: frame.label, text: frame.text }, hymn.stanzas);
  if (!target) return null;
  const stanza = hymn.stanzas[target.position];
  const { fontScale: before, ...rest } = frame;
  const fontScale = hymn.fontScale === undefined ? clampFontScale(before) : clampFontScale(hymn.fontScale);
  const next = {
    ...rest,
    ...(fontScale !== 1 ? { fontScale } : {}),
    title: hymn.title,
    label: stanza.stanzaType,
    text: stanza.lyricsText,
    song: { hymnId: hymn.id, position: target.position, count: hymn.stanzas.length },
  };
  const placed = next.song.position !== frame.song.position || next.song.count !== frame.song.count;
  const changed = next.text !== frame.text || next.title !== frame.title || next.label !== frame.label || fontScale !== clampFontScale(before) || (placed && !target.moved);
  return { frame: next, moved: target.moved, changed };
}

/**
 * Where a live song sits in a Praise & Worship session's steps, after the song was edited: the index of the step that shows the
 * target stanza of the song, the one nearest the current step. Null when the stanza is no longer in the arrangement.
 */
export function findLyricsStep(steps, hymnId, position, currentIndex) {
  let best = null;
  steps.forEach((s, index) => {
    if (s.kind !== 'lyrics' || s.hymnId !== hymnId || s.position !== position) return;
    if (best === null || Math.abs(index - currentIndex) < Math.abs(best - currentIndex)) best = index;
  });
  return best;
}
