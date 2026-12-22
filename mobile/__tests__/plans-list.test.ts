// Plans and Sessions lists: order, season chips, date labels; the Sync hub's time labels; and the builder's unsaved drafts.
import type { ServerPlan } from '@/lib/api/types';
import { builderTitle, filterBySeason, isMassPlan, numericDate, orderPlans, planSections, relativeDay, savedAtLabel, seasonChipOf, seasonChipsFor, shortDate, spokenDate, weekdayDate } from '@/lib/plan/list';
import { lastSyncLabel, stampOf, whenLabel } from '@/lib/time';
import { addToDraft, clearAllDrafts, clearDraft, rebaseDraft, setDraft, useDrafts, workingItems } from '@/state/drafts';

const plan = (id: string, date: string, kind: 'mass' | 'pw' | null = 'mass'): ServerPlan => ({ id, name: id, date, kind, items: [], updatedAt: 'v1' });

describe('lists', () => {
  test('upcoming plans first (soonest first), then past ones (most recent first)', () => {
    const plans = [plan('past-old', '2026-11-01'), plan('next-week', '2026-12-27'), plan('today', '2026-12-18'), plan('past-recent', '2026-12-13')];
    expect(orderPlans(plans, '2026-12-18').map((p) => p.id)).toEqual(['today', 'next-week', 'past-recent', 'past-old']);
  });

  test('Upcoming holds today and later, Past the rest, and an empty group has no header', () => {
    const plans = [plan('d29', '2026-11-29'), plan('d27', '2026-12-27'), plan('d13', '2026-12-13'), plan('d25', '2026-12-25'), plan('d06', '2026-12-06')];
    const ids = (today: string) => planSections(plans, today).map((s) => [s.title, s.data.map((p) => p.id)]);
    expect(ids('2026-12-22')).toEqual([['Upcoming', ['d25', 'd27']], ['Past', ['d13', 'd06', 'd29']]]);
    expect(ids('2026-12-27')[0]).toEqual(['Upcoming', ['d27']]);
    expect(ids('2027-01-01').map(([title]) => title)).toEqual(['Past']);
    expect(planSections([], '2026-12-22')).toEqual([]);
  });

  test('the card’s date has its weekday, and the next plan says how far off it is', () => {
    expect(weekdayDate('2026-12-25')).toBe('Fri · 25 Dec');
    expect(weekdayDate('2026-12-27')).toBe('Sun · 27 Dec');
    expect(spokenDate('2026-12-06')).toBe('Sunday, 6 December 2026');
    expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25', '2027-01-01'].map((d) => relativeDay(d, '2026-12-22'))).toEqual(['', 'Today', 'Tomorrow', 'In 3 days', 'In 10 days']);
  });

  test('season chips: All, then only the seasons that have plans, each with its count', () => {
    const plans = [plan('advent', '2026-12-06'), plan('christmas', '2026-12-25'), plan('ordinary', '2026-07-12')];
    expect(seasonChipOf('2026-12-06')).toBe('advent');
    expect(seasonChipOf('2026-12-25')).toBe('christmas');
    const chips = (list: ServerPlan[]) => seasonChipsFor(list).map((c) => `${c.label} ${c.count}`);
    expect(chips(plans)).toEqual(['All 3', 'Advent 1', 'Christmas 1', 'Ordinary 1']);
    expect(chips([plan('a', '2026-11-29'), plan('b', '2026-12-06'), plan('c', '2026-12-25')])).toEqual(['All 3', 'Advent 2', 'Christmas 1']);
    expect(chips([])).toEqual(['All 0']);
    expect(chips([plan('lent', '2027-02-21')])).toEqual(['All 1', 'Lent 1']);
    expect(filterBySeason(plans, 'christmas').map((p) => p.id)).toEqual(['christmas']);
    expect(filterBySeason(plans, 'all')).toHaveLength(3);
  });

  test('a plan with no kind is a Holy Mass plan', () => {
    expect(isMassPlan(plan('x', '2026-12-25', null))).toBe(true);
    expect(isMassPlan(plan('x', '2026-12-25', 'pw'))).toBe(false);
  });

  test('dates read as the design shows them', () => {
    expect(shortDate('2026-12-06')).toBe('06 Dec');
    expect(numericDate('2026-12-03')).toBe('12/03');
    expect(builderTitle({ date: '2026-12-25', name: 'Nativity' })).toBe('25 Dec · Nativity');
  });

  test('the builder’s version line is the server’s save time', () => {
    const now = new Date(2026, 11, 18, 15, 0);
    expect(savedAtLabel(new Date(2026, 11, 18, 10, 42).toISOString(), now)).toBe('Saved 10:42');
    expect(savedAtLabel(new Date(2026, 11, 6, 9, 0).toISOString(), now)).toBe('Saved 06 Dec');
    expect(savedAtLabel('', now)).toBe('Not on the website yet');
  });
});

test('Sync hub times', () => {
  const now = new Date(2026, 11, 18, 15, 0);
  expect(whenLabel(null, now)).toBe('Never');
  expect(whenLabel(new Date(2026, 11, 18, 14, 59, 30).toISOString(), now)).toBe('Just now');
  expect(whenLabel(new Date(2026, 11, 18, 14, 55).toISOString(), now)).toBe('5 min ago');
  expect(whenLabel(new Date(2026, 11, 18, 9, 5).toISOString(), now)).toBe('Today 09:05');
  expect(whenLabel(new Date(2026, 11, 6, 9, 5).toISOString(), now)).toBe('06 Dec 09:05');
  expect(lastSyncLabel(new Date(2026, 11, 18, 12, 41).toISOString(), now)).toBe('12:41 PM');
  expect(lastSyncLabel(new Date(2026, 11, 18, 0, 5).toISOString(), now)).toBe('12:05 AM');
  expect(lastSyncLabel(new Date(2026, 11, 6, 9, 5).toISOString(), now)).toBe('06 Dec');
  expect(lastSyncLabel(null, now)).toBe('Never');
  expect(stampOf(new Date(2026, 11, 18, 9, 5).toISOString(), now)).toBe('09:05');
  expect(stampOf('', now)).toBe('');
});

describe('unsaved builder drafts', () => {
  afterEach(() => clearAllDrafts());
  const item = { key: 's1', order: 1, kind: 'song' as const };

  test('the base is kept from the first edit, so a change made elsewhere is still caught', () => {
    setDraft('p', [item], 'v1');
    setDraft('p', [], 'v2');
    expect(useDrafts.getState().drafts.p).toEqual({ items: [], base: 'v1' });
    clearDraft('p');
    expect(workingItems('p', [item])).toEqual([item]);
  });

  test('this phone’s own save moves the draft on; someone else’s change does not', () => {
    setDraft('p', [item], 'v1');
    rebaseDraft('p', 'v0', 'v9');
    expect(useDrafts.getState().drafts.p?.base).toBe('v1');
    rebaseDraft('p', 'v1', 'v2');
    expect(useDrafts.getState().drafts.p?.base).toBe('v2');
  });

  test('a song added beside the song list goes into the open plan’s draft, in its own category’s step', () => {
    const mass = plan('m', '2026-12-25');
    const result = addToDraft(mass, 'song-1', 'Communion Procession');
    expect(result).toEqual({ label: 'Communion' });
    expect(useDrafts.getState().drafts.m?.items.some((i) => i.songId === 'song-1' && i.slot === 16)).toBe(true);
    // The step the planner picked already has it: refused, not quietly put somewhere else.
    expect(addToDraft(mass, 'song-1', 'Communion Procession', 's16')).toEqual({ error: 'That step already has this song.' });
    // Without a chosen step, the next free step takes it.
    expect(addToDraft(mass, 'song-1', 'Communion Procession').error).toBeUndefined();
    expect(useDrafts.getState().drafts.m?.items.filter((i) => i.songId === 'song-1')).toHaveLength(2);
  });
});
