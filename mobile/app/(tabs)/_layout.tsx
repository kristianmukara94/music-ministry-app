// The five tabs: Plans, Sessions, Songs, Sync, More. Headless Expo Router tabs, so the same navigator draws the iOS glass bar, the Android
// Material 3 bar, or the tablet navigation rail (screen 09) depending on the platform and the window width. Each tab keeps its own stack.
import { Platform, StyleSheet, View } from 'react-native';
import { usePathname } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Crest } from '@/components/Crest';
import { ANDROID_BAR_HEIGHT, IOS_BAR_HEIGHT, RAIL_WIDTH, TABS, TabButton, hidesTabBar } from '@/components/TabChrome';
import { useApp } from '@/state/app';
import { useIsSplit, useTheme } from '@/theme/ThemeProvider';

export default function TabsLayout() {
  const t = useTheme();
  const split = useIsSplit();
  const insets = useSafeAreaInsets();
  // Hidden, not removed: the list holds the navigator's routes.
  const hidden = hidesTabBar(usePathname()) ? styles.hidden : null;
  const queued = useApp((s) => s.outbox.length);
  const conflict = useApp((s) => s.outbox.some((e) => e.state === 'conflict'));
  const glass = Platform.OS === 'ios' && isLiquidGlassAvailable();

  const triggers = (variant: 'ios' | 'android' | 'rail') =>
    TABS.map((tab) => (
      <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
        <TabButton tab={tab} variant={variant} {...(tab.name === 'sync' ? { queued, conflict } : {})} />
      </TabTrigger>
    ));

  if (split) {
    return (
      <Tabs style={styles.row}>
        <TabList
          style={[
            styles.rail,
            { width: RAIL_WIDTH + insets.left, paddingLeft: insets.left, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, backgroundColor: t.card, borderRightColor: t.border },
          ]}
        >
          <View style={styles.railCrest}>
            <Crest size={44} />
          </View>
          {triggers('rail')}
        </TabList>
        <TabSlot style={styles.fill} />
      </Tabs>
    );
  }

  if (Platform.OS === 'android') {
    return (
      <Tabs style={styles.fill}>
        <TabSlot style={styles.fill} />
        <TabList style={[styles.androidBar, { height: ANDROID_BAR_HEIGHT + insets.bottom, paddingBottom: insets.bottom, backgroundColor: t.card, borderTopColor: t.border }, hidden]}>
          {triggers('android')}
        </TabList>
      </Tabs>
    );
  }

  return (
    <Tabs style={styles.fill}>
      <TabSlot style={styles.fill} />
      <TabList
        style={[
          styles.iosBar,
          { bottom: Math.max(insets.bottom - 6, 12), backgroundColor: glass ? 'transparent' : t.tabBar, borderColor: t.tabBarBorder, shadowColor: t.shadow },
          hidden,
        ]}
      >
        {glass ? <GlassView style={[StyleSheet.absoluteFill, { borderRadius: IOS_BAR_HEIGHT / 2 }]} glassEffectStyle="regular" colorScheme={t.name} /> : null}
        {triggers('ios')}
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  row: { flex: 1, flexDirection: 'row' },
  rail: { flexDirection: 'column', alignItems: 'center', gap: 8, borderRightWidth: StyleSheet.hairlineWidth },
  railCrest: { marginBottom: 16 },
  androidBar: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 4 },
  iosBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: IOS_BAR_HEIGHT,
    borderRadius: IOS_BAR_HEIGHT / 2,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
  },
});
