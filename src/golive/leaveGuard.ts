import { goLiveT } from '../../shared/golive-i18n.js';
import { confirmDialog } from '../components/AppDialog';
import { leaveGuardNeeded } from '../../shared/golive-quick.js';
import { useLive } from '../live/store';
import { setUi, useUi, type ViewKey } from '../state/ui';

/**
 * Asks before the operator's own navigation takes them off Go Live while the Holy Mass or a Praise & Worship lineup is ON AIR. True when it
 * may go ahead. Leaving never changes the projector: the question only stops a slip of the hand mid-service.
 */
export async function confirmLeaveGoLive(next: ViewKey): Promise<boolean> {
  const ui = useUi.getState();
  if (!leaveGuardNeeded({ view: ui.view, next, state: useLive.getState().state })) return true;
  return confirmDialog(goLiveT(ui.lang, 'leaveOnAirConfirm'));
}

/** The sidebar's and the command palette's navigation: opens `view`, once the ON AIR guard allows it. */
export function goToView(view: ViewKey): void {
  void confirmLeaveGoLive(view).then((ok) => {
    if (ok) setUi({ view });
  });
}
