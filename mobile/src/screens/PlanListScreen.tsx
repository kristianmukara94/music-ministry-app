// Plans (screen 03: Holy Mass plans, season chips) and Sessions (screen 05: Praise & Worship sessions with their flow). On a phone a card opens
// the builder on its own screen; on a tablet the list and the builder sit side by side (screen 09).
import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AudioLines, CalendarDays, MousePointerClick, Plus } from 'lucide-react-native';
import { canCreatePlans } from '@apccmma/web/plan-model.js';
import type { ServerPlan } from '@/lib/api/types';
import { filterBySeason, isMassPlan, orderPlans, planSections, relativeDay, seasonChipsFor, type SeasonChip } from '@/lib/plan/list';
import { haptic } from '@/lib/haptics';
import { useToday } from '@/lib/useToday';
import { planStatus } from '@/lib/sync/queue';
import { syncNow, useApp, visiblePlansOf } from '@/state/app';
import { askDeletePlan, askDuplicatePlan } from '@/state/planActions';
import { useIsSplit, useTheme } from '@/theme/ThemeProvider';
import { space, type } from '@/theme/tokens';
import { EmptyState, ScreenHeader, SkeletonRows } from '@/components/layout';
import { NewPlanSheet } from '@/components/NewPlanSheet';
import { PlanBuilder } from '@/components/PlanBuilder';
import { PlanCard, SessionCard } from '@/components/PlanCards';
import { PlanMenuSheet } from '@/components/PlanMenuSheet';
import { Chip, RoundButton } from '@/components/primitives';
import { useBottomSpace } from '@/components/TabChrome';

const LIST_PANE_WIDTH = 380;

export function PlanListScreen({ kind }: { kind: 'mass' | 'pw' }) {
  const t = useTheme();
  const router = useRouter();
  const split = useIsSplit();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const storedPlans = useApp((s) => s.plans);
  const outbox = useApp((s) => s.outbox);
  const syncing = useApp((s) => s.syncing);
  const lastSyncAt = useApp((s) => s.lastSyncAt);
  const role = useApp((s) => s.session?.user.role ?? 'viewer');
  const [season, setSeason] = useState<SeasonChip>('all');
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [menuFor, setMenuFor] = useState<ServerPlan | null>(null);
  const today = useToday();

  const mine = useMemo(
    () => orderPlans(visiblePlansOf(storedPlans).filter((p) => (kind === 'mass' ? isMassPlan(p) : !isMassPlan(p))), today),
    [storedPlans, kind, today],
  );
  const chips = useMemo(() => (kind === 'mass' ? seasonChipsFor(mine) : []), [mine, kind]);
  const activeSeason = chips.some((c) => c.id === season) ? season : 'all';
  const sections = useMemo(() => planSections(filterBySeason(mine, activeSeason), today), [mine, activeSeason, today]);
  // The next plan of all, not of the season shown: under another season's chip nothing is marked as next.
  const next = kind === 'mass' && mine[0] && mine[0].date >= today ? mine[0] : null;
  const openId = selected && storedPlans[selected] ? selected : null;
  const base = kind === 'mass' ? '/plans' : '/sessions';

  const open = (id: string) => {
    if (split) setSelected(id);
    else router.push(`${base}/${id}`);
  };

  const closeMenu = () => setMenuFor(null);
  const duplicate = (plan: ServerPlan) => askDuplicatePlan(plan, { onStart: closeMenu });
  const remove = (plan: ServerPlan) =>
    askDeletePlan(plan, {
      onStart: () => {
        closeMenu();
        if (selected === plan.id) setSelected(null);
      },
    });
  const menuOf = (plan: ServerPlan) => ({
    onOpen: () => {
      haptic.pickUp();
      setMenuFor(plan);
    },
    onDuplicate: () => duplicate(plan),
    onDelete: () => remove(plan),
  });

  const refresh = async () => {
    setRefreshing(true);
    await syncNow();
    setRefreshing(false);
  };

  const firstLoad = mine.length === 0 && !lastSyncAt && syncing !== null;
  const title = kind === 'mass' ? 'Plans' : 'Sessions';
  const Icon = kind === 'mass' ? CalendarDays : AudioLines;

  const list = (
    <SectionList
      sections={sections}
      stickySectionHeadersEnabled={false}
      keyExtractor={(p) => p.id}
      contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: bottom }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.accent} colors={[t.accent]} />}
      ListHeaderComponent={
        <View style={{ paddingTop: insets.top }}>
          <ScreenHeader
            title={title}
            right={
              canCreatePlans(role) ? (
                <RoundButton icon={<Plus size={22} color={t.onAccent} />} label={kind === 'mass' ? 'New plan' : 'New session'} onPress={() => setCreating(true)} size={44} />
              ) : null
            }
          />
          {chips.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipRow}>
              {chips.map((chip) => (
                <Chip
                  key={chip.id}
                  label={`${chip.label} ${chip.count}`}
                  accessibilityLabel={`${chip.label}, ${chip.count} plan${chip.count === 1 ? '' : 's'}`}
                  active={activeSeason === chip.id}
                  onPress={() => setSeason(chip.id)}
                />
              ))}
            </ScrollView>
          ) : null}
          {firstLoad ? <SkeletonRows rows={4} height={kind === 'mass' ? 104 : 132} /> : null}
        </View>
      }
      ListEmptyComponent={
        firstLoad ? undefined : (
          <EmptyState
            icon={<Icon size={24} color={t.accentText} />}
            title={kind === 'mass' ? 'No plans yet' : 'No sessions yet'}
            body={
              canCreatePlans(role)
                ? `Tap + to make one, or pull down to load the ${kind === 'mass' ? 'plans' : 'sessions'} from the website.`
                : 'Pull down to load them from the website.'
            }
          />
        )
      }
      renderSectionHeader={({ section }) =>
        kind === 'mass' ? (
          <Text accessibilityRole="header" style={[type.micro, styles.sectionHeader, { color: t.textMuted }]}>
            {section.title}
          </Text>
        ) : null
      }
      renderItem={({ item }) => {
        const { status, count } = planStatus(outbox, item.id);
        const card = { plan: item, status, queued: count, selected: split && item.id === openId, onPress: () => open(item.id) };
        if (kind === 'pw') return <SessionCard {...card} />;
        return <PlanCard {...card} nextLabel={item.id === next?.id ? relativeDay(item.date, today) : undefined} menu={canCreatePlans(role) ? menuOf(item) : undefined} />;
      }}
    />
  );

  return (
    <View style={[styles.fill, { backgroundColor: t.canvas }]}>
      {split ? (
        <View style={styles.split}>
          <View style={[styles.listPane, { borderRightColor: t.border }]}>{list}</View>
          <View style={[styles.fill, { paddingTop: insets.top }]}>
            {openId ? (
              <PlanBuilder key={openId} planId={openId} onOpenPlan={setSelected} />
            ) : (
              <EmptyState
                icon={<MousePointerClick size={24} color={t.accentText} />}
                title={kind === 'mass' ? 'Choose a plan' : 'Choose a session'}
                body="It opens here, beside the list."
              />
            )}
          </View>
        </View>
      ) : (
        list
      )}
      <PlanMenuSheet
        plan={menuFor}
        onClose={closeMenu}
        onOpen={(plan) => {
          closeMenu();
          open(plan.id);
        }}
        onDuplicate={duplicate}
        onDelete={remove}
      />
      <NewPlanSheet
        kind={kind}
        visible={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          open(id);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  split: { flex: 1, flexDirection: 'row' },
  listPane: { width: LIST_PANE_WIDTH, borderRightWidth: StyleSheet.hairlineWidth },
  chips: { gap: space.sm, paddingHorizontal: space.lg },
  sectionHeader: { textTransform: 'uppercase', letterSpacing: 1, marginTop: space.xs, marginBottom: space.sm },
  chipRow: { marginBottom: space.md, marginHorizontal: -space.lg, flexGrow: 0 },
});
