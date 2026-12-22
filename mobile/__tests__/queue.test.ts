// The offline outbox's transitions: what a second edit, a delete, a 409, a failure and a retry do to the queue.
import type { CreateBody } from '@apccmma/web/plan-model.js';
import type { PlanItem, ServerPlan } from '@/lib/api/types';
import {
  applyResult,
  backoffMs,
  discardEntry,
  enqueueCreate,
  enqueueDelete,
  enqueueSave,
  nextSendable,
  planStatus,
  resolveConflict,
  retryEntry,
  type OutboxEntry,
} from '@/lib/sync/queue';

const T0 = '2026-12-18T10:00:00.000Z';
const T1 = '2026-12-18T10:01:00.000Z';
const T2 = '2026-12-18T10:02:00.000Z';
const item = (key: string, order: number): PlanItem => ({ key, order, kind: 'song', group: 'g' });
const plan = (updatedAt = 'v1'): ServerPlan => ({ id: 'p1', name: 'Christmas', date: '2026-12-25', kind: 'mass', items: [], updatedAt });
const body: CreateBody = { id: 'p2', name: 'New', date: '2026-12-27', kind: 'mass', items: [] };

test('a first save queues one entry with the server version as its base', () => {
  const q = enqueueSave([], plan('v1'), [item('a', 1)], T0, 'e1');
  expect(q).toHaveLength(1);
  expect(q[0]).toMatchObject({ op: 'save', state: 'pending', attempts: 0, payload: { id: 'p1', baseUpdatedAt: 'v1', items: [item('a', 1)] } });
});

test('a second save replaces the items but keeps the ORIGINAL base, so a change elsewhere is still caught', () => {
  const first = enqueueSave([], plan('v1'), [item('a', 1)], T0, 'e1');
  const second = enqueueSave(first, plan('v2-pulled-meanwhile'), [item('b', 1)], T1, 'e2');
  expect(second).toHaveLength(1);
  const entry = second[0] as Extract<OutboxEntry, { op: 'save' }>;
  expect(entry.payload.baseUpdatedAt).toBe('v1');
  expect(entry.payload.items).toEqual([item('b', 1)]);
  expect(entry.updatedAt).toBe(T1);
});

test('a rename is sent only when the name changed', () => {
  expect(enqueueSave([], plan(), [], T0, 'e1', 'Christmas')[0]!.payload).not.toHaveProperty('name');
  expect(enqueueSave([], plan(), [], T0, 'e1', 'Christmas Eve')[0]!.payload).toHaveProperty('name', 'Christmas Eve');
});

test('an edit of a Draft is folded into its create; nothing is ever saved without a base', () => {
  const q = enqueueSave(enqueueCreate([], body, T0, 'c1'), { id: 'p2', name: 'New', updatedAt: '' }, [item('a', 1)], T1, 'e2');
  expect(q).toHaveLength(1);
  expect(q[0]).toMatchObject({ op: 'create', payload: { id: 'p2', items: [item('a', 1)] } });
  expect(planStatus(q, 'p2').status).toBe('draft');
});

test('deleting a Draft drops it without sending anything', () => {
  const { queue, localOnly } = enqueueDelete(enqueueCreate([], body, T0, 'c1'), 'p2', T1, 'd1');
  expect(localOnly).toBe(true);
  expect(queue).toEqual([]);
});

test('deleting a sent plan drops its pending save and queues the delete; later edits are ignored', () => {
  const saved = enqueueSave([], plan(), [item('a', 1)], T0, 'e1');
  const { queue, localOnly } = enqueueDelete(saved, 'p1', T1, 'd1');
  expect(localOnly).toBe(false);
  expect(queue.map((e) => e.op)).toEqual(['delete']);
  expect(enqueueSave(queue, plan(), [item('b', 1)], T2, 'e3')).toEqual(queue);
});

test('a network failure waits with backoff; a sent entry leaves the queue', () => {
  const q = enqueueSave([], plan(), [], T0, 'e1');
  const waiting = applyResult(q, 'e1', { type: 'retry', message: 'Offline' }, T0);
  expect(waiting[0]).toMatchObject({ state: 'pending', attempts: 1, lastError: 'Offline' });
  expect(nextSendable(waiting, T0)).toBeNull();
  expect(nextSendable(waiting, new Date(Date.parse(T0) + backoffMs(1)).toISOString())?.id).toBe('e1');
  expect(applyResult(waiting, 'e1', { type: 'sent' }, T1)).toEqual([]);
});

test('backoff doubles and stops at a minute', () => {
  expect([1, 2, 3, 4].map(backoffMs)).toEqual([1000, 2000, 4000, 8000]);
  expect(backoffMs(20)).toBe(60_000);
});

describe('a 409 conflict', () => {
  const server = { ...plan('v9'), items: [item('z', 1)] };
  const conflicted = applyResult(enqueueSave([], plan('v1'), [item('a', 1)], T0, 'e1'), 'e1', { type: 'conflict', serverVersion: server, message: 'Changed elsewhere' }, T1);

  test('keeps the entry, marked conflict, with the server version, and it is not sent again on its own', () => {
    expect(conflicted[0]).toMatchObject({ state: 'conflict', serverVersion: server });
    expect(nextSendable(conflicted, T2)).toBeNull();
    expect(planStatus(conflicted, 'p1').status).toBe('conflict');
  });

  test('another edit keeps it a conflict', () => {
    expect(enqueueSave(conflicted, plan('v1'), [item('b', 1)], T2, 'e2')[0]).toMatchObject({ state: 'conflict' });
  });

  test('Keep Local sends the phone’s items on top of the server version', () => {
    const { queue, serverVersion } = resolveConflict(conflicted, 'e1', 'local', T2);
    expect(serverVersion).toBe(server);
    expect(queue[0]).toMatchObject({ state: 'pending', attempts: 0, payload: { baseUpdatedAt: 'v9', items: [item('a', 1)] } });
    expect(queue[0]).not.toHaveProperty('serverVersion', server);
  });

  test('Use Server drops the phone’s edit', () => {
    const { queue, serverVersion } = resolveConflict(conflicted, 'e1', 'server', T2);
    expect(queue).toEqual([]);
    expect(serverVersion).toBe(server);
  });

  test('resolving something that is not a conflict changes nothing', () => {
    const pending = enqueueSave([], plan(), [], T0, 'e1');
    expect(resolveConflict(pending, 'e1', 'local', T1)).toEqual({ queue: pending, serverVersion: null });
  });
});

test('a refused change is marked failed until Retry or Discard', () => {
  const failed = applyResult(enqueueSave([], plan(), [], T0, 'e1'), 'e1', { type: 'failed', message: 'Refused' }, T1);
  expect(planStatus(failed, 'p1').status).toBe('failed');
  expect(nextSendable(failed, T2)).toBeNull();
  expect(retryEntry(failed, 'e1', T2)[0]).toMatchObject({ state: 'pending', attempts: 0, lastError: undefined });
  expect(discardEntry(failed, 'e1')).toEqual([]);
});

test('a plan with nothing waiting is Synced; with waiting edits it is queued', () => {
  expect(planStatus([], 'p1')).toEqual({ status: 'synced', count: 0 });
  expect(planStatus(enqueueSave([], plan(), [], T0, 'e1'), 'p1')).toEqual({ status: 'queued', count: 1 });
});
