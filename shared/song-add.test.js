// Where "Save and add to …" puts a new song. Run with: node --test shared/song-add.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineupWithSong, massWithSong } from './song-add.js';
import { DEFAULT_TEMPLATE, newLineupCard, songsOf } from './pw.js';

const song = (over = {}) => ({ id: 9, title: 'New Song', categories: ['Communion Procession'], category: 'Communion', ...over });

test('Holy Mass: the empty slot for its own category', () => {
  const items = [{ block: 'introductory', module: 'lyrics', sourceId: '1', label: 'Entrance', slot: 'entrance' }];
  const { items: next, slot } = massWithSong(items, song());
  assert.equal(slot.id, 'communion');
  assert.deepEqual(next, [items[0], { block: 'communion', module: 'lyrics', sourceId: '9', label: 'New Song', slot: 'communion' }]);
});

test('Holy Mass: a taken slot is never replaced, nor another kind of slot filled; the song goes at the end of its part', () => {
  const items = [{ block: 'communion', module: 'lyrics', sourceId: '1', label: 'Taken', slot: 'communion' }];
  const { items: next, slot } = massWithSong(items, song());
  assert.equal(slot, null);
  assert.equal(next[0], items[0]);
  assert.deepEqual(next[1], { block: 'communion', module: 'lyrics', sourceId: '9', label: 'New Song' });
  const general = massWithSong([], song({ categories: ['Worship'], category: 'General' }));
  assert.equal(general.slot, null);
  assert.equal(general.items[0].block, 'introductory');
});

test('Praise & Worship: the card for its own category, and never a card meant for another kind of song', () => {
  const { groups } = DEFAULT_TEMPLATE;
  const segments = DEFAULT_TEMPLATE.segments.map((s) => ({ ...s, arrangement: {} }));
  const add = (from, id, ...categories) => lineupWithSong(from, groups, song({ id, title: `Song ${id}`, categories }), `custom_${id}`);
  const joyful = add(segments, 1, 'Joyful Song');
  assert.equal(joyful.segments[joyful.index].key, 'joyful_song');
  assert.deepEqual(joyful.segments.filter((s) => songsOf(s).length).map((s) => s.key), ['joyful_song']);
  // The Worship card holds several songs.
  const worship = add(add(joyful.segments, 2, 'Worship Song').segments, 3, 'Worship Song');
  assert.deepEqual(songsOf(worship.segments.find((s) => s.key === 'worship')), [2, 3]);
  // Its card is taken, or it has none: a card of its own after the last song, and the song already there stays.
  for (const [id, category] of [[4, 'Joyful Song'], [5, 'Healing Song']]) {
    const own = add(worship.segments, id, category);
    assert.equal(own.segments[own.index].key, `custom_${id}`);
    assert.equal(own.segments.length, segments.length + 1);
    assert.deepEqual(songsOf(own.segments.find((s) => s.key === 'joyful_song')), [1]);
  }
});

test('Praise & Worship: an empty card of the operator\'s own, else a new card after the last song', () => {
  const groups = DEFAULT_TEMPLATE.groups;
  const [first, second] = groups;
  const card = (key, group, type = 'song') => ({ ...newLineupCard({ key, name: key, type }), group: group.key });
  const segments = [card('a', first), card('talk', second, 'prayer')];
  const one = lineupWithSong(segments, groups, song(), 'custom_1');
  assert.equal(one.index, 0);
  assert.deepEqual(songsOf(one.segments[0]), [9]);
  assert.equal(one.segments.length, 2);
  const two = lineupWithSong(one.segments, groups, song({ id: 10, title: 'Second' }), 'custom_2');
  assert.deepEqual(two.segments.map((s) => s.key), ['a', 'custom_2', 'talk']);
  assert.equal(two.index, 1);
  assert.equal(two.segments[1].name, 'Second');
  assert.deepEqual(songsOf(two.segments[1]), [10]);
  assert.equal(two.segments[1].group, first.key);
  const empty = lineupWithSong([], groups, song(), 'custom_3');
  assert.deepEqual(songsOf(empty.segments[0]), [9]);
});
