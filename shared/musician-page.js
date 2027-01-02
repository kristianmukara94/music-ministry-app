// What one musician's device does to a song on its own screen: move it to another key, play it with a capo, and set the size of the words. Kept on
// that device only (src/musician), never sent to the laptop, so nobody else's page and no saved song changes. Pure, so the tests run it.
import { transposeText } from './chordpro.js';
import { parseKey, transposeKey } from './setlist-tools.js';

/** The furthest a song moves either way, and the highest fret a capo goes on. */
export const MAX_MOVE = 11;
export const MAX_CAPO = 9;

/** The sizes A− and A+ step through, as a share of the page's own size, and the one it opens in. */
export const TEXT_SIZES = [0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.3];
export const DEFAULT_SIZE = 3;

const whole = (value) => Math.trunc(Number(value) || 0);
const between = (value, low, high) => Math.min(high, Math.max(low, whole(value)));
/** How many songs a device remembers a key for. The oldest goes first. */
const MAX_REMEMBERED = 200;

export const NOT_MOVED = Object.freeze({ semitones: 0, capo: 0 });

/**
 * How this device has moved a song: `{ semitones, capo }`. `moves` is what it has saved, by song id. A move is kept with the key it was made
 * from: when the booth saves the song in another key, the old move would land in a key nobody chose, so it no longer counts.
 */
export function moveOf(moves, song) {
  const saved = song?.id == null ? null : moves?.[song.id];
  if (!saved || (saved.key ?? '') !== (song.key ?? '')) return NOT_MOVED;
  return { semitones: between(saved.semitones, -MAX_MOVE, MAX_MOVE), capo: between(saved.capo, 0, MAX_CAPO) };
}

/** The saved moves with this song's changed. A song back at its own key with no capo is forgotten. */
export function withMove(moves, song, patch) {
  const { [song.id]: _, ...rest } = moves ?? {};
  const now = moveOf(moves, song);
  const semitones = between(patch.semitones ?? now.semitones, -MAX_MOVE, MAX_MOVE);
  const capo = between(patch.capo ?? now.capo, 0, MAX_CAPO);
  if (semitones === 0 && capo === 0) return rest;
  const kept = Object.entries(rest).sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)).slice(0, MAX_REMEMBERED - 1);
  return { ...Object.fromEntries(kept), [song.id]: { semitones, capo, key: song.key ?? '', at: patch.at ?? Date.now() } };
}

/**
 * The words with the chords this device plays. With a capo the shapes are lower by its fret, so they sound in the same key. Both moves are made in
 * one step from the saved chords, so a song moved up and capoed back by as much reads exactly as it was written.
 */
export function playedText(text, key, { semitones, capo } = NOT_MOVED) {
  return transposeText(text, semitones - capo, { fromKey: key });
}

/** The key the song sounds in, and the key of the shapes played under a capo. Blank for a song with no key. */
export function playedKeys(key, { semitones, capo } = NOT_MOVED) {
  if (!parseKey(key)) return { sounds: key ?? '', shapes: key ?? '' };
  return { sounds: transposeKey(key, semitones), shapes: transposeKey(key, semitones - capo) };
}
