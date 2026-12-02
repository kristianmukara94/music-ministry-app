import { goLiveT } from '../../shared/golive-i18n.js';
import { leaveGuardNeeded } from '../../shared/golive-quick.js';
import { useLive } from '../live/store';
import { setUi, useUi, type ViewKey } from '../state/ui';

/**
 * Asks before the operator's own navigation takes them off Go Live while the Holy Mass or a Praise & Worship lineup is ON AIR. True when it
 * may go ahead. Leaving never changes the projector: the question only stops a slip of the hand mid-service.
 */
export function confirmLeaveGoLive(next: ViewKey): boolean {
  const ui = useUi.getState();
  if (!leaveGuardNeeded({ view: ui.view, next, state: useLive.getState().state })) return true;
  return window.confirm(goLiveT(ui.lang, 'leaveOnAirConfirm'));
}

/** The sidebar's and the command palette's navigation: opens `view`, once the ON AIR guard allows it. */
export function goToView(view: ViewKey): void {
  if (confirmLeaveGoLive(view)) setUi({ view });
}
