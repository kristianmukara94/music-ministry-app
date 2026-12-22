// The offline copy against a real SQLite database: Node's own node:sqlite stands in for expo-sqlite (same SQL engine, same statements), so the
// migrations, the outbox round trip and the sign-out wipe are checked for real rather than against the default mock, which returns nothing.
jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
  type MockParam = string | number | null;
  return {
    openDatabaseAsync: async () => {
      const db = new DatabaseSync(':memory:');
      return {
        execAsync: async (sql: string) => {
          // In-memory databases have no WAL; the pragma is accepted and ignored, as on a device it is honoured.
          db.exec(sql);
        },
        runAsync: async (sql: string, ...params: MockParam[]) => {
          const r = db.prepare(sql).run(...params);
          return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
        },
        getFirstAsync: async (sql: string, ...params: MockParam[]) => db.prepare(sql).get(...params) ?? null,
        getAllAsync: async (sql: string, ...params: MockParam[]) => db.prepare(sql).all(...params),
        withTransactionAsync: async (fn: () => Promise<void>) => {
          db.exec('BEGIN');
          try {
            await fn();
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }
        },
      };
    },
  };
});

import * as db from '@/db/database';
import { enqueueSave } from '@/lib/sync/queue';
import type { ServerPlan } from '@/lib/api/types';

const plan: ServerPlan = { id: 'p1', name: 'Christmas', date: '2026-12-25', kind: 'mass', items: [], updatedAt: '2026-12-18T10:00:00.000Z' } as ServerPlan;

test('migrations run and the outbox keeps its entries, in order, across a save and load', async () => {
  let queue = enqueueSave([], plan, [{ slot: 1, songId: 'a' }] as never, '2026-12-19T08:00:00.000Z', 'q1');
  queue = enqueueSave(queue, { ...plan, id: 'p2' }, [], '2026-12-19T08:01:00.000Z', 'q2');
  await db.saveOutbox(queue);
  expect(await db.loadOutbox()).toEqual(queue);

  // Rewritten whole: a resolved entry is gone after the next save.
  await db.saveOutbox(queue.slice(1));
  expect((await db.loadOutbox()).map((e) => e.id)).toEqual(['q2']);
});

test('plans, settings and the wipe on a change of church', async () => {
  await db.putPlan({ id: plan.id, server: plan, local: null });
  expect(await db.loadPlans()).toEqual([{ id: plan.id, server: plan, local: null }]);
  await db.setSetting('theme', 'light');
  await db.setSetting('builder_drafts', '{}');
  await db.addLog('info', 'Pulled 1 plan');

  await db.wipeChurchData();
  expect(await db.loadPlans()).toEqual([]);
  expect(await db.loadOutbox()).toEqual([]);
  expect(await db.loadLog()).toEqual([]);
  expect(await db.getSetting('builder_drafts')).toBeNull();
  // The phone's own preferences are not church data.
  expect(await db.getSetting('theme')).toBe('light');
});

test('a save made while a sync is storing the song list waits its turn, and both are kept', async () => {
  const songs = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, title: `Song ${i}`, category: '', language: 'English' }));
  const queue = enqueueSave([], plan, [], '2026-12-19T08:00:00.000Z', 'q9');
  // All started together, as a background sync and a tap on Save are. Overlapping transactions would throw here.
  await Promise.all([
    db.replaceSongs(songs),
    db.saveOutbox(queue),
    db.putPlans([{ id: plan.id, server: plan, local: null }]),
    db.addLog('pull', 'Pulled 1'),
    db.replaceUsage({ s1: ['p1'] }),
  ]);
  expect(await db.loadSongs()).toHaveLength(40);
  expect(await db.loadOutbox()).toEqual(queue);
  expect(await db.loadPlans()).toHaveLength(1);
  expect(await db.loadUsage()).toEqual({ s1: ['p1'] });
});

test('a write that fails does not block the ones after it', async () => {
  const twice = { id: 'dup', title: 'Same id twice', category: '', language: 'English' };
  await expect(db.replaceSongs([twice, twice])).rejects.toThrow();
  // Rolled back: the list from before is still there.
  expect(await db.loadSongs()).toHaveLength(40);
  await db.setSetting('theme', 'dark');
  expect(await db.getSetting('theme')).toBe('dark');
});
