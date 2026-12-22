// Songs (screen 06): search by title or songbook number ("195" or "#195"), category and language chips, rows with usage counts, and "+" for
// Add to plan. On a tablet (screen 09) the list sits beside a plan's builder and "+" puts the song straight into that plan.
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarDays, Music, Search } from 'lucide-react-native';
import { canCreatePlans, localDate } from '@apccmma/web/plan-model.js';
import type { WireSong } from '@/lib/api/types';
import { builderTitle, orderPlans } from '@/lib/plan/list';
import { ALL_CATEGORIES, categoryChips, LANGUAGE_FILTERS, usageCounts, visibleSongs, type LanguageFilter } from '@/lib/songs';
import { haptic } from '@/lib/haptics';
import { syncNow, useApp, visiblePlansOf } from '@/state/app';
import { addToDraft } from '@/state/drafts';
import { showToast } from '@/state/toast';
import { useIsSplit, useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { AddToPlanSheet } from '@/components/AddToPlanSheet';
import { EmptyState, ScreenHeader, SkeletonRows } from '@/components/layout';
import { PlanBuilder } from '@/components/PlanBuilder';
import { Chip, MIN_HIT } from '@/components/primitives';
import { SongRow } from '@/components/SongRow';
import { useBottomSpace } from '@/components/TabChrome';

const LIST_PANE_WIDTH = 420;

export function SongsScreen() {
  const t = useTheme();
  const router = useRouter();
  const split = useIsSplit();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const songs = useApp((s) => s.songs);
  const usage = useApp((s) => s.usage);
  const storedPlans = useApp((s) => s.plans);
  const syncing = useApp((s) => s.syncing);
  const songsUpdatedAt = useApp((s) => s.songsUpdatedAt);
  const role = useApp((s) => s.session?.user.role ?? 'viewer');
  const canAdd = canCreatePlans(role);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [language, setLanguage] = useState<LanguageFilter>('ALL');
  const [adding, setAdding] = useState<WireSong | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [openPlanId, setOpenPlanId] = useState<string | null>(null);
  /** The song last added beside a plan (tablet), marked in the list so the next one is easy to find. */
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  const library = useMemo(() => songs.filter((s) => !s.removed), [songs]);
  const chips = useMemo(() => categoryChips(library), [library]);
  const activeCategory = chips.some((c) => c.label === category) ? category : ALL_CATEGORIES;
  const shown = useMemo(() => visibleSongs(library, { query, category: activeCategory, language }), [library, query, activeCategory, language]);
  const plans = useMemo(() => visiblePlansOf(storedPlans), [storedPlans]);
  const counts = useMemo(() => usageCounts(usage, new Set(plans.map((p) => p.id))), [usage, plans]);
  const upcoming = useMemo(() => {
    const today = localDate();
    return orderPlans(plans, today).filter((p) => p.date >= today);
  }, [plans]);
  const openPlan = (openPlanId ? plans.find((p) => p.id === openPlanId) : undefined) ?? upcoming[0] ?? null;

  const onAdd = useCallback(
    (song: WireSong) => {
      if (split && openPlan) {
        const result = addToDraft(openPlan, song.id, song.category);
        if (result.error !== undefined) {
          haptic.warning();
          showToast(result.error, 'warning');
        } else {
          haptic.success();
          setLastAdded(song.id);
          showToast(`Added to ${result.label}. Save the plan to keep it.`, 'success');
        }
        return;
      }
      setAdding(song);
    },
    [split, openPlan],
  );
  const onOpen = useCallback((song: WireSong) => router.push(`/songs/${song.id}`), [router]);

  const refresh = async () => {
    setRefreshing(true);
    await syncNow();
    setRefreshing(false);
  };

  const firstLoad = library.length === 0 && !songsUpdatedAt && syncing !== null;

  const list = (
    <FlatList
      data={shown}
      keyExtractor={(s) => s.id}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={20}
      windowSize={11}
      contentContainerStyle={{ paddingBottom: bottom }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.accent} colors={[t.accent]} />}
      ListHeaderComponent={
        <View style={{ paddingTop: insets.top, paddingHorizontal: space.lg }}>
          <ScreenHeader title="Songs" count={split ? library.length : undefined} />
          <View style={[styles.search, { backgroundColor: t.input, borderColor: t.border }]}>
            <Search size={18} color={t.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={`Search ${library.length}…`}
              placeholderTextColor={t.textMuted}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              clearButtonMode="while-editing"
              accessibilityLabel="Search songs by title or hymnal number"
              style={[styles.searchInput, { color: t.text }]}
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, styles.chipsBleed]} style={[styles.chipRow, styles.bleed]}>
            {chips.map((chip) => (
              <Chip
                key={chip.label}
                label={chip.label === ALL_CATEGORIES ? `${ALL_CATEGORIES} ${chip.count}` : chip.label}
                active={activeCategory === chip.label}
                accessibilityLabel={`${chip.label}, ${chip.count} songs`}
                onPress={() => setCategory(chip.label)}
              />
            ))}
          </ScrollView>
          <View style={[styles.chips, styles.chipRow, { marginBottom: space.sm }]}>
            {LANGUAGE_FILTERS.map((lang) => (
              <Chip key={lang} label={lang} accessibilityLabel={lang === 'ALL' ? 'All languages' : `${lang} songs`} active={language === lang} onPress={() => setLanguage(lang)} />
            ))}
          </View>
          {firstLoad ? <SkeletonRows rows={6} height={60} /> : null}
          {query.trim() && shown.length ? (
            <Text accessibilityLiveRegion="polite" style={[type.caption, { color: t.textMuted, marginBottom: space.xs }]}>
              {shown.length} match{shown.length === 1 ? '' : 'es'}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        firstLoad ? undefined : (
          <EmptyState
            icon={<Music size={24} color={t.accentText} />}
            title={library.length ? 'No songs match' : 'No songs yet'}
            body={library.length ? 'Try fewer letters, the songbook number, or All.' : 'Pull down to load the song list from the website.'}
          />
        )
      }
      renderItem={({ item }) => (
        <SongRow
          song={item}
          usedIn={counts.get(item.id) ?? 0}
          selected={split && item.id === lastAdded}
          canAdd={canAdd && (!split || openPlan !== null || upcoming.length > 0)}
          addLabel={split && openPlan ? `Add to ${openPlan.name}` : 'Add to plan'}
          onPress={onOpen}
          onAdd={onAdd}
        />
      )}
    />
  );

  return (
    <View style={[styles.fill, { backgroundColor: t.canvas }]}>
      {split ? (
        <View style={styles.split}>
          <View style={[styles.listPane, { borderRightColor: t.border }]}>{list}</View>
          <View style={[styles.fill, { paddingTop: insets.top }]}>
            {upcoming.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, { paddingHorizontal: space.lg }]} style={styles.chipRow}>
                {upcoming.map((p) => (
                  <Chip key={p.id} label={builderTitle(p)} active={openPlan?.id === p.id} onPress={() => setOpenPlanId(p.id)} />
                ))}
              </ScrollView>
            ) : null}
            {openPlan ? (
              <PlanBuilder key={openPlan.id} planId={openPlan.id} onOpenPlan={setOpenPlanId} />
            ) : (
              <EmptyState icon={<CalendarDays size={24} color={t.accentText} />} title="No upcoming plan" body="Make a plan on Plans or Sessions, then add songs to it here." />
            )}
          </View>
        </View>
      ) : (
        list
      )}
      <AddToPlanSheet song={adding} onClose={() => setAdding(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  split: { flex: 1, flexDirection: 'row' },
  listPane: { width: LIST_PANE_WIDTH, borderRightWidth: StyleSheet.hairlineWidth },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: MIN_HIT + 2 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: space.sm },
  chips: { flexDirection: 'row', gap: space.sm },
  chipRow: { marginTop: space.md, flexGrow: 0 },
  // The chips scroll to the edge of the pane instead of being cut at its margin.
  bleed: { marginHorizontal: -space.lg },
  chipsBleed: { paddingHorizontal: space.lg },
});
