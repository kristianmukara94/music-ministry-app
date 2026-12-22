// The quick song picker opened by "+ Add" on an empty step and by "+ Step" (screens 04, 09). Search by title or songbook number; the step's own
// category is offered first. Optionally lets the planner pick which step the song goes into.
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Search } from 'lucide-react-native';
import type { WireSong } from '@/lib/api/types';
import { ALL_CATEGORIES, categoryChipOf, codeBadge, languageCodeOf, needsTitle, shownTitle, visibleSongs } from '@/lib/songs';
import type { StepChoice } from '@/lib/plan/builder';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { Sheet } from './Sheet';
import { Chip, CodeBadge, LangTag, MIN_HIT, StatusPill } from './primitives';

interface Props {
  visible: boolean;
  onClose: () => void;
  songs: readonly WireSong[];
  /** The steps to choose from (only when the picker chooses the step too). */
  steps?: readonly StepChoice[];
  initialStep?: string | null;
  /** The category the step asks for, offered as the first chip. */
  suggestedCategory?: string;
  title: string;
  onPick: (songId: string, stepId: string | null) => void;
}

export function SongPicker({ visible, onClose, songs, steps, initialStep = null, suggestedCategory, title, onPick }: Props) {
  const t = useTheme();
  const [query, setQuery] = useState('');
  const [step, setStep] = useState<string | null>(initialStep);
  const [category, setCategory] = useState<string>(suggestedCategory ?? ALL_CATEGORIES);
  const list = useMemo(() => visibleSongs(songs, { query, category, language: 'ALL' }), [songs, query, category]);
  const chips = suggestedCategory && suggestedCategory !== ALL_CATEGORIES ? [suggestedCategory, ALL_CATEGORIES] : [ALL_CATEGORIES];
  const currentStep = step ?? initialStep;

  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {steps ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={{ marginBottom: space.sm }}>
          {steps.map((s) => (
            <Chip key={s.id} label={s.filled ? `${s.label} · ${s.filled}` : s.label} active={currentStep === s.id} onPress={() => setStep(s.id)} />
          ))}
        </ScrollView>
      ) : null}
      <View style={[styles.search, { backgroundColor: t.input, borderColor: t.border }]}>
        <Search size={17} color={t.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${songs.length}…`}
          placeholderTextColor={t.textMuted}
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
          accessibilityLabel="Search songs by title or hymnal number"
          style={[styles.searchInput, { color: t.text }]}
        />
      </View>
      <View style={[styles.chips, { marginVertical: space.sm }]}>
        {chips.map((c) => (
          <Chip key={c} label={c} active={category === c} onPress={() => setCategory(c)} />
        ))}
      </View>
      <FlatList
        data={list}
        keyExtractor={(s) => s.id}
        style={{ maxHeight: 380 }}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        ListEmptyComponent={<Text style={[type.body, { color: t.textMuted, paddingVertical: space.xl, textAlign: 'center' }]}>No songs match.</Text>}
        renderItem={({ item }) => {
          const code = codeBadge(item);
          const lang = languageCodeOf(item.language);
          const disabled = Boolean(steps) && !currentStep;
          return (
            <Pressable
              onPress={() => onPick(item.id, currentStep)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={`${shownTitle(item.title)}${code ? `, hymnal number ${code.replace('#', '')}` : ''}`}
              style={({ pressed }) => [styles.row, { borderBottomColor: t.border, backgroundColor: pressed ? t.pressed : 'transparent', opacity: disabled ? 0.5 : 1 }]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.titleRow}>
                  <Text style={[type.bodyStrong, { color: t.text, flexShrink: 1 }]} numberOfLines={1}>
                    {shownTitle(item.title)}
                  </Text>
                  {needsTitle(item.title) ? <StatusPill tone="warn" label="Needs title" dot={false} /> : null}
                  {code ? <CodeBadge code={code} /> : null}
                </View>
                <View style={styles.titleRow}>
                  <Text style={[type.caption, { color: t.textMuted }]}>{categoryChipOf(item)}</Text>
                  {lang ? <LangTag code={lang} /> : null}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: MIN_HIT },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: MIN_HIT + 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
});
