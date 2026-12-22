// Screen chrome: the large title row (Plans [+]), skeleton rows for a first load, and empty states.
import { useEffect, useRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';

export function ScreenHeader({ title, right, count }: { title: string; right?: ReactNode; count?: number }) {
  const t = useTheme();
  return (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[type.largeTitle, { color: t.text }]} numberOfLines={1}>
          {title}
        </Text>
        {count !== undefined ? (
          <View style={[styles.count, { borderColor: t.badge.border, backgroundColor: t.badge.bg }]} accessible accessibilityLabel={`${count} songs`}>
            <Text style={{ color: t.badge.fg, fontSize: 12, fontWeight: '800' }}>{count}</Text>
          </View>
        ) : null}
      </View>
      {right}
    </View>
  );
}

/** Grey placeholder rows while the first sync runs. Static when the OS asks for reduced motion. */
export function SkeletonRows({ rows = 4, height = 76 }: { rows?: number; height?: number }) {
  const t = useTheme();
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0.5, duration: 700, useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => loop?.stop();
  }, [pulse]);
  return (
    <View accessible accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, i) => (
        <Animated.View key={i} style={[styles.skeleton, { height, backgroundColor: t.card, borderColor: t.border, opacity: pulse }]} />
      ))}
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: t.accentSoft }]}>{icon}</View>
      <Text accessibilityRole="header" style={[type.headline, { color: t.text, textAlign: 'center' }]}>
        {title}
      </Text>
      <Text style={[type.body, { color: t.textMuted, textAlign: 'center' }]}>{body}</Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.sm, paddingBottom: space.md, gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  count: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  skeleton: { borderRadius: radius.card, borderWidth: 1, marginBottom: space.md },
  empty: { alignItems: 'center', paddingVertical: space.xxxl * 1.5, paddingHorizontal: space.xxl, gap: space.md },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
});
