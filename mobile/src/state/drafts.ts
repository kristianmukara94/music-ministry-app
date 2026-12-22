// Plan Builder edits not saved yet, per plan, so on an iPad, opening another plan in the split view and coming back keeps them. They are also
// kept in the offline copy (kv 'builder_drafts'), so an edit survives the system closing the app in the background. They are still only a
// draft: Save is what puts an edit in the outbox, and the back gesture asks before leaving unsaved work. Sign-out clears them.
import { create } from 'zustand';
import { getSetting, setSetting } from '@/db/database';
import type { PlanItem, ServerPlan } from '@/lib/api/types';
import { addSong, defaultStep, songStepChoices } from '@/lib/plan/builder';

export interface Draft {
  items: PlanItem[];
  /** The server version (updatedAt) the edit started from, sent as baseUpdatedAt so an edit made elsewhere comes back as a conflict. */
  base: string;
}

interface DraftState {
  drafts: Record<string, Draft>;
}

export const useDrafts = create<DraftState>(() => ({ drafts: {} }));

/** Sets a plan's draft. The base is kept from the first edit, never moved forward by later ones. */
export function setDraft(planId: string, items: PlanItem[], base: string): void {
  useDrafts.setState((s) => ({ drafts: { ...s.drafts, [planId]: { items, base: s.drafts[planId]?.base ?? base } } }));
}

export function clearDraft(planId: string): void {
  useDrafts.setState((s) => {
    const { [planId]: _gone, ...rest } = s.drafts;
    return { drafts: rest };
  });
}

/**
 * This phone's own save of the plan reached the server while a draft was open: the draft was built on the version that save started from, so
 * it moves on to the version the save made. Without this the next Save would come back as a conflict with the planner's own change.
 * A draft built on any other version is left alone, so a change made on another device still comes back as a conflict.
 */
export function rebaseDraft(planId: string, from: string, to: string): void {
  const draft = useDrafts.getState().drafts[planId];
  if (!draft || draft.base !== from || from === to) return;
  useDrafts.setState((s) => ({ drafts: { ...s.drafts, [planId]: { ...draft, base: to } } }));
}

/** The items the builder shows for a plan: its draft when there is one. */
export const workingItems = (planId: string, saved: PlanItem[]): PlanItem[] => useDrafts.getState().drafts[planId]?.items ?? saved;

/**
 * A song added into the plan open beside the song list (iPad split view): it goes into that plan's draft, next to any other unsaved edit, and
 * is saved with them. Returns the step's label, or why it could not go in.
 */
export function addToDraft(
  plan: ServerPlan,
  songId: string,
  category: string,
  stepId?: string,
): { label: string; error?: undefined } | { error: string; label?: undefined } {
  const working: ServerPlan = { ...plan, items: workingItems(plan.id, plan.items) };
  const choices = songStepChoices(working, songId, category);
  // A step the planner chose is used or refused, never swapped for another one behind their back.
  const step = stepId ? choices.find((c) => c.id === stepId) : defaultStep(choices);
  if (step?.hasSong) return { error: 'That step already has this song.' };
  if (!step) return { error: 'This plan already has this song in every step it fits.' };
  const items = addSong(working, step.id, songId);
  if (!items) return { error: 'That step already has this song.' };
  setDraft(plan.id, items, plan.updatedAt);
  return { label: step.label };
}

export const hasDraft = (planId: string): boolean => Boolean(useDrafts.getState().drafts[planId]);

export const clearAllDrafts = (): void => useDrafts.setState({ drafts: {} });

const STORE_KEY = 'builder_drafts';
let persisting = false;

const isDraft = (value: unknown): value is Draft =>
  Boolean(value) && typeof value === 'object' && Array.isArray((value as Draft).items) && typeof (value as Draft).base === 'string';

/** Reads the drafts kept in the offline copy, then keeps every later change written back. Called once at start-up. */
export async function loadDrafts(): Promise<void> {
  try {
    const raw = await getSetting(STORE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      const drafts = Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter(([, d]) => isDraft(d))) as Record<string, Draft>;
      // An edit made while this was loading wins over the stored copy of the same plan.
      useDrafts.setState((s) => ({ drafts: { ...drafts, ...s.drafts } }));
    }
  } catch {
    // An unreadable copy is dropped: the plans themselves are untouched, only the unsaved edits are lost.
  }
  if (persisting) return;
  persisting = true;
  useDrafts.subscribe((state, previous) => {
    if (state.drafts === previous.drafts) return;
    const value = Object.keys(state.drafts).length ? JSON.stringify(state.drafts) : null;
    void setSetting(STORE_KEY, value).catch(() => undefined);
  });
}
