// "Save and add to …" in Find Lyrics: where a new song goes in the plan or lineup that is open. Pure, tested without React.
import { hasCategory } from './song-filing.js';
import { placeInSlot } from './mass-slots.js';
import { songSlotFor } from './planner-library.js';
import { setlistQueueRows } from './hymnal-cleanup.js';
import { MAX_CARD_NAME, addLineupCard, newLineupCard, songAssignment } from './pw.js';
import { PW_LINEUP, pickerCategoryForName } from './lineup-templates.js';

/**
 * A Holy Mass plan's items with the song in them: in the first empty song slot for one of its categories, else added at the end of the part of
 * the Mass it belongs to. A slot meant for another kind of song is never filled with it. `slot` is the slot it took, or null.
 */
export function massWithSong(items, song) {
  const slot = songSlotFor(items, song.categories);
  if (slot?.songCategory && hasCategory(song.categories, slot.songCategory)) {
    return { items: placeInSlot(items, slot.id, { module: 'lyrics', sourceId: String(song.id), label: song.title }), slot };
  }
  const { rows } = setlistQueueRows([{ hymnId: song.id, title: song.title, category: song.category }], items);
  return { items: [...items, ...rows], slot: null };
}

/** The kind of song a card of the standard lineup is for ('marian', 'joyful' …), or null for a card the operator made. */
const cardCategory = (segment) => PW_LINEUP.segments.find((s) => s.key === segment.key)?.pickerCategory ?? null;

/** The card a song goes on: one for its own category with room for it, else an empty card meant for no category. -1 when there is none. */
function cardFor(segments, song) {
  const room = ({ type, content }) => type === 'song' && content.kind === 'song' && content.hymnIds.length < content.maxSongs;
  for (const name of song.categories) {
    const wanted = pickerCategoryForName('praise_worship', name);
    const index = wanted ? segments.findIndex((s) => room(s) && cardCategory(s) === wanted) : -1;
    if (index >= 0) return index;
  }
  return segments.findIndex((s) => room(s) && s.content.hymnIds.length === 0 && !cardCategory(s));
}

/**
 * A Praise & Worship lineup with the song in it: on the card for its category, else on an empty card of the operator's own, else on a new card
 * after the last song. A card meant for another kind of song is never filled with it.
 */
export function lineupWithSong(segments, groups, song, key) {
  const at = cardFor(segments, song);
  if (at >= 0) return { segments: segments.map((s, i) => (i === at ? { ...s, ...songAssignment(s, song.id, null) } : s)), index: at };
  const lastSong = segments.findLastIndex((s) => s.type === 'song');
  const name = String(song.title).slice(0, MAX_CARD_NAME);
  const added = addLineupCard(segments, groups, lastSong < 0 ? segments.length - 1 : lastSong, newLineupCard({ key, name, type: 'song' }));
  return {
    segments: added.segments.map((s, i) => (i === added.index ? { ...s, ...songAssignment(s, song.id, null) } : s)),
    index: added.index,
  };
}
