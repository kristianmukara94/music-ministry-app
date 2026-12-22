import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme, useWindowDimensions } from 'react-native';
import { useApp } from '@/state/app';
import { palettes, resolveTheme, SPLIT_BREAKPOINT, type Palette } from './tokens';

const ThemeContext = createContext<Palette>(palettes.dark);

/** The palette for the stored preference (Auto follows the OS). */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const pref = useApp((s) => s.themePref);
  const palette = useMemo(() => palettes[resolveTheme(pref, scheme)], [pref, scheme]);
  return <ThemeContext.Provider value={palette}>{children}</ThemeContext.Provider>;
}

export const useTheme = (): Palette => useContext(ThemeContext);

/** True on a tablet-width window (iPad, Android tablet, foldable open): navigation rail and two panes instead of the tab bar. */
export function useIsSplit(): boolean {
  const { width } = useWindowDimensions();
  return width >= SPLIT_BREAKPOINT;
}
