// The conflict resolver (screen 07): a plan changed both on this phone and elsewhere. Two cards, Local and Server, with a bar for every line that
// differs: red lines are the phone's and go with Use Server, green ones are the website's and come with it. "Inspect changes" turns the bars into
// the steps and songs. Keep Local sends this phone's version on top of the server's; Use Server drops this phone's edit.
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronDown, ChevronUp, Minus, Plus, TriangleAlert } from 'lucide-react-native';
import type { ServerPlan, WireSong } from '@/lib/api/types';
import { diffPlans, type DiffLine } from '@/lib/sync/conflicts';
import { builderTitle } from '@/lib/plan/list';
import { stampOf } from '@/lib/time';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { Card, MIN_HIT, OutlineButton, PrimaryButton, VersionPill } from './primitives';

interface Props {
  local: ServerPlan;
  /** When the phone's edit was saved. */
  localEditedAt: string;
  server: ServerPlan;
  songs: readonly WireSong[];
  onResolve: (choice: 'local' | 'server') => Promise<void>;
}

/** Bars shown per side before "Inspect changes". */
const MAX_BARS = 4;

export function ConflictCard({ local, localEditedAt, server, songs, onResolve }: Props) {
  const t = useTheme();
  const diff = useMemo(() => diffPlans(local, server, songs), [local, server, songs]);
  const [busy, setBusy] = useState<'local' | 'server' | null>(null);
  const [open, setOpen] = useState(false);
  const localLines: DiffLine[] = [...diff.onlyLocal, ...diff.changed.map((c) => ({ key: c.key, label: c.label, title: c.local }))];
  const serverLines: DiffLine[] = [...diff.onlyServer, ...diff.changed.map((c) => ({ key: c.key, label: c.label, title: c.server }))];
  const hasLines = localLines.length > 0 || serverLines.length > 0;

  const choose = async (choice: 'local' | 'server') => {
    setBusy(choice);
    try {
      await onResolve(choice);
    } finally {
      setBusy(null);
    }
  };

  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <Card style={{ marginBottom: space.md }}>
      <View style={styles.head}>
        <TriangleAlert size={20} color={t.warnText} />
        <Text accessibilityRole="header" style={[type.headline, { color: t.text }]}>
          Conflict
        </Text>
      </View>
      <Text style={[type.caption, { color: t.textMuted, marginTop: space.xs }]} numberOfLines={2}>
        {builderTitle(local)}
      </Text>

      <View style={styles.columns}>
        <Side title="Local" stamp={stampOf(localEditedAt)} tone="local" lines={localLines} open={open} />
        <Side title="Server" stamp={stampOf(server.updatedAt)} tone="server" lines={serverLines} open={open} />
      </View>
      {diff.renamed ? (
        <Text style={[type.caption, { color: t.textMuted, marginTop: space.sm }]}>
          Name: “{diff.renamed.local}” here, “{diff.renamed.server}” on the website.
        </Text>
      ) : null}
      {hasLines ? (
        <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.inspect}>
          <Text style={[type.caption, { color: t.accentText, fontWeight: '700' }]}>{open ? 'Hide changes' : 'Inspect changes'}</Text>
          <Chevron size={15} color={t.accentText} />
        </Pressable>
      ) : !diff.renamed ? (
        <Text style={[type.caption, { color: t.textMuted, marginVertical: space.sm }]}>Both versions hold the same songs; only their order or details differ.</Text>
      ) : null}

      <View style={styles.actions}>
        <OutlineButton compact label="Keep Local" busy={busy === 'local'} disabled={busy !== null} onPress={() => void choose('local')} style={styles.action} accessibilityHint="Sends this phone's version, replacing the website's" />
        <PrimaryButton compact label="Use Server" busy={busy === 'server'} disabled={busy !== null} onPress={() => void choose('server')} style={styles.action} accessibilityHint="Drops this phone's changes" />
      </View>
    </Card>
  );
}

function Side({ title, stamp, tone, lines, open }: { title: string; stamp: string; tone: 'local' | 'server'; lines: DiffLine[]; open: boolean }) {
  const t = useTheme();
  const color = tone === 'local' ? t.diffRemove : t.diffAdd;
  const Sign = tone === 'local' ? Minus : Plus;
  const shown = open ? lines : lines.slice(0, MAX_BARS);
  // One stop for a screen reader, which always hears the steps and songs themselves, never the bars.
  const spoken = `${title} version, saved ${stamp}: ${lines.length ? lines.map((l) => `${l.label}, ${l.title}`).join('; ') : 'nothing different'}`;
  return (
    <View style={[styles.side, { backgroundColor: t.input, borderColor: t.border }]} accessible accessibilityLabel={spoken}>
      <View style={styles.sidePill}>
        <VersionPill label={`${title} ${stamp}`.trim()} tone={tone === 'server' ? 'accent' : 'neutral'} />
      </View>
      {lines.length === 0 ? <Text style={[type.caption, { color: t.textMuted }]}>Nothing extra here</Text> : null}
      {shown.map((line) => (
        <View key={line.key} style={styles.line}>
          <Sign size={13} color={color} />
          {open ? (
            <Text style={[type.caption, { color: t.text, flex: 1 }]}>
              <Text style={{ color: t.textMuted }}>{line.label}: </Text>
              {line.title}
            </Text>
          ) : (
            <View style={styles.barTrack}>
              {/* As long as the title it stands for. */}
              <View style={[styles.bar, { backgroundColor: color, width: `${Math.min(100, 35 + line.title.length * 3)}%` }]} />
            </View>
          )}
        </View>
      ))}
      {!open && lines.length > MAX_BARS ? <Text style={[type.caption, { color: t.textMuted }]}>and {lines.length - MAX_BARS} more</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  columns: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  side: { flex: 1, borderWidth: 1, borderRadius: radius.tile, padding: space.md, gap: space.sm },
  sidePill: { flexDirection: 'row' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  barTrack: { flex: 1 },
  bar: { height: 8, borderRadius: 4, opacity: 0.75 },
  inspect: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, minHeight: MIN_HIT },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  action: { flex: 1 },
});
