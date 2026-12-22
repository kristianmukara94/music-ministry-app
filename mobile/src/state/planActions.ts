// Duplicate and Delete for a whole plan, as the Plan Builder and the Plans list's long-press menu offer them: the question to ask first, the
// change itself, and the message after it.
import { Alert } from 'react-native';
import * as Crypto from 'expo-crypto';
import { duplicateRequest } from '@apccmma/web/plan-model.js';
import type { ServerPlan } from '@/lib/api/types';
import { messageOf } from '@/lib/api/errors';
import { haptic } from '@/lib/haptics';
import { planStatus } from '@/lib/sync/queue';
import { createPlanLocal, deletePlanLocal, useApp } from './app';
import { clearDraft, hasDraft, workingItems } from './drafts';
import { showToast } from './toast';

interface Steps {
  /** Once it is certain to go ahead, before any waiting: closes the menu, so a second tap cannot do it twice. */
  onStart?: () => void;
}

/** A copy of the plan, with any changes not saved yet (it asks first when there are some). */
export function askDuplicatePlan(plan: ServerPlan, { onStart, onMade }: Steps & { onMade?: (id: string) => void }): void {
  const run = async () => {
    onStart?.();
    try {
      const body = duplicateRequest({ ...plan, items: workingItems(plan.id, plan.items) }, Crypto.randomUUID());
      await createPlanLocal(body);
      haptic.success();
      showToast(`Made "${body.name}"`, 'success');
      onMade?.(body.id);
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  };
  if (!hasDraft(plan.id)) {
    void run();
    return;
  }
  Alert.alert('Duplicate with your changes?', 'The copy includes the changes you have not saved yet. This plan keeps them as unsaved.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Duplicate', onPress: () => void run() },
  ]);
}

/** Deletes the plan for the whole church. Always asks first. */
export function askDeletePlan(plan: ServerPlan, { onStart }: Steps = {}): void {
  const run = async () => {
    onStart?.();
    try {
      await deletePlanLocal(plan.id);
      clearDraft(plan.id);
      const { online, health } = useApp.getState();
      const sending = online !== false && health.state !== 'offline';
      showToast(sending || neverSent ? `Deleted "${plan.name}"` : 'Deleted on this phone. The website deletes it when you are online.', 'success');
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  };
  const neverSent = planStatus(useApp.getState().outbox, plan.id).status === 'draft';
  Alert.alert(
    `Delete "${plan.name}"?`,
    neverSent ? 'This plan is only on this phone. It cannot be brought back.' : 'It is deleted for everyone in your church, on the website and the laptop too.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void run() },
    ],
  );
}
