// A bottom sheet with a grab handle (screen 06 "Add to plan"). A native modal, so VoiceOver/TalkBack keep focus inside it and the Android back
// gesture closes it. Tapping the dimmed area closes it too.
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.anchor}>
        {/* Behind the whole window, so the dimming also covers the rounded corners and, on a tablet, both sides of the sheet. */}
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim }]} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: t.card, borderColor: t.border, paddingBottom: Math.max(insets.bottom, space.lg) + space.sm }]}
        >
          <View style={[styles.handle, { backgroundColor: t.borderStrong }]} accessible={false} />
          <Text accessibilityRole="header" style={[type.title, { color: t.text, marginBottom: space.md }]}>
            {title}
          </Text>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  anchor: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: space.xl,
    paddingTop: space.sm,
    maxHeight: '88%',
    // On a tablet the sheet stays a readable column instead of stretching across the screen.
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  handle: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: space.md },
});
