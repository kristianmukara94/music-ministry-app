// The app's colour, type and spacing tokens: Obsidian Dark (default) and Light, from the approved design (design-reference/APCCMMA.png and
// the brief's hex values). Every text/background pair is checked for WCAG contrast by __tests__/theme-contrast.test.ts, so a change that
// drops a pair below 4.5:1 fails the suite. Status colours have separate "text" tones where the fill tone would not reach 4.5:1 as text.
import { blend } from './contrast';

export type ThemeName = 'dark' | 'light';
export type ThemePreference = 'auto' | ThemeName;
export type LanguageCode = 'EN' | 'TL' | 'CEB';

export interface TagTone {
  fg: string;
  bg: string;
}

export interface Palette {
  name: ThemeName;
  canvas: string;
  card: string;
  input: string;
  pressed: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  accent: string;
  onAccent: string;
  /** Accent used as text or an icon on canvas/card. */
  accentText: string;
  accentSoft: string;
  ok: string;
  okText: string;
  okSoft: string;
  warn: string;
  warnText: string;
  warnSoft: string;
  danger: string;
  dangerText: string;
  dangerSoft: string;
  lang: Record<LanguageCode, TagTone>;
  /** The songbook-number badge (#195): amber outline, faint amber fill. */
  badge: { fg: string; bg: string; border: string };
  /** The "Key D" chip: neutral outline. */
  keyChip: { fg: string; border: string };
  /** The liturgical colour dot on a Plans card, one per season chip. A graphic, not text: 3:1 on card and pressed. */
  season: Record<'advent' | 'christmas' | 'ordinary' | 'lent' | 'easter', string>;
  tabBar: string;
  tabBarBorder: string;
  scrim: string;
  shadow: string;
  diffAdd: string;
  diffRemove: string;
}

const DARK_CARD = '#17171A';
const LIGHT_CARD = '#FFFFFF';

export const dark: Palette = {
  name: 'dark',
  canvas: '#0F0F0F',
  card: DARK_CARD,
  input: '#1F1F23',
  pressed: '#26262B',
  border: '#2A2A2E',
  borderStrong: '#3F3F46',
  text: '#F4F4F5',
  textMuted: '#A1A1AA',
  accent: '#F5A623',
  onAccent: '#111113',
  accentText: '#F5A623',
  accentSoft: blend('#F5A623', 0.16, DARK_CARD),
  ok: '#22C55E',
  okText: '#4ADE80',
  okSoft: blend('#22C55E', 0.14, DARK_CARD),
  warn: '#F59E0B',
  warnText: '#FBBF24',
  warnSoft: blend('#F59E0B', 0.14, DARK_CARD),
  danger: '#EF4444',
  dangerText: '#F87171',
  dangerSoft: blend('#EF4444', 0.14, DARK_CARD),
  lang: {
    CEB: { fg: '#B4C3E6', bg: '#1E2433' },
    TL: { fg: '#9ED9C6', bg: '#16302A' },
    EN: { fg: '#9CC8FF', bg: '#152638' },
  },
  badge: { fg: '#F5A623', bg: blend('#F5A623', 0.1, DARK_CARD), border: '#F5A623' },
  keyChip: { fg: '#D4D4D8', border: '#3F3F46' },
  season: { advent: '#A78BFA', christmas: '#EBD58A', ordinary: '#7DAE8B', lent: '#A78BFA', easter: '#EBD58A' },
  tabBar: 'rgba(23,23,26,0.96)',
  tabBarBorder: 'rgba(255,255,255,0.08)',
  scrim: 'rgba(0,0,0,0.6)',
  shadow: '#000000',
  diffAdd: '#22C55E',
  diffRemove: '#EF4444',
};

export const light: Palette = {
  name: 'light',
  canvas: '#F8F8F7',
  card: LIGHT_CARD,
  input: '#F1F1F0',
  pressed: '#EDEDEB',
  border: '#E4E4E7',
  borderStrong: '#C4C4CC',
  text: '#111113',
  textMuted: '#52525B',
  accent: '#9A5A00',
  onAccent: '#FFFFFF',
  accentText: '#9A5A00',
  accentSoft: blend('#9A5A00', 0.1, LIGHT_CARD),
  ok: '#16A34A',
  okText: '#166534',
  okSoft: blend('#16A34A', 0.12, LIGHT_CARD),
  warn: '#D97706',
  warnText: '#8A4B08',
  warnSoft: blend('#D97706', 0.12, LIGHT_CARD),
  danger: '#DC2626',
  dangerText: '#B91C1C',
  dangerSoft: blend('#DC2626', 0.1, LIGHT_CARD),
  lang: {
    CEB: { fg: '#3A4766', bg: '#E4E9F3' },
    TL: { fg: '#1D5C4F', bg: '#DCEFE9' },
    EN: { fg: '#1E4FB4', bg: '#E1EBFB' },
  },
  badge: { fg: '#9A5A00', bg: blend('#9A5A00', 0.1, LIGHT_CARD), border: '#9A5A00' },
  keyChip: { fg: '#3F3F46', border: '#C4C4CC' },
  season: { advent: '#6D4BC4', christmas: '#A07C1C', ordinary: '#4F7A5C', lent: '#6D4BC4', easter: '#A07C1C' },
  tabBar: 'rgba(255,255,255,0.97)',
  tabBarBorder: 'rgba(0,0,0,0.08)',
  scrim: 'rgba(17,17,19,0.4)',
  shadow: '#000000',
  diffAdd: '#16A34A',
  diffRemove: '#DC2626',
};

export const palettes: Record<ThemeName, Palette> = { dark, light };

/** The palette for a stored preference and the OS scheme. Auto follows the OS; an unknown OS scheme is Obsidian Dark, the default. */
export function resolveTheme(preference: ThemePreference, systemScheme: string | null | undefined): ThemeName {
  if (preference === 'dark' || preference === 'light') return preference;
  return systemScheme === 'light' ? 'light' : 'dark';
}

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radius = { pill: 999, chip: 14, input: 14, card: 16, sheet: 28, button: 999, tile: 14 } as const;

/** Minimum touch target: 44 pt on iOS, 48 dp on Android (applied with Platform.select where used). */
export const HIT = { ios: 44, android: 48 } as const;

/** Type scale (size / line height). Text scales with the OS setting; badges and tab labels cap at 1.6x so they stay inside their pill. */
export const type = {
  largeTitle: { fontSize: 32, lineHeight: 38, fontWeight: '800' as const, letterSpacing: -0.4 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '700' as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  callout: { fontSize: 15, lineHeight: 20, fontWeight: '500' as const },
  caption: { fontSize: 13, lineHeight: 17, fontWeight: '500' as const },
  micro: { fontSize: 11, lineHeight: 14, fontWeight: '700' as const },
} as const;

export const BADGE_MAX_FONT_SCALE = 1.6;
/** Width from which the app swaps the bottom tab bar for the navigation rail and shows two panes. */
export const SPLIT_BREAKPOINT = 768;
