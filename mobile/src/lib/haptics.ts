// Haptics for the moments the design calls for: picking up and dropping a step, "+ Add", and a finished sync. A device without a haptic
// engine (or with haptics off) simply does nothing.
import * as Haptics from 'expo-haptics';

const safely = (run: () => Promise<void>) => {
  run().catch(() => undefined);
};

export const haptic = {
  select: () => safely(() => Haptics.selectionAsync()),
  pickUp: () => safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  drop: () => safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  success: () => safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  error: () => safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
