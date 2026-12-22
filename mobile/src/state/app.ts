// The app's state and everything that changes it. The screens read with useApp(selector) and call the actions below. Every change to plans,
// songs or the outbox is written to SQLite first-class, so the app opens offline with exactly what it last had.
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import * as api from '@/lib/api/endpoints';
import { ApiError, messageOf } from '@/lib/api/errors';
import type { PlanItem, ServerPlan, WireSong } from '@/lib/api/types';
import { clearSession, expiryOf, isExpired, loadSession, saveSession, type StoredSession } from '@/lib/auth/session';
import { isChurchCode, type InviteLink, type SignInMode } from '@/lib/auth/deepLink';
import * as db from '@/db/database';
import type { LogEntry, StoredPlan } from '@/db/database';
import { pullAll, pushOutbox } from '@/lib/sync/engine';
import {
  discardEntry as discardFromQueue,
  enqueueCreate,
  enqueueDelete,
  enqueueSave,
  resolveConflict as resolveInQueue,
  nextRetryAt,
  retryEntry as retryInQueue,
  withoutWaits,
  type OutboxEntry,
} from '@/lib/sync/queue';
import { addSong } from '@/lib/plan/builder';
import type { CreateBody } from '@apccmma/web/plan-model.js';
import type { ThemePreference } from '@/theme/tokens';
import { haptic } from '@/lib/haptics';
import { showToast } from './toast';
import { loadDrafts, clearAllDrafts, rebaseDraft } from './drafts';

export type HealthState = { state: 'checking' | 'online' | 'offline'; version: string | null };

export interface AppState {
  ready: boolean;
  session: StoredSession | null;
  /** Set once biometrics (or a password sign-in) has opened the app this launch. */
  unlocked: boolean;
  /** Why the person is back on the sign-in screen, when it was not their choice. */
  signOutReason: string | null;
  plans: Record<string, StoredPlan>;
  songs: WireSong[];
  songsUpdatedAt: string | null;
  usage: Record<string, string[]>;
  outbox: OutboxEntry[];
  log: LogEntry[];
  lastSyncAt: string | null;
  online: boolean | null;
  health: HealthState;
  syncing: null | 'pull' | 'push';
  themePref: ThemePreference;
  biometricEnabled: boolean;
  /** The church code from the last real sign-in or an invite link. Not a secret; a name is never taken from a link. */
  savedChurchCode: string | null;
  invite: InviteLink | null;
}

export const useApp = create<AppState>(() => ({
  ready: false,
  session: null,
  unlocked: false,
  signOutReason: null,
  plans: {},
  songs: [],
  songsUpdatedAt: null,
  usage: {},
  outbox: [],
  log: [],
  lastSyncAt: null,
  online: null,
  health: { state: 'checking', version: null },
  syncing: null,
  themePref: 'dark',
  biometricEnabled: false,
  savedChurchCode: null,
  invite: null,
}));

const set = useApp.setState;
const get = useApp.getState;
const nowIso = () => new Date().toISOString();
const newId = () => Crypto.randomUUID();

/** A plan as the screens show it: the phone's edit when there is one, else the server's. Null for a plan deleted on the phone. */
export function planView(stored: StoredPlan | undefined): ServerPlan | null {
  const plan = stored?.local ?? stored?.server ?? null;
  return plan && !plan.deleted ? plan : null;
}

export const visiblePlansOf = (plans: Record<string, StoredPlan>): ServerPlan[] =>
  Object.values(plans).map(planView).filter((p): p is ServerPlan => p !== null);

export const canEdit = (session: StoredSession | null): boolean => session?.user.role === 'planner' || session?.user.role === 'admin';

// ---- Start-up ----

export async function hydrate(): Promise<void> {
  try {
    const [theme, biometric, code, lastSync, songsAt, session] = await Promise.all([
      db.getSetting('theme'),
      db.getSetting('biometric'),
      db.getSetting('church_code'),
      db.getSetting('last_sync_at'),
      db.getSetting('songs_updated_at'),
      loadSession(),
      loadDrafts(),
    ]);
    const [plans, songs, usage, outbox, log] = await Promise.all([db.loadPlans(), db.loadSongs(), db.loadUsage(), db.loadOutbox(), db.loadLog()]);
    const live = session && !isExpired(session) ? session : null;
    set({
      themePref: theme === 'light' || theme === 'auto' || theme === 'dark' ? theme : 'dark',
      biometricEnabled: biometric === '1',
      // An invite link that opened the app may have arrived before this ran; its code wins.
      savedChurchCode: get().invite?.churchCode ?? (isChurchCode(code) ? code : null),
      session: live,
      // Without biometrics a stored session opens straight in; with them, the sign-in screen asks first.
      unlocked: Boolean(live) && biometric !== '1',
      signOutReason: session && !live ? 'Your session has ended. Sign in again.' : null,
      plans: Object.fromEntries(plans.map((p) => [p.id, p])),
      songs,
      usage,
      outbox,
      log,
      lastSyncAt: lastSync,
      songsUpdatedAt: songsAt,
      ready: true,
    });
  } catch {
    set({ ready: true });
    showToast('The offline copy could not be opened. Sign in to load it again.', 'error');
  }
}

// ---- Settings ----

export async function setThemePref(pref: ThemePreference): Promise<void> {
  set({ themePref: pref });
  await db.setSetting('theme', pref);
}

export async function setBiometricEnabled(on: boolean): Promise<void> {
  set({ biometricEnabled: on });
  await db.setSetting('biometric', on ? '1' : null);
}

export async function setSavedChurchCode(code: string | null): Promise<void> {
  const clean = isChurchCode(code) ? code : null;
  set({ savedChurchCode: clean });
  await db.setSetting('church_code', clean);
}

export function receiveInvite(invite: InviteLink): void {
  set({ invite });
  if (invite.churchCode) void setSavedChurchCode(invite.churchCode);
}

// ---- Health ----

export async function checkHealth(): Promise<void> {
  try {
    const health = await api.getHealth();
    set({ health: { state: 'online', version: typeof health.desktopVersion === 'string' ? health.desktopVersion : null } });
  } catch {
    set({ health: { state: 'offline', version: null } });
  }
}

export function setOnline(online: boolean | null): void {
  const was = get().online;
  set({ online });
  if (online && was === false && get().session) void syncNow({ quiet: true });
}

// ---- Sign in / out ----

export interface SignInInput {
  username: string;
  password: string;
  churchCode: string | null;
  remember: boolean;
  mode: SignInMode;
}

export async function signIn(input: SignInInput): Promise<StoredSession> {
  const loginAt = new Date();
  const result = await api.login({ username: input.username, password: input.password, churchCode: input.churchCode ?? undefined, remember: input.remember });
  if (!result.credential) {
    // The platform hid the session cookie and the server does not send the token in its answer (backend change B1 not deployed).
    throw new ApiError('server', 'Signed in, but this phone could not keep the sign-in. Ask your admin to update the website, then try again.');
  }
  const session: StoredSession = {
    credential: result.credential,
    user: result.user,
    churchName: result.churchName ?? '',
    churchCode: result.churchCode ?? '',
    expiresAt: expiryOf(loginAt, input.remember, result.expiresAt),
    remember: input.remember,
    mode: input.mode,
  };
  // The offline copy belongs to one church and user. Someone else signing in on this phone starts from nothing.
  const owner = `${session.churchCode}:${(input.username || '').trim().toLowerCase()}`;
  if ((await db.getSetting('data_owner')) !== owner) {
    await db.wipeChurchData();
    clearAllDrafts();
    set({ plans: {}, songs: [], usage: {}, outbox: [], log: [], lastSyncAt: null, songsUpdatedAt: null });
    await db.setSetting('data_owner', owner);
  }
  await saveSession(session);
  if (isChurchCode(session.churchCode)) await setSavedChurchCode(session.churchCode);
  set({ session, unlocked: true, signOutReason: null, invite: null });
  // A sync left over from the person before stops by itself; this one's starts after it.
  void (syncing ?? Promise.resolve()).then(() => syncNow({ quiet: true }));
  return session;
}

/** Opens a stored session after biometrics. False when there is none, or it has ended. */
export function unlockStoredSession(): boolean {
  const { session } = get();
  if (!session || isExpired(session)) return false;
  set({ unlocked: true, signOutReason: null });
  void syncNow({ quiet: true });
  return true;
}

/** Signs out on purpose: ends the server session, clears the token, and removes this church's data from the phone. */
export async function signOut(): Promise<void> {
  const { session } = get();
  if (session) await api.logout(session.credential).catch(() => undefined);
  await clearSession();
  clearAllDrafts();
  await db.wipeChurchData();
  await db.setSetting('data_owner', null);
  set({ session: null, unlocked: false, signOutReason: null, plans: {}, songs: [], usage: {}, outbox: [], log: [], lastSyncAt: null, songsUpdatedAt: null });
}

/** The server said the session has ended. The token goes; the offline copy and unsent edits stay for the next sign-in by the same person. */
async function sessionEnded(): Promise<void> {
  await clearSession();
  set({ session: null, unlocked: false, signOutReason: 'Your session has ended. Sign in again.' });
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const { session } = get();
  if (!session) throw new ApiError('auth', 'Sign in first.');
  await api.changePassword(session.credential, currentPassword, newPassword);
  const updated: StoredSession = { ...session, user: { ...session.user, mustChangePassword: false } };
  await saveSession(updated);
  set({ session: updated });
  void syncNow({ quiet: true });
}

// ---- Local edits ----

async function storeOutbox(queue: OutboxEntry[]): Promise<void> {
  set({ outbox: queue });
  await db.saveOutbox(queue);
}

async function storePlan(plan: StoredPlan): Promise<void> {
  set((s) => ({ plans: { ...s.plans, [plan.id]: plan } }));
  await db.putPlan(plan);
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;
/** A sync shortly after an edit, so several quick edits go as one. Also the next try after a failure, once its wait is over. */
function syncSoon(delayMs = 2000): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncNow({ quiet: true });
  }, delayMs);
}

/** After a failed send with the phone still connected (the website was busy), tries again by itself. Offline, coming back online does it. */
function retryLater(): void {
  const at = nextRetryAt(get().outbox);
  if (at && get().online !== false) syncSoon(Math.max(1000, Date.parse(at) - Date.now() + 250));
}

/**
 * Saves an edit of a plan on the phone and queues it. Works offline. `baseUpdatedAt` is the server version the edit was built on (the Plan
 * Builder passes the version it opened); if the website has moved on since, the save comes back as a conflict instead of overwriting.
 */
export async function savePlanEdit(planId: string, items: PlanItem[], options: { name?: string; baseUpdatedAt?: string } = {}): Promise<void> {
  const stored = get().plans[planId];
  const current = planView(stored);
  if (!stored || !current) throw new ApiError('notFound', 'That plan is not on this phone any more.');
  const { name } = options;
  const local: ServerPlan = { ...current, items, ...(name !== undefined ? { name } : {}) };
  // The base is the server's version; a Draft has none, and its create takes the edit instead.
  const server = stored.server ?? current;
  const base = options.baseUpdatedAt ? { ...server, updatedAt: options.baseUpdatedAt } : server;
  await storePlan({ ...stored, local });
  await storeOutbox(enqueueSave(get().outbox, base, items, nowIso(), newId(), name));
  syncSoon();
}

/** A new plan (New plan or Duplicate): kept as a Draft until the server has it. */
export async function createPlanLocal(body: CreateBody): Promise<ServerPlan> {
  const local: ServerPlan = {
    id: body.id,
    name: body.name,
    date: body.date,
    kind: body.kind,
    items: body.items,
    updatedAt: '',
    ...(body.contentHubItems ? { contentHubItems: body.contentHubItems } : {}),
    ...(body.appearance ? { appearance: body.appearance } : {}),
  };
  await storePlan({ id: body.id, server: null, local });
  await storeOutbox(enqueueCreate(get().outbox, body, nowIso(), newId()));
  syncSoon();
  return local;
}

export async function deletePlanLocal(planId: string): Promise<void> {
  const stored = get().plans[planId];
  const { queue, localOnly } = enqueueDelete(get().outbox, planId, nowIso(), newId());
  await storeOutbox(queue);
  if (localOnly || !stored) {
    set((s) => {
      const { [planId]: _gone, ...rest } = s.plans;
      return { plans: rest };
    });
    await db.removePlan(planId);
    return;
  }
  const view = stored.local ?? stored.server;
  if (view) await storePlan({ ...stored, local: { ...view, deleted: true } });
  syncSoon();
}

/** "+ Add" and the Add to plan sheet: one song into one step of a plan. */
export async function addSongToPlan(planId: string, stepId: string, songId: string): Promise<boolean> {
  const plan = planView(get().plans[planId]);
  if (!plan) return false;
  const items = addSong(plan, stepId, songId);
  if (!items) return false;
  await savePlanEdit(planId, items);
  haptic.success();
  return true;
}

// ---- Conflicts and failures ----

export async function resolveConflict(entryId: string, choice: 'local' | 'server'): Promise<void> {
  const entry = get().outbox.find((e) => e.id === entryId);
  if (!entry) return;
  const { queue, serverVersion } = resolveInQueue(get().outbox, entryId, choice, nowIso());
  if (!serverVersion) return;
  const stored = get().plans[entry.planId];
  await storePlan({ id: entry.planId, server: serverVersion, local: choice === 'local' ? stored?.local ?? null : null });
  await storeOutbox(queue);
  await addLogLine('conflict', choice === 'local' ? 'Kept this phone’s version' : 'Used the website’s version');
  if (choice === 'local') void syncNow({ quiet: true });
}

export async function discardEntry(entryId: string): Promise<void> {
  const entry = get().outbox.find((e) => e.id === entryId);
  if (!entry) return;
  await storeOutbox(discardFromQueue(get().outbox, entryId));
  const stored = get().plans[entry.planId];
  if (!stored) return;
  // A plan made on this phone, or one deleted on the website while this change waited: nothing is left to go back to.
  if (entry.op === 'create' || stored.server?.deleted) {
    set((s) => {
      const { [entry.planId]: _gone, ...rest } = s.plans;
      return { plans: rest };
    });
    await db.removePlan(entry.planId);
  } else {
    await storePlan({ ...stored, local: null });
  }
}

export async function retryEntry(entryId: string): Promise<void> {
  await storeOutbox(retryInQueue(get().outbox, entryId, nowIso()));
  void syncNow();
}

// ---- Sync ----

async function addLogLine(kind: LogEntry['kind'], message: string): Promise<void> {
  await db.addLog(kind, message);
  set({ log: await db.loadLog() });
}

let syncing: Promise<void> | null = null;

/** Push the outbox, then pull. One run at a time. `quiet` keeps it from showing toasts unless something needs attention. */
export function syncNow(options: { quiet?: boolean; only?: 'pull' | 'push' } = {}): Promise<void> {
  syncing ??= runSync(options).finally(() => {
    syncing = null;
  });
  return syncing;
}

/** Thrown inside a sync whose person has signed out since it started: nothing it fetched may be stored. */
class SignedOut extends Error {}

async function runSync({ quiet = false, only }: { quiet?: boolean; only?: 'pull' | 'push' }): Promise<void> {
  const { session, unlocked } = get();
  if (!session || !unlocked) return;
  if (session.user.mustChangePassword) return;
  const credential = session.credential;
  let attention = false;
  const stale = () => get().session?.credential.token !== credential.token;
  /** The answer to a request, unless the person signed out while it was on its way: this phone's church data has been removed by then. */
  const current = async <T>(answer: Promise<T>): Promise<T> => {
    const value = await answer;
    if (stale()) throw new SignedOut();
    return value;
  };
  try {
    if (only !== 'pull') {
      set({ syncing: 'push' });
      if (!quiet) await storeOutbox(withoutWaits(get().outbox));
      const outcome = await pushOutbox(
        {
          getQueue: () => get().outbox,
          setQueue: storeOutbox,
          create: (body) => current(api.createPlan(credential, body)),
          save: (payload) => current(api.savePlan(credential, payload)),
          remove: (id) => current(api.deletePlan(credential, id)),
          fetchPlan: (id) =>
            api.getPlan(credential, id).then(
              (r) => r.plan,
              (err: unknown) => {
                if (err instanceof ApiError && err.kind === 'notFound') return null;
                throw err;
              },
            ),
          now: nowIso,
          onSent: async (entry, server, stillEdited) => {
            const stored = get().plans[entry.planId];
            if (entry.op === 'delete' || stored?.local?.deleted) {
              if (entry.op === 'delete') {
                set((s) => {
                  const { [entry.planId]: _gone, ...rest } = s.plans;
                  return { plans: rest };
                });
                await db.removePlan(entry.planId);
              }
              return;
            }
            if (server && entry.op === 'create' && !stored) {
              // Deleted on this phone while the new plan was on its way: the website has it now, so the delete has to go there too.
              await storePlan({ id: entry.planId, server, local: { ...server, deleted: true } });
              await storeOutbox(enqueueDelete(get().outbox, entry.planId, nowIso(), newId()).queue);
              return;
            }
            if (server) {
              rebaseDraft(entry.planId, entry.op === 'save' ? entry.payload.baseUpdatedAt : '', server.updatedAt);
              await storePlan({ id: entry.planId, server, local: stillEdited ? stored?.local ?? null : null });
            }
          },
        },
        (planId) => {
          const stored = get().plans[planId];
          return stored?.local ?? stored?.server ?? null;
        },
      );
      if (stale()) return;
      if (outcome.authEnded) {
        await sessionEnded();
        return;
      }
      if (outcome.sent) await addLogLine('push', `Pushed ${outcome.sent}`);
      if (outcome.conflicts) {
        await addLogLine('conflict', `${outcome.conflicts} plan${outcome.conflicts === 1 ? '' : 's'} changed on another device`);
        haptic.warning();
        showToast('A plan was changed on another device. Open Sync to choose a version.', 'warning');
      }
      if (outcome.failed) {
        await addLogLine('error', `${outcome.failed} change${outcome.failed === 1 ? ' was' : 's were'} not accepted`);
        showToast('A change was not accepted. Open Sync to see why.', 'error');
      }
      const { waiting } = outcome;
      if (waiting) retryLater();
      if (waiting && !quiet) showToast('Not sent yet. Changes are kept on this phone and tried again.', 'warning');
      attention = waiting || outcome.conflicts > 0 || outcome.failed > 0;
      if (waiting && only === 'push') return;
    }
    if (only !== 'push') {
      set({ syncing: 'pull' });
      const changed = await pullAll({
        getCursor: () => db.getSetting('plan_cursor'),
        setCursor: (cursor) => db.setSetting('plan_cursor', cursor),
        fetchPage: (cursor) => current(api.pullPlans(credential, cursor)),
        applyPlans: applyPulledPlans,
      });
      const [songs, usage] = await current(Promise.all([api.listSongs(credential), api.songUsage(credential)]));
      await db.replaceSongs(songs.songs);
      await db.replaceUsage(usage.usage);
      await db.setSetting('songs_updated_at', songs.lastUpdatedAt);
      set({ songs: songs.songs, usage: usage.usage, songsUpdatedAt: songs.lastUpdatedAt });
      await addLogLine('pull', `Pulled ${changed}`);
    }
    const at = nowIso();
    await db.setSetting('last_sync_at', at);
    set({ lastSyncAt: at, health: { ...get().health, state: 'online' } });
    // "Synced" only when that is true: a conflict, a refusal or a change still waiting has already said so.
    if (!quiet && !attention) {
      haptic.success();
      showToast(only === 'pull' && get().outbox.length ? 'Plans and songs are up to date' : 'Synced', 'success');
    }
  } catch (err) {
    if (stale()) return;
    if (err instanceof ApiError && err.kind === 'auth') {
      await sessionEnded();
      return;
    }
    if (err instanceof ApiError && (err.kind === 'offline' || err.kind === 'timeout')) {
      set({ health: { state: 'offline', version: null } });
      if (!quiet) showToast('Offline. Showing what this phone last synced.', 'warning');
      return;
    }
    await addLogLine('error', messageOf(err));
    if (!quiet) showToast(messageOf(err), 'error');
  } finally {
    set({ syncing: null });
  }
}

/** A page of pulled plans. A plan with an unsent edit keeps the edit; a plan deleted on the website goes, unless an edit of it is waiting. */
async function applyPulledPlans(plans: ServerPlan[]): Promise<void> {
  const current = get().plans;
  const waiting = new Set(get().outbox.map((e) => e.planId));
  const next: Record<string, StoredPlan> = { ...current };
  const writes: StoredPlan[] = [];
  const removals: string[] = [];
  for (const plan of plans) {
    const had = current[plan.id];
    if (plan.deleted) {
      if (waiting.has(plan.id)) {
        // The phone's edit stays until the person decides; the delete is remembered, so Discard removes the plan instead of bringing it back.
        const kept: StoredPlan = { id: plan.id, server: plan, local: had?.local ?? had?.server ?? null };
        next[plan.id] = kept;
        writes.push(kept);
        continue;
      }
      delete next[plan.id];
      removals.push(plan.id);
      continue;
    }
    const stored: StoredPlan = { id: plan.id, server: plan, local: waiting.has(plan.id) ? had?.local ?? null : null };
    next[plan.id] = stored;
    writes.push(stored);
  }
  set({ plans: next });
  await db.putPlans(writes);
  for (const id of removals) await db.removePlan(id);
}
