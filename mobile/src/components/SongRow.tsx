// One row of the Songs list (screen 06): title with its #code badge, then category, language tag and Key chip, the number of plans using it,
// and the amber "+" that adds it to a plan. A title that is only a number or a chord line shows as "Untitled song" with a Needs title pill.
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CalendarDays, Plus } from 'lucide-react-native';
import type { WireSong } from '@/lib/api/types';
import { categoryChipOf, codeBadge, languageCodeOf, needsTitle, shownTitle, songAccessibilityLabel } from '@/lib/songs';
import { useTheme } from '@/theme/ThemeProvider';
import { BADGE_MAX_FONT_SCALE, radius, space, type } from '@/theme/tokens';
import { CodeBadge, KeyChip, LangTag, RoundButton, StatusPill } from './primitives';

interface Props {
  song: WireSong;
  usedIn: number;
  canAdd: boolean;
  addLabel: string;
  selected?: boolean;
  onPress: (song: WireSong) => void;
  onAdd: (song: WireSong) => void;
}

export const SongRow = memo(function SongRow({ song, usedIn, canAdd, addLabel, selected, onPress, onAdd }: Props) {
  const t = useTheme();
  const code = codeBadge(song);
  const lang = languageCodeOf(song.language);
  const untitled = needsTitle(song.title);
  return (
    <View style={[styles.row, { borderBottomColor: t.border, backgroundColor: selected ? t.input : 'transparent' }]}>
      {selected ? <View style={[styles.selectedBar, { backgroundColor: t.accent }]} /> : null}
      <Pressable
        onPress={() => onPress(song)}
        accessibilityRole="button"
        accessibilityLabel={songAccessibilityLabel(song, usedIn)}
        accessibilityHint="Opens the song"
        style={({ pressed }) => [styles.main, { opacity: pressed ? 0.7 : 1 }]}
      >
        <View style={styles.line}>
          <Text style={[type.bodyStrong, { color: untitled ? t.textMuted : t.text, flexShrink: 1 }]} numberOfLines={1}>
            {shownTitle(song.title)}
          </Text>
          {code ? <CodeBadge code={code} /> : null}
          {untitled ? <StatusPill tone="warn" label="Needs title" dot={false} /> : null}
        </View>
        <View style={styles.line}>
          <Text style={[type.caption, { color: t.textMuted }]} numberOfLines={1}>
            {categoryChipOf(song)}
          </Text>
          {lang ? <LangTag code={lang} /> : null}
          {song.key ? <KeyChip musicalKey={song.key} /> : null}
        </View>
      </Pressable>
      <View style={styles.side}>
        {/* The row's own label already says how many plans use the song. */}
        <View style={styles.usage} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <CalendarDays size={13} color={t.textMuted} />
          <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[type.caption, { color: t.textMuted }]}>
            {usedIn}
          </Text>
        </View>
        {canAdd ? <RoundButton tone="soft" icon={<Plus size={20} color={t.accentText} />} label={`${addLabel}: ${shownTitle(song.title)}`} onPress={() => onAdd(song)} size={36} /> : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: space.sm, paddingHorizontal: space.lg, gap: space.md },
  selectedBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, borderTopRightRadius: radius.pill, borderBottomRightRadius: radius.pill },
  usage: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  main: { flex: 1, gap: 4, minHeight: 44, justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  side: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
