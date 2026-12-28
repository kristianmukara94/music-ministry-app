import { create } from 'zustand';
import { slotLabel, uiLangOf } from '../../../shared/mass-language.js';
import { lineupWithSong, massWithSong, type AddedSong } from '../../../shared/song-add.js';
import { bridge } from '../../live/bridge';
import { useLive } from '../../live/store';
import { syncQueueIfLoaded } from '../../planner/plan-api';
import type { PlanItem } from '../../planner/types';
import { commitSegments, flushSave, usePw } from '../../praise-worship/store';
import type { ViewKey } from '../../state/ui';

/** A plan, lineup or setlist a new song can go straight into. `add` resolves to the slot it took, or '' when it went in at the end. */
export interface AddTarget {
  id: 'mass' | 'pw' | 'setlist';
  name: string;
  add: (song: AddedSong) => Promise<string>;
}

/** A plan or setlist a page has open with its own copy of the rows. The page adds the song itself, so its next save does not undo it. */
interface OpenList {
  id: number;
  name: string;
  add: (song: AddedSong) => Promise<string>;
}

/** Kept by the pages that own the lists: the Holy Mass planner and Song Lyrics. */
export const useOpenLists = create<{ mass: OpenList | null; setlist: OpenList | null }>()(() => ({ mass: null, setlist: null }));

/** Puts a song in a stored Holy Mass plan. When it is the plan in the Go Live queue, the queue follows, and what is on air stays on air. */
async function addToPlan(planId: number, song: AddedSong): Promise<string> {
  const plan = await bridge.plans.get(planId);
  const { items, slot } = massWithSong<PlanItem>(plan.items, song);
  await bridge.plans.save(planId, items);
  syncQueueIfLoaded(planId, (await bridge.plans.get(planId)).items);
  return slot ? slotLabel(slot, uiLangOf(plan.language)) : '';
}

async function addToLineup(sessionId: number, song: AddedSong): Promise<string> {
  const { session } = usePw.getState();
  if (session?.id !== sessionId) throw new Error('The lineup was closed.');
  const added = lineupWithSong(session.segments, session.groups, song, `custom_${Date.now().toString(36)}`);
  commitSegments(added.segments, added.index);
  await flushSave();
  const { saveState, error } = usePw.getState();
  if (saveState === 'error') throw new Error(error ?? '');
  return added.segments[added.index]?.name ?? '';
}

/** What is open now, the list belonging to the page the operator is on first. */
export async function readAddTargets(view: ViewKey): Promise<AddTarget[]> {
  const { mass, setlist } = useOpenLists.getState();
  const { queuePlanId } = useLive.getState().state;
  const { session } = usePw.getState();
  const targets: AddTarget[] = [];
  if (mass) targets.push({ id: 'mass', name: mass.name, add: mass.add });
  else if (queuePlanId != null) {
    const plan = await bridge.plans.get(queuePlanId).catch(() => null);
    if (plan) targets.push({ id: 'mass', name: plan.name, add: (song) => addToPlan(queuePlanId, song) });
  }
  if (session) targets.push({ id: 'pw', name: session.name, add: (song) => addToLineup(session.id, song) });
  if (setlist) targets.push({ id: 'setlist', name: setlist.name, add: setlist.add });
  const first = view === 'praiseWorship' ? 'pw' : view === 'lyrics' ? 'setlist' : 'mass';
  return targets.sort((a, b) => Number(b.id === first) - Number(a.id === first));
}
