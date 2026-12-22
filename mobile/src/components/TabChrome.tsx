// The tab buttons and the space they take. Phone: a floating translucent glass bar on iOS (screens 03/05/06/08), a Material 3 bottom bar with
// an amber-tinted active pill on Android (screens 04/07). Tablet (≥ 768 pt wide): a left navigation rail with the crest on top (screen 09).
import { forwardRef, type ComponentRef, type ComponentType } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import { AudioLines, CalendarDays, Ellipsis, Music, RefreshCw, type LucideProps } from 'lucide-react-native';
import { useIsSplit, useTheme } from '@/theme/ThemeProvider';
import { BADGE_MAX_FONT_SCALE, radius } from '@/theme/tokens';
import { haptic } from '@/lib/haptics';

export interface TabDef {
  name: 'plans' | 'sessions' | 'songs' | 'sync' | 'more';
  href: '/plans' | '/sessions' | '/songs' | '/sync' | '/more';
  label: string;
  Icon: ComponentType<LucideProps>;
}

export const TABS: readonly TabDef[] = [
  { name: 'plans', href: '/plans', label: 'Plans', Icon: CalendarDays },
  { name: 'sessions', href: '/sessions', label: 'Sessions', Icon: AudioLines },
  { name: 'songs', href: '/songs', label: 'Songs', Icon: Music },
  { name: 'sync', href: '/sync', label: 'Sync', Icon: RefreshCw },
  { name: 'more', href: '/more', label: 'More', Icon: Ellipsis },
];

export const IOS_BAR_HEIGHT = 64;
export const ANDROID_BAR_HEIGHT = 72;
export const RAIL_WIDTH = 92;

/** The Plan Builder and Sequence Builder take the whole phone screen (screen 04): their action bar is where the tab bar would be. */
export const hidesTabBar = (pathname: string): boolean => /^\/(plans|sessions)\/[^/]+$/.test(pathname);

/**
 * Where the last row of a tab screen must end to clear the tab bar. Only the iOS bar floats
 * over the content; the Android bar and the tablet rail sit beside it, so there only the home-indicator inset counts (Android's bar already
 * takes the gesture inset).
 */
export function useBarClearance(): number {
  const insets = useSafeAreaInsets();
  const split = useIsSplit();
  if (split) return insets.bottom + 8;
  return Platform.OS === 'ios' ? IOS_BAR_HEIGHT + Math.max(insets.bottom - 6, 12) + 8 : 8;
}

/** How much room a scrolling screen leaves at its bottom so the last row clears the tab bar. */
export function useBottomSpace(): number {
  return useBarClearance() + 16;
}

type ButtonProps = TabTriggerSlotProps & { tab: TabDef; variant: 'ios' | 'android' | 'rail'; queued?: number; conflict?: boolean };

export const TabButton = forwardRef<ComponentRef<typeof Pressable>, ButtonProps>(function TabButton({ tab, variant, queued = 0, conflict = false, isFocused, onPress, ...rest }, ref) {
  const t = useTheme();
  const { Icon } = tab;
  const color = isFocused ? t.accentText : t.textMuted;
  // Material 3: the active tab's icon sits in the amber pill and its label is plain text colour (screen 07). iOS and the rail tint both.
  const labelColor = variant === 'android' && isFocused ? t.text : color;
  // Mounted only while active: Android loses the rounded corners when a view's background changes from transparent to a colour.
  const pill = isFocused ? (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: t.accentSoft, borderRadius: variant === 'rail' ? radius.tile : radius.pill }]} />
  ) : null;
  // Amber while changes wait to be sent, red when one needs a choice. The Sync screen has the number.
  const dot = conflict ? t.danger : queued > 0 ? t.warn : null;
  const spoken = [tab.label, queued > 0 ? `${queued} waiting` : '', conflict ? 'conflict to resolve' : ''].filter(Boolean).join(', ');
  return (
    <Pressable
      ref={ref}
      {...rest}
      onPress={(e) => {
        if (!isFocused) haptic.select();
        onPress?.(e);
      }}
      accessibilityRole="tab"
      accessibilityState={{ selected: Boolean(isFocused) }}
      accessibilityLabel={spoken}
      style={variant === 'rail' ? styles.railItem : styles.barItem}
    >
      {variant === 'rail' ? pill : null}
      <View style={variant === 'android' ? styles.androidPill : variant === 'ios' ? styles.iosPill : styles.railIcon}>
        {variant === 'rail' ? null : pill}
        <View>
          <Icon size={22} color={color} strokeWidth={isFocused ? 2.3 : 1.9} />
          {dot ? <View testID="tab-dot" style={[styles.dot, { backgroundColor: dot, borderColor: t.card }]} /> : null}
        </View>
        {variant === 'ios' ? (
          <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.label, { color }]}>
            {tab.label}
          </Text>
        ) : null}
      </View>
      {variant !== 'ios' ? (
        <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.label, { color: labelColor, fontWeight: isFocused ? '800' : '600' }]}>
          {tab.label}
        </Text>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  barItem: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, gap: 2 },
  iosPill: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, minWidth: 58, gap: 1 },
  androidPill: { width: 60, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  railItem: { width: 72, minHeight: 64, borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 },
  railIcon: { width: 52, alignItems: 'center' },
  label: { fontSize: 11, fontWeight: '700' },
  // 8 pt of colour inside a ring of the bar's own colour, on the icon's corner.
  dot: { position: 'absolute', top: -3, right: -5, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
});
