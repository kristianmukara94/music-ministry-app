// The Plans list as a person sees and hears it: groups, the next plan, quiet Synced, slot progress, the long-press menu and the Sync tab's dot.
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { PlanItem, Role, ServerPlan } from '@/lib/api/types';
import { TABS, TabButton } from '@/components/TabChrome';
import { songSlotProgress } from '@/lib/plan/builder';
import { enqueueSave } from '@/lib/sync/queue';
import { PlanListScreen } from '@/screens/PlanListScreen';
import { useApp } from '@/state/app';
import { clearAllDrafts, setDraft } from '@/state/drafts';
import { useToasts } from '@/state/toast';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { dark } from '@/theme/tokens';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/useToday', () => ({ useToday: () => '2026-12-22' }));
// Nothing here goes to the network: the sync a change schedules is never reached.
jest.useFakeTimers();
jest.setTimeout(30_000);

const song = (slot: number, n = 1): PlanItem => ({ key: `s${slot}-${n}`, order: slot, kind: 'song', slot, songId: `${slot}-${n}` });
const plan = (id: string, name: string, date: string, items: PlanItem[]): ServerPlan => ({ id, name, date, kind: 'mass', items, updatedAt: 'v1' });
const NATIVITY = plan('n', 'Nativity', '2026-12-25', [song(1), song(1, 2), song(3), song(7), song(16)]);
const HOLY_FAMILY = plan('h', 'Holy Family', '2026-12-27', [song(1)]);
const LOOSE = plan('a', '3rd Advent', '2026-12-13', [{ key: 'x', order: 1, kind: 'song', songId: 'q' }]);

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const setUp = (role: Role = 'planner') =>
  useApp.setState({
    plans: Object.fromEntries([NATIVITY, HOLY_FAMILY, LOOSE].map((p) => [p.id, { id: p.id, server: p, local: null }])),
    songs: [],
    outbox: enqueueSave([], HOLY_FAMILY, HOLY_FAMILY.items, '2026-12-22T00:00:00.000Z', 'e1'),
    lastSyncAt: '2026-12-22T00:00:00.000Z',
    online: true,
    health: { state: 'online', version: null },
    session: { user: { displayName: 'P', role, mustChangePassword: false }, credential: { mode: 'header', token: 'x'.repeat(43) }, churchName: '', churchCode: '', expiresAt: '2099-01-01T00:00:00.000Z', remember: true, mode: 'planner' },
  });
const show = (kind: 'mass' | 'pw' = 'mass') =>
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ThemeProvider>
        <PlanListScreen kind={kind} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );

beforeEach(() => {
  mockPush.mockClear();
  clearAllDrafts();
  useToasts.setState({ toasts: [] });
  setUp();
});
afterEach(() => jest.restoreAllMocks());

test('a card says its full date, title, slots and sync status', async () => {
  await show();
  expect(screen.getByLabelText('Friday, 25 December 2026, In 3 days, Nativity, Christmas, 4 of 13 song slots filled, Synced')).toBeTruthy();
  expect(screen.getByLabelText('Sunday, 27 December 2026, Holy Family, Christmas, 1 of 13 song slots filled, 1 queued')).toBeTruthy();
  expect(screen.getByLabelText('Sunday, 13 December 2026, 3rd Advent, Advent, 1 song, Synced')).toBeTruthy();
});

test('only the next plan is marked, and never another season’s first plan', async () => {
  await show();
  expect(screen.getByRole('header', { name: 'Upcoming' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Past' })).toBeTruthy();
  expect(screen.getAllByTestId('next-plan-edge')).toHaveLength(1);
  expect(screen.queryByText(/Ordinary/)).toBeNull();
  await fireEvent.press(screen.getByLabelText('Advent, 1 plan'));
  expect(screen.queryByText('Nativity')).toBeNull();
  expect(screen.queryByTestId('next-plan-edge')).toBeNull();
});

test('slots: a slot with two songs counts once, and items in no slot give no progress', () => {
  expect(songSlotProgress(NATIVITY)).toEqual({ filled: 4, total: 13 });
  expect(songSlotProgress(LOOSE)).toBeNull();
  expect(songSlotProgress({ ...NATIVITY, items: [] })).toBeNull();
  expect(songSlotProgress({ ...NATIVITY, kind: 'pw' })).toBeNull();
});

test('slots: an empty Gloria is left out in Advent and Lent, and counts once it has a song', () => {
  const on = (date: string, items: PlanItem[]) => songSlotProgress({ ...NATIVITY, date, items });
  const all = [1, 3, 18, 4, 5, 7, 9, 10, 11, 12, 14, 16, 17].map((slot) => song(slot));
  const noGloria = all.filter((item) => item.slot !== 18);
  // Advent, Lent, Holy Week.
  for (const date of ['2026-12-13', '2027-02-21', '2027-03-25']) {
    expect(on(date, [song(1)])).toEqual({ filled: 1, total: 12 });
    expect(on(date, noGloria)).toEqual({ filled: 12, total: 12 });
    expect(on(date, all)).toEqual({ filled: 13, total: 13 });
  }
  // Christmas, Ordinary Time, Easter.
  for (const date of ['2026-12-25', '2026-07-05', '2027-04-04']) expect(on(date, noGloria)).toEqual({ filled: 12, total: 13 });
});

test('Sessions: Synced is quiet text, and only a state that needs a look gets a coloured pill', async () => {
  const session = (id: string, name: string): ServerPlan => ({ ...plan(id, name, '2026-12-27', []), kind: 'pw' });
  const [sent, waiting] = [session('p1', 'Youth Night'), session('p2', 'Recollection')];
  useApp.setState({
    plans: Object.fromEntries([sent, waiting].map((p) => [p.id, { id: p.id, server: p, local: null }])),
    outbox: enqueueSave([], waiting, waiting.items, '2026-12-22T00:00:00.000Z', 'e2'),
  });
  await show('pw');
  expect(screen.getByText('Synced')).toHaveStyle({ color: dark.textMuted });
  expect(screen.getByText('1 queued')).toHaveStyle({ color: dark.warnText });
  expect(screen.getByLabelText(/^Youth Night, .*, Synced$/)).toBeTruthy();
});

test('holding a card offers Open, Duplicate and Delete; Duplicate stays on the list and says so', async () => {
  await show();
  await fireEvent(screen.getByLabelText(/Nativity/), 'longPress');
  expect(['Open', 'Duplicate', 'Delete'].map((name) => Boolean(screen.getByRole('button', { name })))).toEqual([true, true, true]);
  await fireEvent.press(screen.getByRole('button', { name: 'Duplicate' }));
  await act(async () => undefined);
  expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull();
  expect(screen.getByLabelText(/Nativity \(copy\).*Draft/)).toBeTruthy();
  expect(useToasts.getState().toasts.map((t) => t.message)).toEqual(['Made "Nativity (copy)"']);
  expect(mockPush).not.toHaveBeenCalled();
});

test('Open goes to the builder', async () => {
  await show();
  await fireEvent(screen.getByLabelText(/Nativity/), 'longPress');
  await fireEvent.press(screen.getByRole('button', { name: 'Open' }));
  expect(mockPush).toHaveBeenCalledWith('/plans/n');
});

test('Delete asks first, from the menu’s screen-reader action too', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await show();
  await fireEvent(screen.getByLabelText(/Nativity/), 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
  expect(screen.getByText('Nativity')).toBeTruthy();
  expect(useApp.getState().outbox).toHaveLength(1);
  const confirm = alert.mock.calls[0]?.[2]?.find((b) => b.text === 'Delete');
  await act(async () => confirm?.onPress?.());
  expect(screen.queryByText('Nativity')).toBeNull();
  expect(useApp.getState().outbox.map((e) => e.op)).toEqual(['save', 'delete']);
});

test('Duplicate asks before copying unsaved changes', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  setDraft('n', [song(1)], 'v1');
  await show();
  await fireEvent(screen.getByLabelText(/Nativity/), 'accessibilityAction', { nativeEvent: { actionName: 'duplicate' } });
  expect(useApp.getState().outbox).toHaveLength(1);
  await act(async () => alert.mock.calls[0]?.[2]?.find((b) => b.text === 'Duplicate')?.onPress?.());
  const made = useApp.getState().outbox.find((e) => e.op === 'create');
  expect(made?.op === 'create' && made.payload.items).toHaveLength(1);
});

test('an account that may only view gets no menu', async () => {
  setUp('viewer');
  await show();
  const card = screen.getByLabelText(/Nativity/);
  expect(card.props.accessibilityActions).toBeUndefined();
  await fireEvent(card, 'longPress');
  expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull();
});

test('the Sync tab: no dot when all is sent, a dot and words when not', async () => {
  const tab = TABS.find((x) => x.name === 'sync')!;
  const view = await render(<TabButton tab={tab} variant="ios" />);
  expect(screen.queryByTestId('tab-dot')).toBeNull();
  await view.rerender(<TabButton tab={tab} variant="ios" queued={2} />);
  expect(screen.getByTestId('tab-dot')).toHaveStyle({ backgroundColor: '#F59E0B' });
  expect(screen.getByLabelText('Sync, 2 waiting')).toBeTruthy();
  await view.rerender(<TabButton tab={tab} variant="ios" queued={2} conflict />);
  expect(screen.getByTestId('tab-dot')).toHaveStyle({ backgroundColor: '#EF4444' });
  expect(screen.getByLabelText('Sync, 2 waiting, conflict to resolve')).toBeTruthy();
});
