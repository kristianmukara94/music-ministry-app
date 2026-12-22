// The root: providers, start-up from the offline copy, the sign-in gate, and the triggers that keep data fresh (coming back online, returning to
// the app). The splash screen stays up until the offline copy is loaded, so the first screen already has data.
import { useEffect } from 'react';
import { AppState, View } from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import NetInfo from '@react-native-community/netinfo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { Toaster } from '@/components/Toaster';
import { useAutoUpdate } from '@/lib/updates';
import { checkHealth, hydrate, setOnline, syncNow, useApp } from '@/state/app';

export { ErrorBoundary } from '@/components/ErrorBoundary';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const ready = useApp((s) => s.ready);
  // Before the listener below, so a restart into an update comes before the sync on return.
  useAutoUpdate();

  useEffect(() => {
    void hydrate();
    void checkHealth();
  }, []);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  useEffect(
    () =>
      NetInfo.addEventListener((state) => {
        setOnline(state.isConnected === null ? null : Boolean(state.isConnected) && state.isInternetReachable !== false);
      }),
    [],
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      void checkHealth();
      void syncNow({ quiet: true });
    });
    return () => sub.remove();
  }, []);

  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Root />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function Root() {
  const t = useTheme();
  const session = useApp((s) => s.session);
  const unlocked = useApp((s) => s.unlocked);
  const signedIn = Boolean(session && unlocked);
  const mustChange = signedIn && Boolean(session?.user.mustChangePassword);
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      <StatusBar style={t.name === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.canvas } }}>
        <Stack.Protected guard={signedIn && !mustChange}>
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
        {/* Required after a temporary password; otherwise reached from More. */}
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="change-password" options={{ gestureEnabled: !mustChange }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
      <Toaster />
    </View>
  );
}
