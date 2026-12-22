// Pushing the outbox and pulling changes, with fake network and storage.
import { ApiError } from '@/lib/api/errors';
import type { PlanItem, ServerPlan } from '@/lib/api/types';
import { classifySendError, pullAll, pushOutbox, type PushDeps } from '@/lib/sync/engine';
import { enqueueCreate, enqueueDelete, enqueueSave, type OutboxEntry } from '@/lib/sync/queue';

const T0 = '2026-12-18T10:00:00.000Z';
const item = (key: string): PlanItem => ({ key, order: 1, kind: 'song', group: 'g' });
const plan = (id: string, updatedAt: string, items: PlanItem[] = []): ServerPlan => ({ id, name: id, date: '2026-12-25', kind: 'mass', items, updatedAt });

function harness(initial: OutboxEntry[], overrides: Partial<PushDeps> = {}) {
  let queue = initial;
  const sent: { entry: OutboxEntry; server: ServerPlan | null; stillEdited: boolean }[] = [];
  const deps: PushDeps = {
    getQueue: () => queue,
    setQueue: async (next) => {
      queue = next;
    },
    create: async (body) => ({ plan: { ...plan(body.id, 'created-v1'), items: body.items } }),
    save: async () => ({ savedAt: 'saved-v2', name: 'p1', appearance: null }),
    remove: async () => ({ ok: true }),
    fetchPlan: async () => null,
    onSent: async (entry, server, stillEdited) => {
      sent.push({ entry, server, stillEdited });
    },
    now: () => T0,
    ...overrides,
  };
  return { deps, sent, queue: () => queue };
}

test('entries go oldest first and leave the queue once sent', async () => {
  const q = enqueueSave(enqueueCreate([], { id: 'p2', name: 'p2', date: '2026-12-27', kind: 'mass', items: [] }, T0, 'c1'), plan('p1', 'v1'), [item('a')], T0, 's1');
  const h = harness(q);
  const outcome = await pushOutbox(h.deps, (id) => plan(id, 'v1'));
  expect(outcome).toMatchObject({ sent: 2, conflicts: 0, failed: 0, waiting: false, authEnded: false });
  expect(h.queue()).toEqual([]);
  expect(h.sent.map((s) => s.entry.op)).toEqual(['create', 'save']);
  expect(h.sent[1]!.server?.updatedAt).toBe('saved-v2');
});

test('a 409 keeps the save as a conflict with the server version', async () => {
  const serverVersion = plan('p1', 'v9', [item('z')]);
  const h = harness(enqueueSave([], plan('p1', 'v1'), [item('a')], T0, 's1'), {
    save: async () => {
      throw new ApiError('conflict', 'Changed elsewhere', 409, { error: 'Changed elsewhere', serverVersion });
    },
  });
  const outcome = await pushOutbox(h.deps, (id) => plan(id, 'v1'));
  expect(outcome.conflicts).toBe(1);
  expect(h.queue()[0]).toMatchObject({ state: 'conflict', serverVersion });
});

test('offline stops the drain and waits; nothing is lost', async () => {
  const h = harness(enqueueSave([], plan('p1', 'v1'), [item('a')], T0, 's1'), {
    save: async () => {
      throw new ApiError('offline', 'No connection');
    },
  });
  const outcome = await pushOutbox(h.deps, (id) => plan(id, 'v1'));
  expect(outcome).toMatchObject({ waiting: true, sent: 0 });
  expect(h.queue()[0]).toMatchObject({ state: 'pending', attempts: 1 });
});

test('an ended sign-in stops everything', async () => {
  const h = harness(enqueueSave([], plan('p1', 'v1'), [item('a')], T0, 's1'), {
    save: async () => {
      throw new ApiError('auth', 'Sign in again', 401);
    },
  });
  const outcome = await pushOutbox(h.deps, (id) => plan(id, 'v1'));
  expect(outcome.authEnded).toBe(true);
  expect(h.queue()).toHaveLength(1);
});

test('an edit made while a save was on its way goes next, based on what the server now has', async () => {
  let h: ReturnType<typeof harness>;
  h = harness(enqueueSave([], plan('p1', 'v1'), [item('a')], T0, 's1'), {
    save: async () => {
      // The planner saves again while the first save is in flight.
      await h.deps.setQueue(enqueueSave(h.deps.getQueue(), plan('p1', 'v1'), [item('b')], '2026-12-18T10:00:05.000Z', 's2'));
      return { savedAt: 'saved-v2', name: 'p1', appearance: null };
    },
  });
  // Only one send in this run, so the follow-up can be inspected.
  await pushOutbox(h.deps, (id) => plan(id, 'v1'), 1);
  expect(h.queue()).toHaveLength(1);
  expect(h.queue()[0]).toMatchObject({ op: 'save', state: 'pending', payload: { baseUpdatedAt: 'saved-v2', items: [item('b')] } });
  expect(h.sent[0]!.stillEdited).toBe(true);
});

test('deleting a plan the server no longer has counts as done', async () => {
  const { queue } = enqueueDelete([], 'p1', T0, 'd1');
  const h = harness(queue, {
    remove: async () => {
      throw new ApiError('notFound', 'Not found', 404);
    },
  });
  const outcome = await pushOutbox(h.deps, () => null);
  expect(outcome.sent).toBe(1);
  expect(h.queue()).toEqual([]);
});

test('what each error means for an entry', () => {
  const save = enqueueSave([], plan('p1', 'v1'), [], T0, 's1')[0]!;
  expect(classifySendError(new ApiError('auth', 'x', 401), save)).toBe('auth');
  expect(classifySendError(new ApiError('timeout', 'x'), save)).toMatchObject({ type: 'retry' });
  expect(classifySendError(new ApiError('server', 'x', 503), save)).toMatchObject({ type: 'retry' });
  expect(classifySendError(new ApiError('notFound', 'x', 404), save)).toMatchObject({ type: 'failed' });
  expect(classifySendError(new ApiError('validation', 'Nothing was saved.', 400), save)).toEqual({ type: 'failed', message: 'Nothing was saved.' });
  expect(classifySendError(new Error('boom'), save)).toMatchObject({ type: 'retry' });
  // A 409 without the server's version (a Mass-time clash) is a plain failure, not a conflict to resolve.
  expect(classifySendError(new ApiError('conflict', 'Time taken', 409, { conflict: {} }), save)).toMatchObject({ type: 'failed' });
});

test('pull reads every page from the stored cursor and stores the new cursor', async () => {
  const pages = [
    { plans: [plan('a', 'v1')], cursor: 'c1', more: true },
    { plans: [plan('b', 'v1'), plan('c', 'v1')], cursor: 'c2', more: false },
  ];
  const fetched: (string | null)[] = [];
  const applied: string[] = [];
  let stored: string | null = null;
  const changed = await pullAll({
    getCursor: async () => stored,
    setCursor: async (c) => {
      stored = c;
    },
    fetchPage: async (cursor) => {
      fetched.push(cursor);
      return pages[fetched.length - 1]!;
    },
    applyPlans: async (plans) => {
      applied.push(...plans.map((p) => p.id));
    },
  });
  expect(changed).toBe(3);
  expect(fetched).toEqual([null, 'c1']);
  expect(applied).toEqual(['a', 'b', 'c']);
  expect(stored).toBe('c2');
});

describe('a create whose answer was lost on the way back', () => {
  const body = { id: 'p7', name: 'p7', date: '2026-12-25', kind: 'mass' as const, items: [item('a')] };
  const taken = async () => {
    throw new ApiError('conflict', 'Nothing was saved.', 409, { error: 'Nothing was saved.' });
  };

  test('counts as sent when the server holds the same plan, whatever order its fields come back in', async () => {
    const h = harness(enqueueCreate([], body, T0, 'c1'), {
      create: taken,
      fetchPlan: async (id) => ({ ...plan(id, 'created-v1'), items: [{ group: 'g', kind: 'song', order: 1, key: 'a' }] }),
    });
    const outcome = await pushOutbox(h.deps, () => null);
    expect(outcome).toMatchObject({ sent: 1, failed: 0, conflicts: 0 });
    expect(h.queue()).toEqual([]);
    expect(h.sent[0]!.server?.updatedAt).toBe('created-v1');
  });

  test('asks which version to keep when the two differ, instead of overwriting', async () => {
    const h = harness(enqueueCreate([], body, T0, 'c1'), { create: taken, fetchPlan: async (id) => plan(id, 'created-v1', [item('z')]) });
    const outcome = await pushOutbox(h.deps, () => null);
    expect(outcome).toMatchObject({ sent: 0, conflicts: 1 });
    expect(h.queue()[0]).toMatchObject({ op: 'save', state: 'conflict', payload: { baseUpdatedAt: 'created-v1', items: [item('a')] } });
  });

  test('is a plain refusal for a Mass-time clash, or when this church has no such plan', async () => {
    const lookups: string[] = [];
    const fetchPlan = async (id: string) => {
      lookups.push(id);
      return null;
    };
    const clash = harness(enqueueCreate([], body, T0, 'c1'), {
      create: async () => {
        throw new ApiError('conflict', 'Time taken', 409, { conflict: { id: 'other' } });
      },
      fetchPlan,
    });
    expect((await pushOutbox(clash.deps, () => null)).failed).toBe(1);
    expect(lookups).toEqual([]);
    const unknown = harness(enqueueCreate([], body, T0, 'c1'), { create: taken, fetchPlan });
    expect((await pushOutbox(unknown.deps, () => null)).failed).toBe(1);
  });

  test('is tried again later when the check itself finds no connection', async () => {
    const h = harness(enqueueCreate([], body, T0, 'c1'), {
      create: taken,
      fetchPlan: async () => {
        throw new ApiError('offline', 'No connection');
      },
    });
    expect((await pushOutbox(h.deps, () => null)).waiting).toBe(true);
    expect(h.queue()[0]).toMatchObject({ op: 'create', state: 'pending', attempts: 1 });
  });
});
