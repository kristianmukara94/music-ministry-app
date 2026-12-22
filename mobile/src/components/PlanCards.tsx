// The Plans card (screen 03) and the Sessions card (screen 05).
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CalendarDays, Check, ChevronRight, ListOrdered, Music } from 'lucide-react-native';
import type { ServerPlan } from '@/lib/api/types';
import { SEASON_CHIPS, numericDate, seasonChipOf, spokenDate, weekdayDate } from '@/lib/plan/list';
import { sessionFlow, songCountOf, songSlotProgress, stepCountOf } from '@/lib/plan/builder';
import type { PlanSyncStatus } from '@/lib/sync/queue';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { StatusPill, type Tone } from './primitives';

export function statusPillProps(status: PlanSyncStatus, count: number): { tone: Tone; label: string } {
  switch (status) {
    case 'queued':
      return { tone: 'warn', label: `${count} queued` };
    case 'draft':
      return { tone: 'warn', label: 'Draft' };
    case 'conflict':
      return { tone: 'danger', label: 'Conflict' };
    case 'failed':
      return { tone: 'danger', label: 'Not sent' };
    default:
      return { tone: 'ok', label: 'Synced' };
  }
}

interface CardProps {
  plan: ServerPlan;
  status: PlanSyncStatus;
  queued: number;
  selected?: boolean;
  onPress: () => void;
}

/** "✓ Synced", without a pill: nothing to do, so it stays quiet and the coloured pills mean something. */
function SyncedMark() {
  const t = useTheme();
  return (
    <View style={styles.synced}>
      <Check size={13} color={t.textMuted} strokeWidth={2.4} />
      <Text style={[type.caption, { color: t.textMuted }]}>Synced</Text>
    </View>
  );
}

/** A card's sync state, the same on Plans and Sessions: the quiet mark when synced, a coloured pill for anything that needs a look. */
function SyncState({ status, queued }: { status: PlanSyncStatus; queued: number }) {
  if (status === 'synced') return <SyncedMark />;
  const pill = statusPillProps(status, queued);
  return <StatusPill tone={pill.tone} label={pill.label} />;
}

interface PlanCardProps extends CardProps {
  /** "In 3 days", on the next plan only. That card also gets the amber edge. */
  nextLabel?: string;
  /** The long-press menu, and its Duplicate and Delete as screen-reader actions. Absent for an account that may only view. */
  menu?: { onOpen: () => void; onDuplicate: () => void; onDelete: () => void };
}

export function PlanCard({ plan, status, queued, selected, onPress, nextLabel, menu }: PlanCardProps) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const { label: statusLabel } = statusPillProps(status, queued);
  const songs = songCountOf(plan);
  const slots = useMemo(() => songSlotProgress(plan), [plan]);
  const season = seasonChipOf(plan.date);
  const seasonName = SEASON_CHIPS.find((c) => c.id === season)?.label ?? '';
  const songWords = `${songs} song${songs === 1 ? '' : 's'}`;
  const spoken = [
    spokenDate(plan.date),
    nextLabel,
    plan.name,
    season === 'ordinary' ? 'Ordinary Time' : seasonName,
    slots ? `${slots.filled} of ${slots.total} song slots filled` : songWords,
    statusLabel,
  ];
  return (
    <Pressable
      onPress={onPress}
      onLongPress={menu?.onOpen}
      accessibilityRole="button"
      accessibilityLabel={spoken.filter(Boolean).join(', ')}
      accessibilityHint={menu ? 'Opens the plan. Use the actions to duplicate or delete it.' : 'Opens the plan'}
      accessibilityState={{ selected: Boolean(selected) }}
      accessibilityActions={
        menu
          ? [
              { name: 'duplicate', label: 'Duplicate' },
              { name: 'delete', label: 'Delete' },
            ]
          : undefined
      }
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'duplicate') menu?.onDuplicate();
        if (e.nativeEvent.actionName === 'delete') menu?.onDelete();
      }}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: pressed ? t.pressed : t.card, borderColor: selected ? t.accent : t.border },
        t.name === 'light' ? styles.shadow : null,
      ]}
    >
      {nextLabel ? <View testID="next-plan-edge" style={[styles.nextEdge, { backgroundColor: t.accent }]} /> : null}
      <View style={styles.row}>
        <View style={[styles.date, styles.dateWrap]}>
          <View style={styles.date}>
            <CalendarDays size={14} color={t.accentText} />
            <Text style={[styles.dateText, { color: t.accentText }]}>{weekdayDate(plan.date)}</Text>
          </View>
          {nextLabel ? <Text style={[type.caption, { color: t.textMuted }]}>{nextLabel}</Text> : null}
        </View>
        <SyncState status={status} queued={queued} />
      </View>
      <View style={[styles.row, { marginTop: 6 }]}>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            {/* Level with the middle of the title's first line, at any text size. */}
            <View style={[styles.seasonDot, { backgroundColor: t.season[season === 'all' ? 'ordinary' : season], marginTop: (type.title.lineHeight * fontScale - 6) / 2 }]} />
            <Text style={[type.title, { color: t.text, flex: 1 }]} numberOfLines={2}>
              {plan.name}
            </Text>
          </View>
          <View style={[styles.meta, { marginTop: 4 }]}>
            <Music size={13} color={t.textMuted} />
            <Text style={[type.caption, { color: t.textMuted }]}>{slots ? `${slots.filled} / ${slots.total} slots` : songWords}</Text>
          </View>
          {slots ? (
            <View style={[styles.track, { backgroundColor: t.border }]}>
              <View style={[styles.trackFill, { backgroundColor: t.accent, width: `${(slots.filled / slots.total) * 100}%` }]} />
            </View>
          ) : null}
        </View>
        <ChevronRight size={18} color={t.textMuted} />
      </View>
    </Pressable>
  );
}

export function SessionCard({ plan, status, queued, selected, onPress }: CardProps) {
  const t = useTheme();
  const { label: statusLabel } = statusPillProps(status, queued);
  const steps = stepCountOf(plan);
  const flow = sessionFlow(plan);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${plan.name}, ${numericDate(plan.date)}, ${steps} steps, ${flow.join(', then ')}, ${statusLabel}`}
      accessibilityHint="Opens the session builder"
      accessibilityState={{ selected: Boolean(selected) }}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: pressed ? t.pressed : t.card, borderColor: selected ? t.accent : t.border },
        t.name === 'light' ? styles.shadow : null,
      ]}
    >
      <View style={styles.row}>
        <Text style={[type.title, { color: t.text, flex: 1 }]} numberOfLines={2}>
          {plan.name}
        </Text>
        <SyncState status={status} queued={queued} />
      </View>
      <View style={[styles.meta, { marginTop: space.sm, gap: space.lg }]}>
        <View style={styles.meta}>
          <CalendarDays size={13} color={t.textMuted} />
          <Text style={[type.caption, { color: t.textMuted }]}>{numericDate(plan.date)}</Text>
        </View>
        <View style={styles.meta}>
          <ListOrdered size={13} color={t.textMuted} />
          <Text style={[type.caption, { color: t.textMuted }]}>{steps} steps</Text>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.md }} contentContainerStyle={styles.flow} accessible={false}>
        {flow.map((name, i) => (
          <View key={name} style={styles.flowItem}>
            {i > 0 ? <ChevronRight size={13} color={t.textMuted} /> : null}
            <View style={[styles.flowChip, { borderColor: i === 0 ? t.accent : t.border, backgroundColor: i === 0 ? t.accentSoft : t.input }]}>
              <Text style={[styles.flowText, { color: i === 0 ? t.accentText : t.text }]}>{name}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1, padding: space.lg, marginBottom: space.md },
  shadow: { shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  date: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateWrap: { flexShrink: 1, flexWrap: 'wrap', columnGap: space.sm, rowGap: 2 },
  synced: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // On the card's own border and clear of its rounded corners, so the card needs no clipping (which would drop its shadow on iOS).
  nextEdge: { position: 'absolute', left: -1, top: radius.card, bottom: radius.card, width: 3, borderTopRightRadius: 2, borderBottomRightRadius: 2 },
  titleRow: { flexDirection: 'row', gap: space.sm },
  seasonDot: { width: 6, height: 6, borderRadius: 3 },
  track: { height: 2, borderRadius: 1, marginTop: space.sm, overflow: 'hidden' },
  trackFill: { height: 2, borderRadius: 1 },
  dateText: { fontSize: 13, fontWeight: '800' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  flow: { alignItems: 'center', gap: 4 },
  flowItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flowChip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  flowText: { fontSize: 12, fontWeight: '600' },
});
