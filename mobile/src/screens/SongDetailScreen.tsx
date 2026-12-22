// One song: its title (and, for a song that needs a title, the text it was imported with), songbook number, category, language and key, and
// the plans that use it. Lyrics are never sent to the phone, so they are not shown here.
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, Music, Plus } from 'lucide-react-native';
import { canCreatePlans } from '@apccmma/web/plan-model.js';
import { builderTitle, isMassPlan } from '@/lib/plan/list';
import { categoryChipOf, codeBadge, languageCodeOf, needsTitle, shownTitle } from '@/lib/songs';
import { planView, useApp } from '@/state/app';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { AddToPlanSheet } from '@/components/AddToPlanSheet';
import { EmptyState } from '@/components/layout';
import { Card, CodeBadge, KeyChip, LangTag, MIN_HIT, PrimaryButton, SectionLabel, StatusPill } from '@/components/primitives';
import { useBottomSpace } from '@/components/TabChrome';

export function SongDetailScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const { id } = useLocalSearchParams<{ id: string }>();
  const song = useApp((s) => s.songs.find((x) => x.id === id));
  const usage = useApp((s) => (id ? s.usage[id] : undefined));
  const storedPlans = useApp((s) => s.plans);
  const role = useApp((s) => s.session?.user.role ?? 'viewer');
  const [adding, setAdding] = useState(false);

  const usedIn = useMemo(
    () => (usage ?? []).map((planId) => planView(storedPlans[planId])).filter((p) => p !== null).sort((a, b) => b.date.localeCompare(a.date)),
    [usage, storedPlans],
  );

  const back = (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/songs'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} style={[styles.back, { borderColor: t.border, backgroundColor: t.card }]}>
      <ChevronLeft size={22} color={t.text} />
    </Pressable>
  );

  if (!song) {
    return (
      <View style={[styles.fill, { backgroundColor: t.canvas, paddingTop: insets.top + space.sm, paddingHorizontal: space.lg }]}>
        {back}
        <EmptyState icon={<Music size={24} color={t.accentText} />} title="Song not found" body="It may have been removed from the song list." />
      </View>
    );
  }

  const code = codeBadge(song);
  const lang = languageCodeOf(song.language);
  const untitled = needsTitle(song.title);

  return (
    <View style={[styles.fill, { backgroundColor: t.canvas }]}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, paddingBottom: bottom }}>
        {back}
        <Text accessibilityRole="header" style={[type.largeTitle, { color: untitled ? t.textMuted : t.text, marginTop: space.lg }]}>
          {shownTitle(song.title)}
        </Text>
        <View style={styles.tags}>
          {code ? <CodeBadge code={code} /> : null}
          {lang ? <LangTag code={lang} /> : null}
          {song.key ? <KeyChip musicalKey={song.key} /> : null}
          {untitled ? <StatusPill tone="warn" label="Needs title" dot={false} /> : null}
        </View>
        {untitled ? (
          <Card style={{ marginTop: space.lg }}>
            <Text style={[type.caption, { color: t.textMuted }]}>Imported as</Text>
            <Text selectable style={[type.body, { color: t.text, marginTop: space.xs }]}>
              {song.title.trim() || '(blank)'}
            </Text>
            <Text style={[type.caption, { color: t.textMuted, marginTop: space.sm }]}>Give it a proper title on the laptop, in Song Lyrics.</Text>
          </Card>
        ) : null}

        <SectionLabel>Details</SectionLabel>
        <Card>
          <Detail label="Category" value={categoryChipOf(song)} />
          <Detail label="Language" value={song.language || 'Not set'} />
          <Detail label="Key" value={song.key || 'Not set'} />
          <Detail label="Songbook number" value={code ?? 'None'} last />
        </Card>

        <SectionLabel>{`Used in ${usedIn.length} plan${usedIn.length === 1 ? '' : 's'}`}</SectionLabel>
        {usedIn.length === 0 ? (
          <Text style={[type.body, { color: t.textMuted }]}>Not in any plan on this phone yet.</Text>
        ) : (
          <Card style={{ paddingVertical: space.xs }}>
            {usedIn.map((plan, i) => (
              <Pressable
                key={plan.id}
                onPress={() => router.push(isMassPlan(plan) ? `/plans/${plan.id}` : `/sessions/${plan.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`Open ${builderTitle(plan)}`}
                style={({ pressed }) => [styles.planRow, { borderBottomColor: t.border, borderBottomWidth: i === usedIn.length - 1 ? 0 : StyleSheet.hairlineWidth, opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[type.callout, { color: t.text, flex: 1 }]} numberOfLines={1}>
                  {builderTitle(plan)}
                </Text>
                <ChevronRight size={18} color={t.textMuted} />
              </Pressable>
            ))}
          </Card>
        )}

        {canCreatePlans(role) ? (
          <PrimaryButton label="Add to plan" icon={<Plus size={18} color={t.onAccent} />} onPress={() => setAdding(true)} style={{ marginTop: space.xl }} />
        ) : null}
      </ScrollView>
      <AddToPlanSheet song={adding ? song : null} onClose={() => setAdding(false)} />
    </View>
  );
}

function Detail({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.detail, { borderBottomColor: t.border, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth }]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[type.callout, { color: t.textMuted }]}>{label}</Text>
      <Text style={[type.callout, { color: t.text, flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  back: { width: MIN_HIT, height: MIN_HIT, borderRadius: MIN_HIT / 2, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm, alignItems: 'center' },
  detail: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: space.md, minHeight: MIN_HIT },
  planRow: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_HIT + 4, gap: space.sm, borderRadius: radius.tile },
});
