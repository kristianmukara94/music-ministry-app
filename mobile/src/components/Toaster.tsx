// Shows the toasts from state/toast.ts above the tab bar. Non-blocking: touches pass through except on the toast itself.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react-native';
import { dismissToast, useToasts, type ToastTone } from '@/state/toast';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const color = (tone: ToastTone) => (tone === 'success' ? t.ok : tone === 'warning' ? t.warn : tone === 'error' ? t.danger : t.accent);
  const Icon = (tone: ToastTone) => (tone === 'success' ? CircleCheck : tone === 'warning' ? TriangleAlert : tone === 'error' ? CircleAlert : Info);
  if (!toasts.length) return null;
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { justifyContent: 'flex-start', paddingTop: insets.top + space.sm }]}>
      {toasts.map((toast) => {
        const Glyph = Icon(toast.tone);
        return (
          <Pressable
            key={toast.id}
            onPress={() => dismissToast(toast.id)}
            accessibilityRole="alert"
            accessibilityLabel={toast.message}
            accessibilityHint="Tap to dismiss"
            style={[styles.toast, { backgroundColor: t.card, borderColor: t.border, shadowColor: t.shadow }]}
          >
            <Glyph size={18} color={color(toast.tone)} />
            <Text style={[styles.text, { color: t.text }]}>{toast.message}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    alignSelf: 'center',
    maxWidth: 520,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  text: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
});
