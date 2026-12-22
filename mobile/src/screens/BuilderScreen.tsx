// The Plan Builder as its own screen on a phone (plans/[id], sessions/[id]). Leaving with unsaved changes (back button, iOS swipe, Android
// back) asks first: save them, throw them away, or keep editing.
import { Alert, View } from 'react-native';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlanBuilder } from '@/components/PlanBuilder';
import { savePlanEdit, syncNow } from '@/state/app';
import { clearDraft, useDrafts } from '@/state/drafts';
import { showToast } from '@/state/toast';
import { messageOf } from '@/lib/api/errors';
import { useTheme } from '@/theme/ThemeProvider';

export function BuilderScreen({ base }: { base: '/plans' | '/sessions' }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const planId = String(id ?? '');
  const dirty = useDrafts((s) => Boolean(s.drafts[planId]));

  // Continuing the blocked back: prevention is switched off first, then the same action is repeated (the hook's documented way).
  const disablePrevention = usePreventRemove(dirty, ({ repeat }) => {
    const leave = () => {
      disablePrevention();
      repeat();
    };
    Alert.alert('Save your changes?', 'This plan has changes you have not saved.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          clearDraft(planId);
          leave();
        },
      },
      {
        text: 'Save',
        onPress: () => {
          const draft = useDrafts.getState().drafts[planId];
          if (!draft) return leave();
          savePlanEdit(planId, draft.items, { baseUpdatedAt: draft.base || undefined })
            .then(() => {
              clearDraft(planId);
              void syncNow({ quiet: true, only: 'push' });
              showToast('Saved', 'success');
              leave();
            })
            .catch((err: unknown) => showToast(messageOf(err), 'error'));
        },
      },
    ]);
  });

  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: t.canvas }}>
      <PlanBuilder
        planId={planId}
        onBack={() => (router.canGoBack() ? router.back() : router.replace(base))}
        onOpenPlan={(next) => router.push(`${base}/${next}`)}
      />
    </View>
  );
}
