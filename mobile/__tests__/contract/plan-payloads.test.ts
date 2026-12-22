// The plans the phone sends, run through the server's own validator (server/lib/plan-sync.js checkItems, read-only), so a field or shape the
// server would refuse ("Nothing was saved.") fails here first. Also pins the song wire field name: `code`, never anything with "hymn" in it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { duplicateRequest, newPlanRequest, savePayload } from '@apccmma/web/plan-model.js';
import type { PlanItem, ServerPlan, WireSong } from '@/lib/api/types';
import { addSegment, addSong, builderCards, dropCard, nudgeCard, removeEntry, replaceEntry } from '@/lib/plan/builder';
import { enqueueSave } from '@/lib/sync/queue';

// The server's module, untouched (it is plain JS outside the app's TypeScript project, so it is loaded with a typed require).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkItems, checkPlanDetails } = require('../../../server/lib/plan-sync.js') as {
  checkItems: (items: unknown, songIds: Set<string>) => unknown[];
  checkPlanDetails: (input: Record<string, unknown>, current?: Record<string, unknown>) => Record<string, unknown>;
};

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const SONG_IDS = new Set([A, B, C]);
const SONGS: WireSong[] = [A, B, C].map((id, i) => ({ id, title: `Song ${i + 1}`, category: 'Communion', language: 'English' }));

const accepted = (items: PlanItem[] | null | undefined) => {
  if (!items) throw new Error('the edit did not apply');
  expect(() => checkItems(items, SONG_IDS)).not.toThrow();
  return items;
};

const mass = (items: PlanItem[] = []): ServerPlan => ({ id: 'm', name: 'Christmas', date: '2026-12-25', kind: 'mass', items, updatedAt: '2026-12-18T10:00:00.000Z' });
const session = (items: PlanItem[] = []): ServerPlan => ({ id: 'w', name: 'Night', date: '2026-12-26', kind: 'pw', items, updatedAt: '2026-12-18T10:00:00.000Z' });

test('Holy Mass edits produce items the server accepts', () => {
  let plan = mass();
  plan = { ...plan, items: accepted(addSong(plan, 's1', A)) };
  plan = { ...plan, items: accepted(addSong(plan, 's16', B)) };
  plan = { ...plan, items: accepted(addSong(plan, 's16', C)) };
  let cards = builderCards(plan, SONGS);
  plan = { ...plan, items: accepted(dropCard(plan, cards, cards.findIndex((c) => c.songId === A), cards.findIndex((c) => c.stepId === 's17'))?.items) };
  cards = builderCards(plan, SONGS);
  plan = { ...plan, items: accepted(nudgeCard(plan, cards, cards.findIndex((c) => c.songId === C), -1)?.items) };
  plan = { ...plan, items: accepted(replaceEntry(plan, 's16', 0, A).items) };
  accepted(removeEntry(plan, 's16', 0));
});

test('P&W edits, including a new segment, produce items the server accepts', () => {
  let plan = session();
  const added = addSegment(plan, 'Response song');
  plan = { ...plan, items: accepted(added.items) };
  const cards = builderCards(plan, SONGS);
  const songSegment = cards.find((c) => c.stepKind === 'song')!;
  plan = { ...plan, items: accepted(addSong(plan, songSegment.stepId, A)) };
  accepted(dropCard(plan, builderCards(plan, SONGS), 0, 2)?.items);
});

test('the save, create and duplicate bodies carry what the server reads', () => {
  const plan = { ...mass(), items: accepted(addSong(mass(), 's1', A)) };
  const save = savePayload(plan, plan.items);
  expect(save).toMatchObject({ id: 'm', baseUpdatedAt: '2026-12-18T10:00:00.000Z' });
  accepted(save.items);
  const create = newPlanRequest({ name: ' New plan ', date: '2026-12-27', kind: 'mass' }, '44444444-4444-4444-8444-444444444444');
  expect(create).toMatchObject({ name: 'New plan', date: '2026-12-27', kind: 'mass', items: [] });
  accepted(duplicateRequest(plan, '55555555-5555-4555-8555-555555555555').items);
});

test('the song list sends the songbook number as `code`, which the app reads', () => {
  const source = readFileSync(path.resolve(__dirname, '../../../server/lib/plan-editing.js'), 'utf8');
  expect(source).toMatch(/code: s\.hymnal_code \?\? ''/);
  const types = readFileSync(path.resolve(__dirname, '../../src/lib/api/types.ts'), 'utf8');
  const wireSong = /interface WireSong \{([\s\S]*?)\n\}/.exec(types)?.[1] ?? '';
  expect(wireSong).toMatch(/\bcode\?: string \| null;/);
  expect(wireSong).not.toMatch(/hymn\w*\??:/i);
});

// The phone's plan-save body is only { id, baseUpdatedAt, items, name? }. That is safe only because plan-save keeps whatever a request
// leaves out: the Holy Mass time and language (checkPlanDetails), the Content Hub (`body.contentHubItems === undefined` keeps the plan's) and
// the look (checkAppearance with no value keeps the stored one). If the phone ever sends one of those, or the server ever starts clearing
// what is left out, a save from the phone would wipe the laptop's schedule, Hub entries or appearance. These pin both sides.
test('a save from the phone sends only items and name, and the server keeps what it leaves out', () => {
  const plan = { ...mass(), items: accepted(addSong(mass(), 's1', A)) };
  const [entry] = enqueueSave([], plan, plan.items, '2026-12-19T08:00:00.000Z', 'q1', 'Christmas Day');
  if (!entry || entry.op !== 'save') throw new Error('expected a save entry');
  expect(Object.keys(entry.payload).sort()).toEqual(['baseUpdatedAt', 'id', 'items', 'name']);
  accepted(entry.payload.items);

  const stored = { kind: 'mass', language: 'TL', massTime: '06:00', massLanguage: 'Tagalog' };
  const kept = checkPlanDetails(entry.payload as unknown as Record<string, unknown>, stored);
  expect(kept).toMatchObject({ language: 'TL', massTime: stored.massTime, massLanguage: 'Tagalog' });

  const save = readFileSync(path.resolve(__dirname, '../../../server/lib/plan-editing.js'), 'utf8');
  expect(save).toMatch(/body\.contentHubItems === undefined \? hubOf\(row\.body\)/);
  expect(save).toMatch(/checkAppearance\(body\.appearance, row\.body\?\.appearance\)/);
});
