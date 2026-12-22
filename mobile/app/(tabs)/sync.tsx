// Sync (screen 07): online or offline, when the phone last synced and what is waiting; Pull and Push; plans changed in two places (Keep Local /
// Use Server); changes the website refused (Retry / Discard); and the sync log. Booth Sync sign-ins land here.
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowDownToLine, ArrowUpToLine, CircleAlert, Clock, GitCompareArrows, Info } from 'lucide-react-native';
import type { LogEntry } from '@/db/database';
import { describeEntry, type OutboxEntry } from '@/lib/sync/queue';
import { lastSyncLabel, stampOf, whenLabel } from '@/lib/time';
import { discardEntry, planView, resolveConflict, retryEntry, syncNow, useApp } from '@/state/app';
import { useTheme } from '@/theme/ThemeProvider';
import { space, type } from '@/theme/tokens';
import { ConflictCard } from '@/components/ConflictCard';
import { ScreenHeader } from '@/components/layout';
import { Card, OutlineButton, PrimaryButton, SectionLabel, StatusPill } from '@/components/primitives';
import { useBottomSpace } from '@/components/TabChrome';

export default function SyncScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const outbox = useApp((s) => s.outbox);
  const plans = useApp((s) => s.plans);
  const songs = useApp((s) => s.songs);
  const log = useApp((s) => s.log);
  const lastSyncAt = useApp((s) => s.lastSyncAt);
  const syncing = useApp((s) => s.syncing);
  const health = useApp((s) => s.health);
  const netOnline = useApp((s) => s.online);
  const [refreshing, setRefreshing] = useState(false);

  const online = netOnline !== false && health.state !== 'offline';
  const conflicts = outbox.filter((e) => e.state === 'conflict');
  const failed = outbox.filter((e) => e.state === 'failed');
  const waiting = outbox.filter((e) => e.state === 'pending');
  const nameOf = (entry: OutboxEntry) => {
    const stored = plans[entry.planId];
    return (stored?.local ?? stored?.server)?.name ?? (entry.op === 'create' ? entry.payload.name : 'a plan');
  };

  const refresh = async () => {
    setRefreshing(true);
    await syncNow();
    setRefreshing(false);
  };

  return (
    <ScrollView
      style={{ backgroundColor: t.canvas }}
      contentContainerStyle={{ paddingTop: insets.top, paddingHorizontal: space.lg, paddingBottom: bottom }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.accent} colors={[t.accent]} />}
    >
      <ScreenHeader title="Sync" />

      <Card>
        <View style={styles.heroTop}>
          <StatusPill tone={online ? 'ok' : 'warn'} label={online ? 'Online' : 'Offline'} />
          <View style={styles.when} accessible accessibilityLabel={`Last sync: ${whenLabel(lastSyncAt)}`}>
            <Clock size={14} color={t.textMuted} />
            <Text style={[type.caption, { color: t.textMuted }]}>{lastSyncLabel(lastSyncAt)}</Text>
          </View>
        </View>
        <View style={styles.count} accessible accessibilityLabel={`${outbox.length} change${outbox.length === 1 ? '' : 's'} queued`}>
          <Text style={[styles.countNumber, { color: outbox.length ? t.accentText : t.text }]}>{outbox.length}</Text>
          <Text style={[type.headline, { color: t.text }]}>queued</Text>
        </View>
        {!online ? (
          <Text style={[type.caption, { color: t.textMuted, marginTop: space.sm }]}>
            Changes are kept on this phone and sent when it is back online. The plans shown are what it last synced.
          </Text>
        ) : null}
      </Card>

      <View style={styles.actions}>
        <OutlineButton
          label="Pull"
          icon={<ArrowDownToLine size={18} color={t.text} />}
          busy={syncing === 'pull'}
          disabled={syncing !== null}
          onPress={() => void syncNow({ only: 'pull' })}
          accessibilityHint="Gets the latest plans and songs from the website"
          style={styles.action}
        />
        <PrimaryButton
          label="Push"
          icon={<ArrowUpToLine size={18} color={t.onAccent} />}
          busy={syncing === 'push'}
          disabled={syncing !== null || waiting.length === 0}
          onPress={() => void syncNow({ only: 'push' })}
          accessibilityHint={waiting.length ? "Sends this phone's changes to the website" : 'Nothing to send'}
          style={styles.action}
        />
      </View>

      {conflicts.map((entry) => {
        const local = planView(plans[entry.planId]);
        if (!local || !entry.serverVersion) return null;
        return <ConflictCard key={entry.id} local={local} localEditedAt={entry.updatedAt} server={entry.serverVersion} songs={songs} onResolve={(choice) => resolveConflict(entry.id, choice)} />;
      })}

      {failed.length ? <SectionLabel>{`Not accepted (${failed.length})`}</SectionLabel> : null}
      {failed.map((entry) => (
        <Card key={entry.id} style={{ marginBottom: space.md, borderColor: t.danger }}>
          <View style={styles.rowHead}>
            <CircleAlert size={18} color={t.dangerText} />
            <Text style={[type.bodyStrong, { color: t.text, flex: 1 }]}>{describeEntry(entry, nameOf(entry))}</Text>
          </View>
          {entry.lastError ? <Text style={[type.caption, { color: t.dangerText, marginTop: space.xs }]}>{entry.lastError}</Text> : null}
          <View style={styles.actions}>
            <OutlineButton
              compact
              label="Discard"
              onPress={() =>
                Alert.alert('Discard this change?', 'The plan goes back to the website’s version on this phone.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Discard', style: 'destructive', onPress: () => void discardEntry(entry.id) },
                ])
              }
              style={styles.action}
            />
            <PrimaryButton compact label="Retry" onPress={() => void retryEntry(entry.id)} style={styles.action} />
          </View>
        </Card>
      ))}

      {waiting.length ? <SectionLabel>{`Waiting to send (${waiting.length})`}</SectionLabel> : null}
      {waiting.length ? (
        <Card style={{ paddingVertical: space.xs, marginBottom: space.md }}>
          {waiting.map((entry, i) => (
            <View key={entry.id} style={[styles.logRow, { borderBottomColor: t.border, borderBottomWidth: i === waiting.length - 1 ? 0 : StyleSheet.hairlineWidth }]}>
              <Text style={[type.callout, { color: t.text, flex: 1 }]} numberOfLines={2}>
                {describeEntry(entry, nameOf(entry))}
              </Text>
              <StatusPill tone="warn" label={entry.attempts ? `Tried ${entry.attempts}×` : 'Queued'} />
            </View>
          ))}
        </Card>
      ) : null}

      {log.length === 0 ? (
        <Text style={[type.body, { color: t.textMuted }]}>Nothing yet. Pull to load the plans and songs.</Text>
      ) : (
        <Card style={{ paddingVertical: space.xs }}>
          {log.slice(0, 30).map((entry, i) => (
            <LogRow key={entry.id} entry={entry} last={i === Math.min(log.length, 30) - 1} />
          ))}
        </Card>
      )}
    </ScrollView>
  );
}

function LogRow({ entry, last }: { entry: LogEntry; last: boolean }) {
  const t = useTheme();
  const icon = {
    pull: <ArrowDownToLine size={16} color={t.accentText} />,
    push: <ArrowUpToLine size={16} color={t.accentText} />,
    conflict: <GitCompareArrows size={16} color={t.dangerText} />,
    error: <CircleAlert size={16} color={t.dangerText} />,
    info: <Info size={16} color={t.textMuted} />,
  }[entry.kind];
  return (
    <View style={[styles.logRow, { borderBottomColor: t.border, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth }]} accessible accessibilityLabel={`${entry.message}, ${whenLabel(entry.at)}`}>
      <View style={[styles.logIcon, { backgroundColor: t.input }]}>{icon}</View>
      <Text style={[type.caption, styles.logTime, { color: t.textMuted }]}>{stampOf(entry.at)}</Text>
      <Text style={[type.callout, { color: t.text, flex: 1, fontWeight: '600' }]} numberOfLines={2}>
        {entry.message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  when: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  count: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, marginTop: space.xs },
  countNumber: { fontSize: 40, lineHeight: 46, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: space.sm, marginVertical: space.md },
  action: { flex: 1 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52, paddingVertical: space.sm },
  logIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  logTime: { minWidth: 48 },
});
