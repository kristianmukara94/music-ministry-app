// Dragging is not available to VoiceOver or TalkBack, so every draggable step card offers "Move up" / "Move down" actions instead. They must
// sit on the element the screen reader focuses (the card's own Pressable, which carries the label): actions on a wrapper view that is not an
// accessibility element are never offered. Rendered with the real Plan Builder.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { ServerPlan, WireSong } from '@/lib/api/types';
import { PlanBuilder } from '@/components/PlanBuilder';
import { useApp } from '@/state/app';
import { clearAllDrafts, useDrafts } from '@/state/drafts';
import { ThemeProvider } from '@/theme/ThemeProvider';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SONGS: WireSong[] = [
  { id: A, title: 'Hark the Herald', category: 'Entrance', language: 'English' },
  { id: B, title: 'Joy to the World', category: 'Entrance', language: 'English' },
];
const PLAN: ServerPlan = {
  id: 'plan-1',
  name: 'Christmas Day',
  date: '2026-12-25',
  kind: 'mass',
  updatedAt: '2026-12-18T10:00:00.000Z',
  items: [
    { slot: 1, songId: A },
    { slot: 1, songId: B },
  ],
} as ServerPlan;

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

async function renderBuilder(role: 'planner' | 'viewer') {
  useApp.setState({
    plans: { [PLAN.id]: { id: PLAN.id, server: PLAN, local: null } },
    songs: SONGS,
    outbox: [],
    online: true,
    health: { state: 'online', version: null },
    session: {
      credential: { mode: 'header', token: 'x'.repeat(43) },
      user: { displayName: 'Planner', role, mustChangePassword: false },
      churchName: 'Parish',
      churchCode: 'ABC123',
      expiresAt: '2027-01-01T00:00:00.000Z',
      remember: false,
      mode: 'planner',
    },
  } as never);
  return await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ThemeProvider>
        <PlanBuilder planId={PLAN.id} onOpenPlan={() => {}} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

afterEach(() => clearAllDrafts());

const actionNames = (el: { props: { accessibilityActions?: { name: string }[] } }) => (el.props.accessibilityActions ?? []).map((a) => a.name);

test('a draggable song card offers Move up / Move down on its own focusable element', async () => {
  await renderBuilder('planner');
  const first = screen.getByLabelText(/Hark the Herald/);
  const second = screen.getByLabelText(/Joy to the World/);
  // The element found by its label is the one VoiceOver focuses, and it carries the actions itself.
  expect(actionNames(first)).toContain('moveDown');
  expect(actionNames(second)).toContain('moveUp');
  expect(first.props.accessibilityHint).toMatch(/actions to move/);
});

test('Move down reorders the songs into a draft', async () => {
  await renderBuilder('planner');
  await fireEvent(screen.getByLabelText(/Hark the Herald/), 'accessibilityAction', { nativeEvent: { actionName: 'moveDown' } });
  const draft = useDrafts.getState().drafts[PLAN.id];
  expect(draft?.items.map((i) => i.songId)).toEqual([B, A]);
});

test('a viewer gets no move actions', async () => {
  await renderBuilder('viewer');
  expect(actionNames(screen.getByLabelText(/Hark the Herald/))).toEqual([]);
});
