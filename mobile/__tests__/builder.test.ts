// The Plan Builder's rules, run through the web planner's real model (web/js/plan-model.js, praise-lineup.js).
import type { PlanItem, ServerPlan, WireSong } from '@/lib/api/types';
import {
  addSegment,
  addSong,
  builderCards,
  canNudgeCard,
  dropCard,
  isDraggable,
  moveEntry,
  nudgeCard,
  removeEntry,
  replaceEntry,
  sessionFlow,
  songCountOf,
  songStepChoices,
  defaultStep,
  type BuilderCard,
} from '@/lib/plan/builder';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const SONGS: WireSong[] = [
  { id: A, title: 'Praise to the Lord', category: 'Entrance Procession', language: 'English', code: '195' },
  { id: B, title: 'Panginoon', category: 'Communion', language: 'Tagalog' },
  { id: C, title: 'Ang Dios', category: 'Recessional', language: 'Cebuano' },
];
const RITE: PlanItem = { key: 's2', group: 'introductory', order: 1, kind: 'rite', slot: 2, text: 'Said by all', note: 'Keep this note' };

const mass = (items: PlanItem[] = []): ServerPlan => ({ id: 'm', name: 'Christmas', date: '2026-12-25', kind: 'mass', items, updatedAt: 'v1' });
const session = (items: PlanItem[] = []): ServerPlan => ({ id: 'w', name: 'Night', date: '2026-12-26', kind: 'pw', items, updatedAt: 'v1' });
const withItems = (plan: ServerPlan, items: PlanItem[] | null): ServerPlan => {
  if (!items) throw new Error('the edit did not apply');
  return { ...plan, items };
};
const cardOf = (cards: BuilderCard[], songId: string) => cards.findIndex((c) => c.songId === songId);
const stepOf = (plan: ServerPlan, songId: string) => builderCards(plan, SONGS).find((c) => c.songId === songId)?.stepId;

describe('Holy Mass', () => {
  test('an empty plan shows a dashed "+ Add" card for every song step, in liturgical order', () => {
    const cards = builderCards(mass(), SONGS);
    expect(cards.length).toBeGreaterThan(5);
    expect(cards.every((c) => c.empty && c.stepKind === 'song')).toBe(true);
    expect(cards[0]).toMatchObject({ stepId: 's1', label: 'Entrance' });
    expect(cards.map((c) => c.label)).toEqual(expect.arrayContaining(['Entrance', 'Offertory', 'Communion', 'Recessional']));
  });

  test('a song card carries its #code badge or its language tag', () => {
    const plan = withItems(mass(), addSong(mass(), 's1', A));
    const withB = withItems(plan, addSong(plan, 's16', B));
    const cards = builderCards(withB, SONGS);
    expect(cards[cardOf(cards, A)]).toMatchObject({ stepId: 's1', code: '#195', title: 'Praise to the Lord', empty: false });
    expect(cards[cardOf(cards, B)]).toMatchObject({ stepId: 's16', code: null, language: 'TL' });
    expect(songCountOf(withB)).toBe(2);
  });

  test('what the plan holds besides songs is shown and kept through every edit', () => {
    const plan = mass([RITE]);
    const cards = builderCards(plan, SONGS);
    expect(cards.find((c) => c.stepId === 's2')).toMatchObject({ stepKind: expect.not.stringMatching(/^song$/), empty: false });
    const edited = withItems(plan, addSong(plan, 's1', A));
    const removed = withItems(edited, removeEntry(edited, 's1', 0));
    expect(removed.items.find((i) => i.slot === 2)).toMatchObject({ text: 'Said by all', note: 'Keep this note' });
  });

  test('a song dragged onto another song step moves there; the steps themselves never move', () => {
    const plan = withItems(mass(), addSong(mass(), 's1', A));
    const cards = builderCards(plan, SONGS);
    const from = cardOf(cards, A);
    const to = cards.findIndex((c) => c.stepId === 's16');
    const result = dropCard(plan, cards, from, to);
    const moved = withItems(plan, result?.items ?? null);
    expect(stepOf(moved, A)).toBe('s16');
    expect(builderCards(moved, SONGS)[0]).toMatchObject({ stepId: 's1', empty: true });
  });

  test('a song cannot be dropped on a step that is not for songs, or on a step that already has it', () => {
    const plan = withItems(mass([RITE]), addSong(mass([RITE]), 's1', A));
    const twice = withItems(plan, addSong(plan, 's16', A));
    const cards = builderCards(twice, SONGS);
    const rite = cards.findIndex((c) => c.stepId === 's2');
    expect(dropCard(twice, cards, cardOf(cards, A), rite)).toEqual({ error: expect.stringContaining('song steps') });
    const s16 = cards.findIndex((c) => c.stepId === 's16');
    expect(dropCard(twice, cards, cardOf(cards, A), s16)).toEqual({ error: 'That step already has this song.' });
    expect(moveEntry(twice, 's1', 0, 's16')).toBeNull();
  });

  test('two songs in one step change places by drag, and Move up / Move down does the same', () => {
    const one = withItems(mass(), addSong(mass(), 's16', A));
    const two = withItems(one, addSong(one, 's16', B));
    const cards = builderCards(two, SONGS);
    const swapped = withItems(two, dropCard(two, cards, cardOf(cards, B), cardOf(cards, A))?.items ?? null);
    expect(builderCards(swapped, SONGS).filter((c) => c.stepId === 's16').map((c) => c.songId)).toEqual([B, A]);
    const nudged = withItems(two, nudgeCard(two, cards, cardOf(cards, B), -1)?.items ?? null);
    expect(builderCards(nudged, SONGS).filter((c) => c.stepId === 's16').map((c) => c.songId)).toEqual([B, A]);
  });

  test('Move down at the end of a step goes into the next song step; Move up is not offered on the first step', () => {
    const plan = withItems(mass(), addSong(mass(), 's1', A));
    const cards = builderCards(plan, SONGS);
    const index = cardOf(cards, A);
    expect(canNudgeCard(plan, cards, index, -1)).toBe(false);
    expect(canNudgeCard(plan, cards, index, 1)).toBe(true);
    const down = withItems(plan, nudgeCard(plan, cards, index, 1)?.items ?? null);
    const next = cards.slice(index + 1).find((c) => c.stepKind === 'song' && c.stepId !== 's1')?.stepId;
    expect(stepOf(down, A)).toBe(next);
  });

  test('only songs can be picked up; empty steps and readings cannot', () => {
    const plan = withItems(mass([RITE]), addSong(mass([RITE]), 's1', A));
    const cards = builderCards(plan, SONGS);
    expect(isDraggable(plan, cards[cardOf(cards, A)]!)).toBe(true);
    expect(isDraggable(plan, cards.find((c) => c.stepId === 's2')!)).toBe(false);
    expect(isDraggable(plan, cards.find((c) => c.empty)!)).toBe(false);
  });

  test('Replace keeps the song’s place in its step', () => {
    const one = withItems(mass(), addSong(mass(), 's16', A));
    const two = withItems(one, addSong(one, 's16', B));
    const replaced = withItems(two, replaceEntry(two, 's16', 0, C).items ?? null);
    expect(builderCards(replaced, SONGS).filter((c) => c.stepId === 's16').map((c) => c.songId)).toEqual([C, B]);
    expect(replaceEntry(two, 's16', 0, B)).toEqual({ error: 'That step already has this song.' });
  });

  test('Add to plan offers the song’s own category first, never a step that already has it', () => {
    const steps = songStepChoices(mass(), B, 'Communion');
    expect(defaultStep(steps)?.id).toBe('s16');
    const plan = withItems(mass(), addSong(mass(), 's16', B));
    const again = songStepChoices(plan, B, 'Communion');
    expect(again.find((s) => s.id === 's16')?.hasSong).toBe(true);
    expect(defaultStep(again)?.id).not.toBe('s16');
  });
});

describe('Praise & Worship session', () => {
  test('one card per segment, and the flow chips name its sections in order', () => {
    const cards = builderCards(session(), SONGS);
    expect(cards.length).toBeGreaterThan(2);
    expect(new Set(cards.map((c) => c.stepId)).size).toBe(cards.length);
    const flow = sessionFlow(session());
    expect(flow.length).toBeGreaterThan(1);
    expect(new Set(flow).size).toBe(flow.length);
  });

  test('every segment can be dragged, and a drop reorders the segments', () => {
    const plan = session();
    const cards = builderCards(plan, SONGS);
    expect(cards.every((c) => isDraggable(plan, c))).toBe(true);
    const result = dropCard(plan, cards, 0, 2);
    const moved = withItems(plan, result?.items ?? null);
    const after = builderCards(moved, SONGS).map((c) => c.stepId);
    expect(after.indexOf(cards[0]!.stepId)).toBeGreaterThan(after.indexOf(cards[1]!.stepId));
  });

  test('"+ Step" adds a named song segment that survives a save while still empty', () => {
    const plan = session();
    const result = addSegment(plan, 'Response song');
    expect(result.error).toBeUndefined();
    const added = withItems(plan, result.items ?? null);
    const cards = builderCards(added, SONGS);
    expect(cards.map((c) => c.label)).toContain('Response song');
    expect(cards.length).toBe(builderCards(plan, SONGS).length + 1);
    expect(addSegment(plan, '   ').error).toBeTruthy();
    expect(addSegment(mass(), 'X').error).toBeTruthy();
  });

  test('a song added to a segment shows on its card', () => {
    const plan = session();
    const cards = builderCards(plan, SONGS);
    const songSegment = cards.find((c) => c.stepKind === 'song')!;
    const added = withItems(plan, addSong(plan, songSegment.stepId, C));
    expect(builderCards(added, SONGS).find((c) => c.stepId === songSegment.stepId)).toMatchObject({ songId: C, language: 'CEB', empty: false });
  });
});
