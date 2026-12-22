// The offline outbox: edits made on the phone, waiting to be sent. Pure functions over an ordered list, so every transition is tested without a
// database or a network; the store saves the list to SQLite after each change.
//
// Rules:
//  • One entry per plan at most for each kind of change. A second save of a plan replaces the first one's items but keeps the ORIGINAL base
//    version, so the server still detects an edit made elsewhere in between (409) instead of it being overwritten.
//  • A plan made on the phone and not sent yet (a Draft) has no server version. Later edits are folded into its pending create, never queued as
//    a save with no base.
//  • Deleting a Draft just drops it: the server never saw it. Deleting a sent plan drops its pending save and queues the delete.
//  • A 409 keeps the entry, marked 'conflict', with the server's version, until the person picks Keep Local or Use Server.
import type { CreateBody, SavePayload } from '@apccmma/web/plan-model.js';
import type { PlanItem, ServerPlan } from '../api/types';

export type OutboxOp = 'create' | 'save' | 'delete';
export type OutboxState = 'pending' | 'conflict' | 'failed';

interface Base {
  id: string;
  planId: string;
  state: OutboxState;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
  /** The server's plan, kept when a save came back 409. */
  serverVersion?: ServerPlan;
  /** When the next automatic try is allowed (ISO), after a network or server failure. */
  notBefore?: string;
}

export type OutboxEntry =
  | (Base & { op: 'create'; payload: CreateBody })
  | (Base & { op: 'save'; payload: SavePayload })
  | (Base & { op: 'delete'; payload: { id: string } });

export type PlanSyncStatus = 'synced' | 'queued' | 'draft' | 'conflict' | 'failed';

const forPlan = (queue: readonly OutboxEntry[], planId: string) => queue.filter((e) => e.planId === planId);

/** A brand-new plan made on the phone (New plan, Duplicate). */
export function enqueueCreate(queue: readonly OutboxEntry[], body: CreateBody, now: string, id: string): OutboxEntry[] {
  return [...queue, { id, op: 'create', planId: body.id, payload: body, state: 'pending', attempts: 0, createdAt: now, updatedAt: now }];
}

/**
 * A saved edit. `plan` is the plan as last saved on the server (its updatedAt is the base); `items` and `name` are the new ones. Returns the new
 * queue. An edit to a Draft is folded into its create.
 */
export function enqueueSave(
  queue: readonly OutboxEntry[],
  plan: Pick<ServerPlan, 'id' | 'name' | 'updatedAt'>,
  items: PlanItem[],
  now: string,
  id: string,
  name?: string,
): OutboxEntry[] {
  const mine = forPlan(queue, plan.id);
  if (mine.some((e) => e.op === 'delete')) return [...queue];
  const create = mine.find((e) => e.op === 'create');
  if (create && create.op === 'create') {
    return queue.map((e) =>
      e.id === create.id && e.op === 'create'
        ? { ...e, payload: { ...e.payload, items, ...(name !== undefined ? { name } : {}) }, updatedAt: now, state: e.state === 'failed' ? 'pending' : e.state, attempts: 0, lastError: undefined, notBefore: undefined }
        : e,
    );
  }
  const save = mine.find((e) => e.op === 'save');
  if (save && save.op === 'save') {
    return queue.map((e) =>
      e.id === save.id && e.op === 'save'
        ? {
            ...e,
            payload: { ...e.payload, items, ...(name !== undefined && name !== plan.name ? { name } : {}) },
            updatedAt: now,
            // A conflict stays a conflict until it is resolved; a failure gets a fresh try with the new edit.
            state: e.state === 'conflict' ? 'conflict' : 'pending',
            attempts: e.state === 'conflict' ? e.attempts : 0,
            lastError: e.state === 'conflict' ? e.lastError : undefined,
            notBefore: undefined,
          }
        : e,
    );
  }
  const payload: SavePayload = { id: plan.id, baseUpdatedAt: plan.updatedAt, items, ...(name !== undefined && name !== plan.name ? { name } : {}) };
  return [...queue, { id, op: 'save', planId: plan.id, payload, state: 'pending', attempts: 0, createdAt: now, updatedAt: now }];
}

/** Delete a plan. Returns the queue, and whether the plan only ever existed on this phone (a Draft), so nothing needs sending. */
export function enqueueDelete(queue: readonly OutboxEntry[], planId: string, now: string, id: string): { queue: OutboxEntry[]; localOnly: boolean } {
  const mine = forPlan(queue, planId);
  if (mine.some((e) => e.op === 'create')) return { queue: queue.filter((e) => e.planId !== planId), localOnly: true };
  if (mine.some((e) => e.op === 'delete')) return { queue: [...queue], localOnly: false };
  const rest = queue.filter((e) => e.planId !== planId);
  return { queue: [...rest, { id, op: 'delete', planId, payload: { id: planId }, state: 'pending', attempts: 0, createdAt: now, updatedAt: now }], localOnly: false };
}

/** The next entry to send: the oldest pending one whose wait (after a failure) is over. */
export function nextSendable(queue: readonly OutboxEntry[], now: string): OutboxEntry | null {
  return queue.find((e) => e.state === 'pending' && (!e.notBefore || e.notBefore <= now)) ?? null;
}

/** The queue with every backoff wait lifted: the person pressed Push, so everything pending is tried now. */
export const withoutWaits = (queue: readonly OutboxEntry[]): OutboxEntry[] => queue.map((e) => (e.notBefore ? { ...e, notBefore: undefined } : e));

/** When the soonest waiting entry may be tried again (ISO), or null when nothing is waiting out a failure. */
export const nextRetryAt = (queue: readonly OutboxEntry[]): string | null =>
  queue.reduce<string | null>((soonest, e) => (e.state === 'pending' && e.notBefore && (!soonest || e.notBefore < soonest) ? e.notBefore : soonest), null);

/** Waits after the 1st, 2nd … failure: 1 s, 2 s, 4 s … up to a minute. */
export const backoffMs = (attempts: number): number => Math.min(60_000, 1000 * 2 ** Math.max(0, attempts - 1));

export type SendResult =
  | { type: 'sent' }
  | { type: 'conflict'; serverVersion: ServerPlan; message: string }
  | { type: 'failed'; message: string }
  | { type: 'retry'; message: string };

/** The queue after an attempt to send entry `id`. */
export function applyResult(queue: readonly OutboxEntry[], id: string, result: SendResult, now: string): OutboxEntry[] {
  if (result.type === 'sent') return queue.filter((e) => e.id !== id);
  return queue.map((e): OutboxEntry => {
    if (e.id !== id) return e;
    if (result.type === 'conflict') return { ...e, state: 'conflict', serverVersion: result.serverVersion, lastError: result.message, updatedAt: now };
    if (result.type === 'failed') return { ...e, state: 'failed', lastError: result.message, updatedAt: now };
    const attempts = e.attempts + 1;
    return { ...e, attempts, lastError: result.message, notBefore: new Date(Date.parse(now) + backoffMs(attempts)).toISOString(), updatedAt: now };
  });
}

/**
 * A conflict resolved. 'local' sends the phone's items again on top of the server's version (its updatedAt becomes the base). 'server' drops
 * the phone's edit; the caller adopts the server's version. Returns the queue and the server version for the caller to store.
 */
export function resolveConflict(
  queue: readonly OutboxEntry[],
  id: string,
  choice: 'local' | 'server',
  now: string,
): { queue: OutboxEntry[]; serverVersion: ServerPlan | null } {
  const entry = queue.find((e) => e.id === id);
  if (!entry || entry.state !== 'conflict' || !entry.serverVersion) return { queue: [...queue], serverVersion: null };
  const serverVersion = entry.serverVersion;
  if (choice === 'server') return { queue: queue.filter((e) => e.id !== id), serverVersion };
  return {
    queue: queue.map((e): OutboxEntry => {
      if (e.id !== id || e.op !== 'save') return e;
      return { ...e, state: 'pending', attempts: 0, payload: { ...e.payload, baseUpdatedAt: serverVersion.updatedAt }, serverVersion: undefined, lastError: undefined, notBefore: undefined, updatedAt: now };
    }),
    serverVersion,
  };
}

/**
 * A create whose first answer never arrived (the connection dropped after the server saved it): the plan is on the server already. When the
 * server's copy is not what the phone holds, the entry becomes a conflicted save, so the person picks a version and nothing is overwritten.
 */
export function createAsConflict(queue: readonly OutboxEntry[], id: string, serverVersion: ServerPlan, now: string): OutboxEntry[] {
  return queue.map((e): OutboxEntry => {
    if (e.id !== id || e.op !== 'create') return e;
    const { payload, ...rest } = e;
    return {
      ...rest,
      op: 'save',
      payload: { id: payload.id, baseUpdatedAt: serverVersion.updatedAt, items: payload.items, ...(payload.name !== serverVersion.name ? { name: payload.name } : {}) },
      state: 'conflict',
      serverVersion,
      lastError: undefined,
      notBefore: undefined,
      updatedAt: now,
    };
  });
}

/** A failed entry thrown away (the person chose Discard). The caller puts the plan back to its server version. */
export const discardEntry = (queue: readonly OutboxEntry[], id: string): OutboxEntry[] => queue.filter((e) => e.id !== id);

/** A failed entry tried again. */
export const retryEntry = (queue: readonly OutboxEntry[], id: string, now: string): OutboxEntry[] =>
  queue.map((e) => (e.id === id && e.state === 'failed' ? { ...e, state: 'pending' as const, attempts: 0, lastError: undefined, notBefore: undefined, updatedAt: now } : e));

/** What a plan's card says about it. */
export function planStatus(queue: readonly OutboxEntry[], planId: string): { status: PlanSyncStatus; count: number } {
  const mine = forPlan(queue, planId);
  if (mine.length === 0) return { status: 'synced', count: 0 };
  if (mine.some((e) => e.state === 'conflict')) return { status: 'conflict', count: mine.length };
  if (mine.some((e) => e.state === 'failed')) return { status: 'failed', count: mine.length };
  if (mine.some((e) => e.op === 'create')) return { status: 'draft', count: mine.length };
  return { status: 'queued', count: mine.length };
}

/** Entries still to send or to look at, for the Sync hub's big number. */
export const queuedCount = (queue: readonly OutboxEntry[]): number => queue.length;

/** Plain description of an entry for the Sync hub and logs. Never includes plan contents. */
export function describeEntry(entry: OutboxEntry, planName: string): string {
  if (entry.op === 'create') return `New plan "${planName}"`;
  if (entry.op === 'delete') return `Delete "${planName}"`;
  return `Changes to "${planName}"`;
}
