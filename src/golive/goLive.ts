import { loadPlanToQueue } from '../planner/plan-api';
import { useLive } from '../live/store';
import { massShowing, whenLive } from './massLive';
import { setUi } from '../state/ui';
import { flushSave, openSession, setPwState } from '../praise-worship/store';

/**
 * Loads a saved Mass plan into the Mass Queue and opens the Go Live console, which runs the Mass from that queue. Nothing
 * goes live here: the take is the console's own Go Live, which runs through playQueueAt.
 */
export async function loadMassPlanToQueue(planId: number): Promise<void> {
  await loadPlanToQueue(planId);
  setUi({ view: 'goLive' });
}

/**
 * The calendar's ▶ Go Live: loads the plan and opens the Go Live console on it. Nothing goes on screen; the console's Go Live does that.
 * When another Holy Mass is on screen or parked, `confirmReplace` is asked first, and a no leaves everything as it was.
 */
export async function openPlanInGoLive(planId: number, confirmReplace: () => boolean | Promise<boolean>): Promise<void> {
  const state = useLive.getState().state;
  if (state.queuePlanId !== planId && (massShowing(state) || state.queueParked) && !(await confirmReplace())) return;
  await loadPlanToQueue(planId);
  // The console picks the loaded plan as it opens, so wait for the queue to come back from the main process.
  await whenLive((s) => s.queuePlanId === planId);
  setUi({ goLiveChoice: { kind: 'mass', id: planId }, goLiveTabRequest: 'mass', view: 'goLive' });
}

/**
 * Opens a Praise & Worship session on its Live tab. It stops there: the module's own Go Live takes the session live, and
 * shows its projector prompt when the projector is off. Pending edits are saved first, as the module does before it leaves.
 */
export async function openPwLive(sessionId: number): Promise<void> {
  await flushSave();
  await openSession(sessionId);
  setPwState({ tab: 'live' });
  setUi({ view: 'praiseWorship' });
}
