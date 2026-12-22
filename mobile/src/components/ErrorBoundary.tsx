// Shown instead of a screen that crashed, with a way back. Exported from app/_layout.tsx, so Expo Router wraps every route in it. The error
// itself is only logged in development builds; people see a plain sentence.
import { Text, View } from 'react-native';
import { TriangleAlert } from 'lucide-react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { space, type } from '@/theme/tokens';
import { PrimaryButton } from './primitives';

export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const t = useTheme();
  if (__DEV__) console.warn('[screen error]', error.name, error.message);
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, alignItems: 'center', justifyContent: 'center', padding: space.xxl, gap: space.lg }}>
      <TriangleAlert size={36} color={t.warn} />
      <Text accessibilityRole="header" style={[type.title, { color: t.text, textAlign: 'center' }]}>
        This screen ran into a problem
      </Text>
      <Text style={[type.body, { color: t.textMuted, textAlign: 'center' }]}>
        Your plans and unsent changes are safe on this phone. Try again, and if it keeps happening, restart the app.
      </Text>
      <PrimaryButton label="Try again" onPress={() => void retry()} style={{ alignSelf: 'stretch' }} />
    </View>
  );
}
