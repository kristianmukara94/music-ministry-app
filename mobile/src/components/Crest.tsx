// The APCCMMA mark: a shield with a cross, in a rounded square with a dark-amber border (screens 01, 02, 09). Vector, so it is sharp at any size.
import Svg, { Path } from 'react-native-svg';
import { View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';

// scripts/make-icons.mjs draws the launcher icons from these same two paths.
export const SHIELD_PATH = 'M12 2.5 4.5 5.4v6.1c0 4.6 3.1 8.7 7.5 10 4.4-1.3 7.5-5.4 7.5-10V5.4L12 2.5Z';
export const CROSS_PATH = 'M12 7.5v8M8.75 10.75h6.5';

export function Crest({ size = 52, framed = true }: { size?: number; framed?: boolean }) {
  const t = useTheme();
  const icon = Math.round(size * (framed ? 0.5 : 1));
  const glyph = (
    <Svg width={icon} height={icon} viewBox="0 0 24 24" accessible={false}>
      <Path d={SHIELD_PATH} fill="none" stroke={t.accent} strokeWidth={1.9} strokeLinejoin="round" />
      <Path d={CROSS_PATH} stroke={t.accent} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
  if (!framed) return glyph;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="APCCMMA"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.27),
        borderWidth: 1,
        borderColor: t.name === 'dark' ? '#3A2A0E' : '#E7D3B3',
        backgroundColor: t.name === 'dark' ? '#1A1712' : '#FFF8EC',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {glyph}
    </View>
  );
}
