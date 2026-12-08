import type { PlannerTarget } from '../../shared/planner-target.js';
import { setUi } from '../state/ui';
import { confirmLeaveGoLive } from './leaveGuard';

/**
 * The Go Live console's Planner tab: switches the operator's view to the Planner, which opens the target plan (or its kind's calendar) from
 * `plannerRequest`. Only the view changes: nothing is dispatched to the live state, so the projector, the queue and a lineup on air carry on,
 * and the top bar's Go Live shortcut brings the operator straight back to the console.
 */
export async function openMatchingPlanner(target: PlannerTarget): Promise<void> {
  // While the run is ON AIR the operator is asked first. Nothing on air changes either way.
  if (!(await confirmLeaveGoLive('planner'))) return;
  setUi({ plannerRequest: target, view: 'planner' });
}
