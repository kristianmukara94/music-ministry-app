// The approved design's rules, checked on the rendered components: an empty Holy Mass step is one "+ Add" button, the Plan Builder takes the whole
// phone screen, a song row always says how many plans use it, Add to plan is one row, and a conflict offers Keep Local and Use Server.
import type { ReactElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { localDate } from '@apccmma/web/plan-model.js';
import type { ServerPlan, WireSong } from '@/lib/api/types';
import { AddToPlanSheet } from '@/components/AddToPlanSheet';
import { ConflictCard } from '@/components/ConflictCard';
import { PlanBuilder } from '@/components/PlanBuilder';
import { SongRow } from '@/components/SongRow';
import { hidesTabBar } from '@/components/TabChrome';
import { useApp } from '@/state/app';
import { clearAllDrafts } from '@/state/drafts';
import { ThemeProvider } from '@/theme/ThemeProvider';

const LAMDAG: WireSong = { id: '11111111-1111-4111-8111-111111111111', title: 'Aleluya, Lamdag Ka', category: 'Entrance Procession', language: 'Cebuano', code: '195' };
const HOLY: WireSong = { id: '22222222-2222-4222-8222-222222222222', title: 'Holy', category: 'Sanctus', language: 'English' };
const PLAN: ServerPlan = {
  id: 'p1',
  name: 'Nativity',
  date: localDate(),
  kind: 'mass',
  updatedAt: '2026-12-18T10:00:00.000Z',
  items: [{ key: 's1', order: 1, kind: 'song', slot: 1, songId: LAMDAG.id }],
};
// The first render loads the whole component tree, which takes a while on a busy machine.
jest.setTimeout(30_000);

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const show = (ui: ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ThemeProvider>{ui}</ThemeProvider>
    </SafeAreaProvider>,
  );

beforeEach(() => {
  clearAllDrafts();
  useApp.setState({
    plans: { p1: { id: 'p1', server: PLAN, local: null } },
    songs: [LAMDAG, HOLY],
    outbox: [],
    session: { user: { displayName: 'P', role: 'planner', mustChangePassword: false }, credential: { mode: 'header', token: 'x'.repeat(43) }, churchName: '', churchCode: '', expiresAt: '2099-01-01T00:00:00.000Z', remember: true, mode: 'planner' },
  });
});

test('the builder hides the tab bar; the lists and the other tabs keep it', () => {
  expect(['/plans/abc', '/sessions/abc'].map(hidesTabBar)).toEqual([true, true]);
  expect(['/plans', '/sessions', '/songs', '/songs/abc', '/sync', '/more/privacy'].map(hidesTabBar)).toEqual(Array(6).fill(false));
});

test('an empty song step is a single button that opens the song picker', async () => {
  await show(<PlanBuilder planId="p1" onBack={() => {}} onOpenPlan={() => {}} />);
  await fireEvent.press(screen.getByLabelText('Add a song to Gloria'));
  expect(screen.getByLabelText('Search songs by title or hymnal number')).toBeTruthy();
});

test('Save is off until something changes', async () => {
  await show(<PlanBuilder planId="p1" onBack={() => {}} onOpenPlan={() => {}} />);
  expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState.disabled).toBe(true);
});

test('a song row shows its usage count even when no plan uses it', async () => {
  await show(<SongRow song={HOLY} usedIn={0} canAdd addLabel="Add to plan" onPress={() => {}} onAdd={() => {}} />);
  expect(screen.getByText('0', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByLabelText(/Holy.*used in 0 plans/)).toBeTruthy();
});

test('Add to plan starts on the next plan and the song’s own step, and both can be changed', async () => {
  await show(<AddToPlanSheet song={HOLY} onClose={() => {}} />);
  expect(screen.getByLabelText(/^Plan: .*Nativity/)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Step: Sanctus'));
  await fireEvent.press(screen.getByLabelText('Offertory'));
  expect(screen.getByLabelText('Step: Offertory')).toBeTruthy();
});

test('a conflict speaks what differs on each side and resolves either way', async () => {
  const chosen: string[] = [];
  const server: ServerPlan = { ...PLAN, updatedAt: '2026-12-18T11:00:00.000Z', items: [{ key: 's9', order: 1, kind: 'song', slot: 9, songId: HOLY.id }] };
  await show(<ConflictCard local={PLAN} localEditedAt={PLAN.updatedAt} server={server} songs={[LAMDAG, HOLY]} onResolve={async (choice) => void chosen.push(choice)} />);
  expect(screen.getByLabelText(/^Local version.*Entrance, Aleluya, Lamdag Ka/)).toBeTruthy();
  expect(screen.getByLabelText(/^Server version.*Sanctus, Holy/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Inspect changes'));
  expect(screen.getByText('Hide changes')).toBeTruthy();
  await fireEvent.press(screen.getByText('Use Server'));
  await fireEvent.press(screen.getByText('Keep Local'));
  expect(chosen).toEqual(['server', 'local']);
});
