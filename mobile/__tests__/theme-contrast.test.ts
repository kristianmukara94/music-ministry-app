// Every text colour the screens put on a background meets WCAG AA (4.5:1 for text), in both themes. Icons and the amber accent used as a
// control meet 3:1. The pairs are the ones the components actually draw (see src/components).
import { contrastRatio } from '@/theme/contrast';
import { dark, light, resolveTheme, type Palette } from '@/theme/tokens';

type Pair = [label: string, fg: string, bg: string];

function textPairs(p: Palette): Pair[] {
  const surfaces: [string, string][] = [
    ['canvas', p.canvas],
    ['card', p.card],
    ['input', p.input],
    ['pressed', p.pressed],
  ];
  return [
    ...surfaces.flatMap(([name, bg]): Pair[] => [
      [`text on ${name}`, p.text, bg],
      [`textMuted on ${name}`, p.textMuted, bg],
    ]),
    ['accentText on canvas', p.accentText, p.canvas],
    ['accentText on card', p.accentText, p.card],
    ['accentText on pressed (plan date while held)', p.accentText, p.pressed],
    ['dangerText on pressed (Delete while held)', p.dangerText, p.pressed],
    ['accentText on accentSoft', p.accentText, p.accentSoft],
    ['text on accentSoft (selected row)', p.text, p.accentSoft],
    ['onAccent on accent (buttons, active chips)', p.onAccent, p.accent],
    ['okText on okSoft (Synced pill)', p.okText, p.okSoft],
    ['okText on card', p.okText, p.card],
    ['warnText on warnSoft (queued pill, notices)', p.warnText, p.warnSoft],
    ['warnText on card', p.warnText, p.card],
    ['dangerText on dangerSoft', p.dangerText, p.dangerSoft],
    ['dangerText on card', p.dangerText, p.card],
    ['dangerText on canvas (sign out)', p.dangerText, p.canvas],
    ['textMuted on input (neutral pill)', p.textMuted, p.input],
    ['badge on badge background (#195)', p.badge.fg, p.badge.bg],
    ['keyChip text on card', p.keyChip.fg, p.card],
    ...(['EN', 'TL', 'CEB'] as const).map((code): Pair => [`${code} tag`, p.lang[code].fg, p.lang[code].bg]),
  ];
}

function controlPairs(p: Palette): Pair[] {
  return [
    ['accent control on canvas', p.accent, p.canvas],
    ['accent control on card', p.accent, p.card],
    ['badge outline on card', p.badge.border, p.card],
    ['queued dot on the tab bar', p.warn, p.card],
    ['conflict dot on the tab bar', p.danger, p.card],
    ...Object.entries(p.season).flatMap(([name, colour]): Pair[] => [
      [`${name} dot on card`, colour, p.card],
      [`${name} dot on pressed`, colour, p.pressed],
    ]),
  ];
}

describe.each([
  ['Obsidian dark', dark],
  ['light', light],
])('%s theme', (_name, palette) => {
  test.each(textPairs(palette))('%s is at least 4.5:1', (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  test.each(controlPairs(palette))('%s is at least 3:1', (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(3);
  });
});

test('the brief’s exact colours are the dark theme’s base colours', () => {
  expect(dark).toMatchObject({ canvas: '#0F0F0F', card: '#17171A', input: '#1F1F23', border: '#2A2A2E', text: '#F4F4F5', textMuted: '#A1A1AA', accent: '#F5A623' });
  expect(dark).toMatchObject({ ok: '#22C55E', warn: '#F59E0B', danger: '#EF4444' });
  expect(light).toMatchObject({ canvas: '#F8F8F7', card: '#FFFFFF', border: '#E4E4E7', accent: '#9A5A00', text: '#111113', textMuted: '#52525B' });
});

test('Auto follows the phone, and an unknown setting is Obsidian dark', () => {
  expect(resolveTheme('auto', 'light')).toBe('light');
  expect(resolveTheme('auto', 'dark')).toBe('dark');
  expect(resolveTheme('auto', null)).toBe('dark');
  expect(resolveTheme('light', 'dark')).toBe('light');
  expect(resolveTheme('dark', 'light')).toBe('dark');
});

test('contrast is computed as WCAG defines it', () => {
  expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
  expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
});
