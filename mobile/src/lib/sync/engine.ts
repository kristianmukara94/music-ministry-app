// Sending the outbox and pulling the church's changes. The network and storage come in as `deps`, so the whole flow is tested with fakes.
//
// Push: entries go oldest first. Create → plan-create, save → plan-save (with the base version), delete → plan-delete. A 409 on a save keeps
// the entry as a conflict with the server's version. No network or a server hiccup stops the drain and waits (backoff). A sign-in that has
// ended stops everything and asks for a new sign-in. Anything else the server refuses is marked failed with its own plain message.
// Pull: plan-sync-pull from the stored cursor until `more` is false; a plan with an unsent local edit keeps that edit.
import { ApiError } from '../api/errors';
import type { CreateBody, SavePayload } from '@apccmma/web/plan-model.js';
import type { PullPage, ServerPlan } from '../api/types';
import { applyResult, createAsConflict, nextSendable, type OutboxEntry, type SendResult } from './queue';

export interface PushDeps {
  getQueue: () => OutboxEntry[];
  setQueue: (queue: OutboxEntry[]) => Promise<void>;
  create: (body: CreateBody) => Promise<{ plan: ServerPlan }>;
  save: (payload: SavePayload) => Promise<{ savedAt: string; name: string; appearance: unknown }>;
  remove: (id: string) => Promise<unknown>;
  /** One plan as the server holds it now, or null when this church has no such plan (plan-get). */
  fetchPlan: (id: string) => Promise<ServerPlan | null>;
  /** Called after an entry is sent, with what the server now holds (null after a delete). `stillEdited` is true when newer edits wait. */
  onSent: (entry: OutboxEntry, server: ServerPlan | null, stillEdited: boolean) => Promise<void>;
  now: () => string;
}

export interface PushOutcome {
  sent: number;
  conflicts: number;
  failed: number;
  /** True when the drain stopped to wait (offline, timeout, server busy). */
  waiting: boolean;
  /** True when the session has ended: the caller signs the person out. */
  authEnded: boolean;
}

/** What a failed send means for its entry. */
export function classifySendError(err: unknown, entry: OutboxEntry): SendResult | 'auth' {
  if (!(err instanceof ApiError)) return { type: 'retry', message: 'Something went wrong. It will be sent again.' };
  if (err.kind === 'auth') return 'auth';
  if (err.retryable) return { type: 'retry', message: err.message };
  if (err.kind === 'conflict' && entry.op === 'save') {
    const serverVersion = err.body?.serverVersion as ServerPlan | undefined;
    if (serverVersion && typeof serverVersion.updatedAt === 'string') return { type: 'conflict', serverVersion, message: err.message };
  }
  if (err.kind === 'notFound' && entry.op === 'delete') return { type: 'sent' };
  if (err.kind === 'notFound' && entry.op === 'save') return { type: 'failed', message: 'This plan was deleted on the website, so this change cannot be saved.' };
  return { type: 'failed', message: err.message };
}

/** The server's plan after a successful save: the phone's version with the server's new version token, name and look. */
export function savedPlan(base: ServerPlan, payload: SavePayload, result: { savedAt: string; name: string; appearance: unknown }): ServerPlan {
  return { ...base, items: payload.items, name: result.name, appearance: result.appearance, updatedAt: result.savedAt };
}

/** The same content whatever order the keys are in (the server stores plans as JSONB, which reorders them). */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );

/**
 * plan-create refuses an id that exists, with a 409 that carries no Mass-time clash. The id is a random UUID this phone made, so that means an
 * earlier try reached the server and only its answer was lost. Returns the server's plan, or null when the refusal means something else.
 */
async function alreadyCreated(deps: PushDeps, entry: OutboxEntry, err: unknown): Promise<ServerPlan | null> {
  if (entry.op !== 'create' || !(err instanceof ApiError) || err.kind !== 'conflict' || err.body?.conflict) return null;
  return deps.fetchPlan(entry.planId);
}

export async function pushOutbox(deps: PushDeps, basePlan: (planId: string) => ServerPlan | null, maxSends = 50): Promise<PushOutcome> {
  const outcome: PushOutcome = { sent: 0, conflicts: 0, failed: 0, waiting: false, authEnded: false };
  for (let i = 0; i < maxSends; i += 1) {
    const entry = nextSendable(deps.getQueue(), deps.now());
    if (!entry) break;
    let result: SendResult;
    let server: ServerPlan | null = null;
    try {
      if (entry.op === 'create') {
        server = (await deps.create(entry.payload)).plan;
      } else if (entry.op === 'save') {
        const saved = await deps.save(entry.payload);
        const base = basePlan(entry.planId);
        server = base ? savedPlan(base, entry.payload, saved) : null;
      } else {
        await deps.remove(entry.payload.id);
      }
      result = { type: 'sent' };
    } catch (thrown) {
      let err: unknown = thrown;
      let existing: ServerPlan | null = null;
      try {
        existing = await alreadyCreated(deps, entry, thrown);
      } catch (lookupError) {
        // The check itself failed (offline again, sign-in ended): that decides what happens to the entry.
        err = lookupError;
      }
      if (existing && entry.op === 'create') {
        if (existing.name !== entry.payload.name || canonical(existing.items) !== canonical(entry.payload.items)) {
          await deps.setQueue(createAsConflict(deps.getQueue(), entry.id, existing, deps.now()));
          outcome.conflicts += 1;
          continue;
        }
        server = existing;
        result = { type: 'sent' };
      } else {
        const classified = classifySendError(err, entry);
        if (classified === 'auth') {
          outcome.authEnded = true;
          break;
        }
        result = classified;
      }
    }

    const current = deps.getQueue().find((e) => e.id === entry.id);
    const editedMeanwhile = Boolean(current && current.updatedAt !== entry.updatedAt);
    if (result.type === 'sent') {
      outcome.sent += 1;
      if (editedMeanwhile && current && server && (current.op === 'save' || current.op === 'create')) {
        // A newer edit arrived while this one was on its way: it goes next, as a save on top of what the server now has.
        const followUp: OutboxEntry = {
          id: current.id,
          op: 'save',
          planId: current.planId,
          payload: { id: current.planId, baseUpdatedAt: server.updatedAt, items: current.payload.items, ...(current.op === 'save' && current.payload.name ? { name: current.payload.name } : {}) },
          state: 'pending',
          attempts: 0,
          createdAt: current.createdAt,
          updatedAt: current.updatedAt,
        };
        await deps.setQueue(deps.getQueue().map((e) => (e.id === current.id ? followUp : e)));
        await deps.onSent(entry, server, true);
      } else {
        await deps.setQueue(applyResult(deps.getQueue(), entry.id, result, deps.now()));
        await deps.onSent(entry, entry.op === 'delete' ? null : server, false);
      }
      continue;
    }
    await deps.setQueue(applyResult(deps.getQueue(), entry.id, result, deps.now()));
    if (result.type === 'conflict') outcome.conflicts += 1;
    if (result.type === 'failed') outcome.failed += 1;
    if (result.type === 'retry') {
      outcome.waiting = true;
      break;
    }
  }
  return outcome;
}

export interface PullDeps {
  getCursor: () => Promise<string | null>;
  setCursor: (cursor: string | null) => Promise<void>;
  fetchPage: (cursor: string | null) => Promise<PullPage>;
  /** Stores one page of plans. Called once per page. */
  applyPlans: (plans: ServerPlan[]) => Promise<void>;
}

/** Pulls every page after the stored cursor. Returns how many plans changed. At most `maxPages` pages per run, so a huge backlog cannot spin. */
export async function pullAll(deps: PullDeps, maxPages = 50): Promise<number> {
  let cursor = await deps.getCursor();
  let changed = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await deps.fetchPage(cursor);
    if (result.plans.length) await deps.applyPlans(result.plans);
    changed += result.plans.length;
    if (result.cursor !== cursor) {
      cursor = result.cursor;
      await deps.setCursor(cursor);
    }
    if (!result.more) break;
  }
  return changed;
}
