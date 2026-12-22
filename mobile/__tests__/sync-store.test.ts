// The store's sync run end to end, with the network and SQLite faked: what a person sees after Push, a plan deleted on the website while an
// edit waited, and signing out while a sync is still running.
import { ApiError } from '@/lib/api/errors';
import type { ServerPlan } from '@/lib/api/types';

jest.mock('@/lib/api/endpoints', () => ({
  logout: jest.fn(async () => ({ ok: true })),
  pullPlans: jest.fn(async (): Promise<unknown> => ({ plans: [], cursor: null, more: false })),
  listSongs: jest.fn(async (): Promise<unknown> => ({ songs: [], lastUpdatedAt: null })),
  songUsage: jest.fn(async () => ({ usage: {} })),
  savePlan: jest.fn(async (): Promise<unknown> => ({ savedAt: 'v2', name: 'p1', appearance: null })),
  createPlan: jest.fn(),
  deletePlan: jest.fn(),
  getPlan: jest.fn(),
}));
jest.mock('@/db/database', () => {
  const nothing = async () => undefined;
  return {
    getSetting: async () => null, setSetting: nothing, putPlan: jest.fn(nothing), putPlans: jest.fn(nothing), removePlan: jest.fn(nothing),
    replaceSongs: jest.fn(nothing), replaceUsage: nothing, saveOutbox: nothing, addLog: nothing, loadLog: async () => [], wipeChurchData: nothing,
  };
});

import * as api from '@/lib/api/endpoints';
import * as db from '@/db/database';
import { createPlanLocal, deletePlanLocal, discardEntry, signOut, syncNow, useApp } from '@/state/app';
import { useToasts } from '@/state/toast';
import { enqueueSave } from '@/lib/sync/queue';

const mockApi = api as unknown as Record<'savePlan' | 'pullPlans' | 'createPlan' | 'deletePlan', jest.Mock>;
const plan = (updatedAt: string, extra: Partial<ServerPlan> = {}): ServerPlan => ({ id: 'p1', name: 'p1', date: '2026-12-25', kind: 'mass', items: [], updatedAt, ...extra });
const edited = plan('v1', { items: [{ key: 'a', order: 1, kind: 'song' }] });
const messages = () => useToasts.getState().toasts.map((t) => t.message);

beforeEach(() => {
  jest.clearAllMocks();
  useToasts.setState({ toasts: [] });
  useApp.setState({
    session: { credential: { mode: 'header', token: 't'.repeat(43) }, user: { displayName: 'P', role: 'planner', mustChangePassword: false }, churchName: '', churchCode: '', expiresAt: '2099-01-01T00:00:00.000Z', remember: true, mode: 'planner' },
    unlocked: true,
    online: true,
    songs: [],
    plans: { p1: { id: 'p1', server: plan('v1'), local: edited } },
    outbox: enqueueSave([], plan('v1'), edited.items, '2026-12-22T00:00:00.000Z', 'e1'),
  });
});

test('Push sends a change that was waiting out an earlier failure', async () => {
  const [entry] = useApp.getState().outbox;
  useApp.setState({ outbox: [{ ...entry!, attempts: 6, notBefore: '2099-01-01T00:00:00.000Z' }] });
  await syncNow({ only: 'push' });
  expect(mockApi.savePlan).toHaveBeenCalledTimes(1);
  expect(useApp.getState().outbox).toEqual([]);
  expect(messages()).toEqual(['Synced']);
});

test('Push never says Synced when nothing got through', async () => {
  mockApi.savePlan.mockRejectedValueOnce(new ApiError('offline', 'No connection'));
  useApp.setState({ online: false });
  await syncNow({ only: 'push' });
  expect(useApp.getState().outbox).toHaveLength(1);
  expect(messages()).not.toContain('Synced');
  expect(messages()).toHaveLength(1);
});

test('a plan deleted on the website while an edit waited goes when the edit is discarded', async () => {
  mockApi.savePlan.mockRejectedValueOnce(new ApiError('notFound', 'That plan is not in your church.', 404));
  mockApi.pullPlans.mockResolvedValueOnce({ plans: [plan('v5', { deleted: true })], cursor: 'c', more: false });
  await syncNow({ quiet: true });
  // The edit is still there to look at…
  expect(useApp.getState().outbox[0]?.state).toBe('failed');
  expect(useApp.getState().plans.p1?.local).toEqual(edited);
  // …and discarding it does not bring the deleted plan back.
  await discardEntry('e1');
  expect(useApp.getState().plans.p1).toBeUndefined();
  expect(db.removePlan).toHaveBeenCalledWith('p1');
});

test('a new plan deleted while it is being sent does not come back, and is deleted on the website too', async () => {
  useApp.setState({ outbox: [], plans: {} });
  let answer: (value: unknown) => void = () => undefined;
  mockApi.createPlan.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  await createPlanLocal({ id: 'copy', name: 'Nativity (copy)', date: '2026-12-25', kind: 'mass', items: [] });
  const running = syncNow({ quiet: true, only: 'push' });
  await new Promise((resolve) => setImmediate(resolve));
  await deletePlanLocal('copy');
  answer({ plan: plan('v1', { id: 'copy' }) });
  await running;
  expect(mockApi.deletePlan).toHaveBeenCalledWith(expect.anything(), 'copy');
  expect(useApp.getState()).toMatchObject({ plans: {}, outbox: [] });
});

test('signing out during a sync leaves nothing of the church on the phone', async () => {
  useApp.setState({ outbox: [] });
  let answer: (page: unknown) => void = () => undefined;
  mockApi.pullPlans.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  const running = syncNow({ quiet: true });
  await new Promise((resolve) => setImmediate(resolve));
  await signOut();
  answer({ plans: [plan('v3')], cursor: 'c', more: false });
  await running;
  expect(useApp.getState()).toMatchObject({ session: null, plans: {}, songs: [], signOutReason: null });
  expect(db.putPlans).not.toHaveBeenCalled();
  expect(db.replaceSongs).not.toHaveBeenCalled();
});
