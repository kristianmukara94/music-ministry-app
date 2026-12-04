// Presentation grouping, picked-slide and whole-presentation queue rows, and the parish starter templates.
// Run with: node --test shared/deck-grouping.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupByDeck, pickedDecks } from './deck-items.js';
import { announcementSource, flowRowsOf } from './flow-insert.js';
import { PARISH_TEMPLATE_IDS, SLIDE_TEMPLATES, cleanSlide } from './whiteboard.js';

const item = (id, folderId = 1, source = 'wb') => ({ key: `${source}:${id}`, source, id, folderId });

test('slides of one PowerPoint are gathered under it, where its first slide is', () => {
  const files = { 1: 'Advent.pptx', 2: null, 3: 'Advent.pptx', 4: 'Lent.ppt', 5: 'Lent.ppt', 6: 'Single.pptx', 7: 'Notes.pdf', 8: 'Notes.pdf' };
  const blocks = groupByDeck([1, 2, 3, 4, 5, 6, 7, 8].map((id) => item(id)), (i) => files[i.id]);
  assert.deepEqual(
    blocks.map((b) => (b.type === 'deck' ? `${b.name}:${b.items.map((i) => i.id)}` : b.item.id)),
    ['Advent:1,3', 2, 'Lent:4,5', 6, 7, 8],
  );
});

test('the same file in two folders makes two decks', () => {
  const blocks = groupByDeck([item(1), item(2), item(3, 2), item(4, 2)], () => 'A.pptx');
  assert.equal(blocks.filter((b) => b.type === 'deck').length, 2);
});

test('picked slides queue one row each, and a designed slide is left out', () => {
  const { decks, skipped } = pickedDecks([
    { title: 'A', slideId: 4, folderId: 1 },
    { title: 'Designed', slideId: null, folderId: 1 },
    { title: 'B', slideId: 6, folderId: 1 },
  ]);
  assert.equal(skipped, 1);
  assert.deepEqual(flowRowsOf(decks).map((r) => r.sourceId), ['4:only', '6:only']);
});

test('a queued presentation is one row that names its own file only', () => {
  const [row] = flowRowsOf([{ key: 'd', folderId: 1, title: 'Advent', slideIds: [9, 10], presentation: true }]);
  assert.deepEqual(row, { module: 'announcements', sourceId: '9:deck', label: 'Advent (2 slides)' });
  assert.deepEqual(announcementSource(row.sourceId), { slideId: 9, alone: false, from: false, deck: true });
});

test('the parish templates are all there, save cleanly, and leave the official text to the parish', () => {
  assert.deepEqual(PARISH_TEMPLATE_IDS, ['parishWelcome', 'parishNotices', 'secondCollection', 'massSponsors', 'oratioImperata']);
  for (const id of PARISH_TEMPLATE_IDS) {
    const { title, content, design } = SLIDE_TEMPLATES[id];
    assert.equal(cleanSlide({ title, content, design }).content, content);
    assert.match(content, /\[.+\]/);
  }
  assert.match(SLIDE_TEMPLATES.oratioImperata.content, /^\[Paste the current official/);
});
