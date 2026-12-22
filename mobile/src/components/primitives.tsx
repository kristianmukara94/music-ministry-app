// The small building blocks every screen uses, drawn from the design: status pills, language tags, #code badges, filter chips, buttons,
// cards and the segmented control. Every control meets the 44 pt (iOS) / 48 dp (Android) touch target, with hitSlop where it looks smaller.
import type { ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { Check } from 'lucide-react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { BADGE_MAX_FONT_SCALE, HIT, radius, space, type, type LanguageCode } from '@/theme/tokens';

export const MIN_HIT = Platform.OS === 'ios' ? HIT.ios : HIT.android;
const slopFor = (visual: number) => {
  const pad = Math.max(0, Math.ceil((MIN_HIT - visual) / 2));
  return { top: pad, bottom: pad, left: pad, right: pad };
};

// ---- Status pill: ● Synced / ● 2 queued / ● Offline / ● Draft / CAPS ----

export type Tone = 'ok' | 'warn' | 'danger' | 'neutral' | 'accent';

export function useTone(tone: Tone): { fg: string; bg: string; dot: string } {
  const t = useTheme();
  switch (tone) {
    case 'ok':
      return { fg: t.okText, bg: t.okSoft, dot: t.ok };
    case 'warn':
      return { fg: t.warnText, bg: t.warnSoft, dot: t.warn };
    case 'danger':
      return { fg: t.dangerText, bg: t.dangerSoft, dot: t.danger };
    case 'accent':
      return { fg: t.accentText, bg: t.accentSoft, dot: t.accent };
    default:
      return { fg: t.textMuted, bg: t.input, dot: t.textMuted };
  }
}

export function StatusPill({ tone, label, dot = true, accessibilityLabel }: { tone: Tone; label: string; dot?: boolean; accessibilityLabel?: string }) {
  const c = useTone(tone);
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]} accessible accessibilityLabel={accessibilityLabel ?? label}>
      {dot ? <View style={[styles.dot, { backgroundColor: c.dot }]} /> : null}
      <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.pillText, { color: c.fg }]}>
        {label}
      </Text>
    </View>
  );
}

// ---- Language tag (EN / TL / CEB), #code badge, Key chip ----

const LANGUAGE_WORD: Record<LanguageCode, string> = { EN: 'English', TL: 'Tagalog', CEB: 'Cebuano' };

export function LangTag({ code }: { code: LanguageCode }) {
  const t = useTheme();
  const tone = t.lang[code];
  return (
    <View style={[styles.tag, { backgroundColor: tone.bg }]} accessible accessibilityLabel={LANGUAGE_WORD[code]}>
      <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.tagText, { color: tone.fg }]}>
        {code}
      </Text>
    </View>
  );
}

export function CodeBadge({ code }: { code: string }) {
  const t = useTheme();
  const spoken = code.startsWith('#') ? `Hymnal number ${code.slice(1)}` : `Hymnal ${code}`;
  return (
    <View style={[styles.tag, { backgroundColor: t.badge.bg, borderColor: t.badge.border, borderWidth: 1 }]} accessible accessibilityLabel={spoken}>
      <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.tagText, { color: t.badge.fg }]}>
        {code}
      </Text>
    </View>
  );
}

export function KeyChip({ musicalKey }: { musicalKey: string }) {
  const t = useTheme();
  return (
    <View style={[styles.tag, { borderColor: t.keyChip.border, borderWidth: 1 }]} accessible accessibilityLabel={`Key ${musicalKey}`}>
      <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.tagText, { color: t.keyChip.fg, fontWeight: '600' }]}>
        Key {musicalKey}
      </Text>
    </View>
  );
}

// ---- Filter chip ----

export function Chip({ label, active, onPress, accessibilityLabel }: { label: string; active: boolean; onPress: () => void; accessibilityLabel?: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={slopFor(32)}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: active ? t.accent : t.card, borderColor: active ? t.accent : t.border, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.chipText, { color: active ? t.onAccent : t.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

// ---- Buttons ----

interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  icon?: ReactNode;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}

export function PrimaryButton({ label, icon, busy, disabled, style, compact, ...rest }: ButtonProps) {
  const t = useTheme();
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(busy) }}
      disabled={off}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: t.accent, opacity: off ? 0.5 : pressed ? 0.85 : 1 },
        style,
      ]}
      {...rest}
    >
      {busy ? <ActivityIndicator color={t.onAccent} /> : icon}
      <Text numberOfLines={compact ? 1 : undefined} adjustsFontSizeToFit={compact} style={[styles.buttonText, compact && styles.buttonTextCompact, { color: t.onAccent }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function OutlineButton({ label, icon, busy, disabled, style, compact, tone = 'neutral', ...rest }: ButtonProps & { tone?: 'neutral' | 'accent' }) {
  const t = useTheme();
  const off = disabled || busy;
  const fg = tone === 'accent' ? t.accentText : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(busy) }}
      disabled={off}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: tone === 'accent' ? t.accentSoft : t.card, borderWidth: 1, borderColor: tone === 'accent' ? t.accent : t.borderStrong, opacity: off ? 0.5 : pressed ? 0.8 : 1 },
        style,
      ]}
      {...rest}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon}
      <Text numberOfLines={compact ? 1 : undefined} adjustsFontSizeToFit={compact} style={[styles.buttonText, compact && styles.buttonTextCompact, { color: fg }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The amber-outlined pill for a plan's version (screens 04, 07, 09). The server keeps a save time, not a number, so that is what it shows. */
export function VersionPill({ label, accessibilityLabel, tone = 'accent' }: { label: string; accessibilityLabel?: string; tone?: 'accent' | 'neutral' }) {
  const t = useTheme();
  const colour = tone === 'accent' ? { borderColor: t.accent, color: t.accentText } : { borderColor: t.borderStrong, color: t.text };
  return (
    <View style={[styles.pill, styles.version, { borderColor: colour.borderColor }]} accessible accessibilityLabel={accessibilityLabel ?? label}>
      <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} numberOfLines={1} style={[styles.pillText, { color: colour.color }]}>
        {label}
      </Text>
    </View>
  );
}

/**
 * A round icon button. 'filled' is the solid amber "+" of a screen header, 'soft' the dark-amber one with an amber outline on a song row,
 * 'neutral' a plain surface (Duplicate on the tablet). Always has an accessibility label.
 */
export function RoundButton({
  icon,
  label,
  onPress,
  size = 40,
  tone = 'filled',
  disabled,
  busy,
}: {
  icon: ReactNode;
  label: string;
  onPress: () => void;
  size?: number;
  tone?: 'filled' | 'soft' | 'neutral';
  disabled?: boolean;
  busy?: boolean;
}) {
  const t = useTheme();
  const fill = { filled: t.accent, soft: t.accentSoft, neutral: t.input }[tone];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      hitSlop={slopFor(size)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled || busy), busy: Boolean(busy) }}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: fill,
          borderWidth: tone === 'filled' ? 0 : 1,
          borderColor: tone === 'soft' ? t.accent : t.border,
          opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {busy ? <ActivityIndicator color={tone === 'filled' ? t.onAccent : t.text} /> : icon}
    </Pressable>
  );
}

// ---- Card ----

export function Card({ children, style, dashed }: { children: ReactNode; style?: StyleProp<ViewStyle>; dashed?: boolean }) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: dashed ? 'transparent' : t.card, borderColor: dashed ? t.borderStrong : t.border, borderStyle: dashed ? 'dashed' : 'solid' },
        t.name === 'light' && !dashed ? styles.lightShadow : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

// ---- Segmented control (Planner | Booth Sync, Auto | Dark | Light) ----

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: readonly { value: T; label: string; check?: boolean }[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={accessibilityLabel} style={[styles.segmented, { backgroundColor: t.input, borderColor: t.border }]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.label}
            style={[styles.segment, active && { backgroundColor: t.accent }]}
          >
            {active && option.check ? <Check size={15} color={t.onAccent} strokeWidth={2.5} /> : null}
            <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.segmentText, { color: active ? t.onAccent : t.textMuted }]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---- Section label ----

export function SectionLabel({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Text accessibilityRole="header" style={[type.caption, { color: t.textMuted, marginBottom: space.sm, marginTop: space.lg }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  version: { borderWidth: 1, paddingHorizontal: 10, alignSelf: 'center' },
  pillText: { fontSize: 11, lineHeight: 14, fontWeight: '700' },
  tag: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, alignSelf: 'center' },
  tagText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', letterSpacing: 0.3 },
  chip: { paddingHorizontal: 14, height: 32, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontSize: 13, fontWeight: '600' },
  button: {
    minHeight: MIN_HIT + 4,
    borderRadius: radius.button,
    paddingHorizontal: space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  buttonCompact: { minHeight: MIN_HIT, paddingHorizontal: space.lg },
  buttonText: { fontSize: 16, fontWeight: '700' },
  buttonTextCompact: { fontSize: 14, flexShrink: 1 },
  card: { borderRadius: radius.card, borderWidth: 1, padding: space.lg },
  lightShadow: { shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  segmented: { flexDirection: 'row', borderRadius: radius.pill, borderWidth: 1, padding: 3 },
  segment: { flex: 1, minHeight: MIN_HIT - 4, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  segmentText: { fontSize: 14, fontWeight: '700' },
});
