// What the app keeps, where, and what it never collects. Plain words, matching the App Store privacy manifest and the Play Data safety form
// described in RELEASE_CHECKLIST.md.
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { ChevronLeft, ExternalLink } from 'lucide-react-native';
import { PRIVACY_URL } from '@/config';
import { useTheme } from '@/theme/ThemeProvider';
import { space, type } from '@/theme/tokens';
import { Card, MIN_HIT, OutlineButton } from '@/components/primitives';
import { useBottomSpace } from '@/components/TabChrome';

const SECTIONS: readonly { title: string; body: string }[] = [
  {
    title: 'What is kept on this phone',
    body: 'Your church’s plans and sessions, the song list (titles, songbook numbers, categories, languages and keys, never lyrics), changes not sent yet, and a short sync log. They are there so the app works offline.',
  },
  {
    title: 'Your sign-in',
    body: 'The app keeps your sign-in in the phone’s secure storage (the iOS Keychain or the Android Keystore), only on this device. Your password is never stored. A sign-in lasts 12 hours, or 30 days with Stay signed in.',
  },
  {
    title: 'Face ID and fingerprint',
    body: 'The phone checks your face or fingerprint itself. The app only learns whether the check passed; it never sees or sends biometric data.',
  },
  {
    title: 'What is sent',
    body: 'Only what the planner needs: your username and password when you sign in, and the plans you make or change. All of it goes to your parish’s APCCMMA website over an encrypted connection.',
  },
  {
    title: 'App updates',
    body: 'The app asks Expo, the service that delivers its updates, whether a newer version is ready. That request says which version you have and the kind of phone, and carries nothing about you, your church or your plans.',
  },
  {
    title: 'What is never collected',
    body: 'No advertising, no tracking, no analytics, no location, contacts, photos, microphone or camera.',
  },
  {
    title: 'Removing your data',
    body: 'Sign out removes your church’s data and your sign-in from this phone. To remove your account, ask your parish admin.',
  },
];

export default function PrivacyScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  return (
    <ScrollView style={{ backgroundColor: t.canvas }} contentContainerStyle={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, paddingBottom: bottom }}>
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/more'))}
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={8}
        style={[styles.back, { borderColor: t.border, backgroundColor: t.card }]}
      >
        <ChevronLeft size={22} color={t.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[type.largeTitle, { color: t.text, marginTop: space.lg, marginBottom: space.md }]}>
        Privacy
      </Text>
      <View style={{ gap: space.md }}>
        {SECTIONS.map((s) => (
          <Card key={s.title}>
            <Text accessibilityRole="header" style={[type.headline, { color: t.text }]}>
              {s.title}
            </Text>
            <Text style={[type.body, { color: t.textMuted, marginTop: space.xs }]}>{s.body}</Text>
          </Card>
        ))}
      </View>
      {PRIVACY_URL ? (
        <OutlineButton
          label="Full privacy policy"
          icon={<ExternalLink size={18} color={t.text} />}
          onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL ?? '')}
          style={{ marginTop: space.xl }}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  back: { width: MIN_HIT, height: MIN_HIT, borderRadius: MIN_HIT / 2, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
