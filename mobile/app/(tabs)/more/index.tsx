// More (screen 08): appearance (Auto / Dark / Light), Face ID, the church code (copy, change), what stays on the booth laptop, privacy, change
// password, sign out (with a warning when changes have not reached the website) and the versions.
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import { ArrowUpDown, Bell, BookMarked, ChevronRight, Copy, Fingerprint, KeyRound, Laptop, LayoutGrid, Lock, LogOut, RefreshCw, ScanFace, Shield, SquarePlay } from 'lucide-react-native';
import { APP_VERSION } from '@/config';
import { biometricSupport, unlockWithBiometrics, type BiometricSupport } from '@/lib/auth/biometric';
import { formatChurchCode } from '@/lib/auth/deepLink';
import { haptic } from '@/lib/haptics';
import { stampOf } from '@/lib/time';
import { restartIntoUpdate } from '@/lib/updates';
import { setBiometricEnabled, setSavedChurchCode, setThemePref, signOut, useApp } from '@/state/app';
import { useDrafts } from '@/state/drafts';
import { showToast } from '@/state/toast';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type, type ThemePreference } from '@/theme/tokens';
import { ScreenHeader } from '@/components/layout';
import { Card, MIN_HIT, PrimaryButton, Segmented } from '@/components/primitives';
import { Sheet } from '@/components/Sheet';
import { useBottomSpace } from '@/components/TabChrome';

const THEMES: readonly { value: ThemePreference; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

/** The booth laptop's tools. Shown so planners know where they are; the phone does not run them. */
const LAPTOP_TOOLS = [
  { label: 'Content Hub', Icon: LayoutGrid },
  { label: 'Transpose', Icon: ArrowUpDown },
  { label: 'Alerts', Icon: Bell },
  { label: 'Bible', Icon: BookMarked },
  { label: 'Media', Icon: SquarePlay },
] as const;

const ROLE_NAMES: Record<string, string> = { admin: 'Admin', planner: 'Planner', viewer: 'Viewer' };

export default function MoreScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const session = useApp((s) => s.session);
  const themePref = useApp((s) => s.themePref);
  const biometricEnabled = useApp((s) => s.biometricEnabled);
  const savedCode = useApp((s) => s.savedChurchCode);
  const outboxCount = useApp((s) => s.outbox.length);
  const desktopVersion = useApp((s) => s.health.version);
  const draftCount = useDrafts((s) => Object.keys(s.drafts).length);
  const { isUpdatePending } = Updates.useUpdates();
  const [bio, setBio] = useState<BiometricSupport | null>(null);
  const [editingCode, setEditingCode] = useState(false);

  useEffect(() => {
    void biometricSupport().then(setBio);
  }, []);

  const code = session?.churchCode || savedCode || '';

  const toggleBiometric = async (on: boolean) => {
    if (!on) return setBiometricEnabled(false);
    // Turning it on proves the person can pass the check, so they are never locked out by a setting they could not use.
    if (await unlockWithBiometrics(`Turn on ${bio?.label ?? 'biometric'} unlock`)) {
      await setBiometricEnabled(true);
      haptic.success();
    }
  };

  // Unsaved edits are kept on the phone and come back after the restart.
  const openUpdate = async () => {
    if (!(await restartIntoUpdate())) showToast('The update opens the next time you start the app.', 'info');
  };

  const copyCode = async () => {
    await Clipboard.setStringAsync(code);
    haptic.select();
    showToast('Church code copied', 'success');
  };

  const confirmSignOut = () => {
    const unsent = outboxCount + draftCount;
    const message = unsent
      ? `${unsent} change${unsent === 1 ? ' is' : 's are'} not on the website yet. Signing out deletes ${unsent === 1 ? 'it' : 'them'} from this phone. Open Sync and push first to keep ${unsent === 1 ? 'it' : 'them'}.`
      : 'The plans and songs saved on this phone for offline use are removed. They come back when you sign in again.';
    Alert.alert(unsent ? 'Sign out and lose changes?' : 'Sign out?', message, [
      { text: 'Cancel', style: 'cancel' },
      ...(unsent ? [{ text: 'Open Sync', onPress: () => router.navigate('/sync') }] : []),
      { text: 'Sign out', style: 'destructive' as const, onPress: () => void signOut() },
    ]);
  };

  return (
    <ScrollView style={{ backgroundColor: t.canvas }} contentContainerStyle={{ paddingTop: insets.top, paddingHorizontal: space.lg, paddingBottom: bottom }}>
      <ScreenHeader title="More" />

      {isUpdatePending ? (
        <Card style={styles.list}>
          <LinkRow icon={<RefreshCw size={18} color={t.accentText} />} label="Update ready. Restart now" onPress={() => void openUpdate()} />
        </Card>
      ) : null}

      <Segmented options={THEMES} value={themePref} onChange={(v) => void setThemePref(v)} accessibilityLabel="Appearance" />

      <Card style={styles.list}>
        <View style={styles.row}>
          <IconTile>{bio?.kind === 'fingerprint' ? <Fingerprint size={18} color={t.accentText} /> : <ScanFace size={18} color={t.accentText} />}</IconTile>
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: t.text }]}>{bio?.label ?? 'Biometrics'}</Text>
            {bio && !bio.available ? <Text style={[type.caption, { color: t.textMuted }]}>Set it up in the phone’s settings first.</Text> : null}
          </View>
          <Switch
            value={biometricEnabled}
            disabled={!bio?.available}
            onValueChange={(on) => void toggleBiometric(on)}
            trackColor={{ true: t.ok, false: t.borderStrong }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={t.borderStrong}
            accessibilityLabel={`${bio?.label ?? 'Biometric'} unlock`}
            accessibilityHint="Opens the app without your password while your sign-in lasts"
          />
        </View>
        <Divider />
        <View style={styles.row}>
          <Pressable
            onPress={() => setEditingCode(true)}
            accessibilityRole="button"
            accessibilityLabel={code ? `Church code ${code.split('').join(' ')}` : 'No church code'}
            accessibilityHint="Changes the saved church code"
            style={({ pressed }) => [styles.rowMain, { opacity: pressed ? 0.7 : 1 }]}
          >
            <IconTile>
              <KeyRound size={18} color={t.accentText} />
            </IconTile>
            <Text style={[type.bodyStrong, { color: code ? t.text : t.textMuted, flex: 1, letterSpacing: code ? 0.5 : 0 }]}>{code || 'Add church code'}</Text>
          </Pressable>
          {code ? (
            <Pressable onPress={() => void copyCode()} accessibilityRole="button" accessibilityLabel="Copy church code" style={styles.iconHit}>
              <Copy size={18} color={t.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </Card>

      <Card style={styles.section}>
        <View style={styles.cardHead}>
          <Laptop size={19} color={t.accentText} />
          <Text accessibilityRole="header" style={[type.bodyStrong, { color: t.text }]}>
            Laptop App
          </Text>
        </View>
        <View
          style={{ gap: space.sm }}
          accessible
          accessibilityLabel={`Laptop App: ${LAPTOP_TOOLS.map((x) => x.label).join(', ')}. These are used on the church laptop, not on the phone.`}
        >
          {[LAPTOP_TOOLS.slice(0, 3), LAPTOP_TOOLS.slice(3)].map((tools, i) => (
            <View key={i} style={styles.tools}>
              {tools.map(({ label, Icon }) => (
                <View key={label} style={[styles.tool, { backgroundColor: t.input, borderColor: t.border }]}>
                  <Icon size={19} color={t.accentText} />
                  <Text style={[type.caption, { color: t.text, fontWeight: '600' }]} numberOfLines={1} adjustsFontSizeToFit>
                    {label}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
        <Text style={[type.caption, { color: t.textMuted, marginTop: space.md }]}>Only on the church laptop. Plans made here reach it with the next sync.</Text>
      </Card>

      <Card style={styles.list}>
        <LinkRow icon={<Shield size={18} color={t.accentText} />} label="Privacy" onPress={() => router.push('/more/privacy')} />
        <Divider />
        <LinkRow icon={<Lock size={18} color={t.accentText} />} label="Change password" onPress={() => router.push('/change-password')} />
        <Divider />
        <Pressable onPress={confirmSignOut} accessibilityRole="button" accessibilityLabel="Sign out" style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}>
          <IconTile>
            <LogOut size={18} color={t.dangerText} />
          </IconTile>
          <Text style={[type.bodyStrong, { color: t.dangerText, flex: 1 }]}>Sign out</Text>
        </Pressable>
      </Card>

      {session ? (
        <Text style={[type.caption, styles.footer, { color: t.textMuted }]}>
          {[session.user.displayName || session.user.username, ROLE_NAMES[session.user.role] ?? session.user.role, session.churchName].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      <Text style={[type.caption, styles.version, { color: t.textMuted }]}>
        v{APP_VERSION}
        {Updates.isEmbeddedLaunch || !Updates.createdAt ? '' : ` · Updated ${stampOf(Updates.createdAt.toISOString())}`}
        {desktopVersion ? ` · Laptop v${desktopVersion.replace(/^v/i, '')}` : ''}
      </Text>

      <ChurchCodeSheet
        visible={editingCode}
        initial={savedCode ?? ''}
        onClose={() => setEditingCode(false)}
        onSave={async (next) => {
          await setSavedChurchCode(next);
          setEditingCode(false);
          showToast('Saved. It is used the next time you sign in.', 'success');
        }}
      />
    </ScrollView>
  );
}

function Divider() {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />;
}

/** The small rounded square behind a row's icon (screen 08). */
function IconTile({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={[styles.iconTile, { backgroundColor: t.input }]}>{children}</View>;
}

function LinkRow({ icon, label, onPress }: { icon: ReactNode; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}>
      <IconTile>{icon}</IconTile>
      <Text style={[type.bodyStrong, { color: t.text, flex: 1 }]}>{label}</Text>
      <ChevronRight size={18} color={t.textMuted} />
    </Pressable>
  );
}

function ChurchCodeSheet({ visible, initial, onClose, onSave }: { visible: boolean; initial: string; onClose: () => void; onSave: (code: string) => Promise<void> }) {
  const t = useTheme();
  const [value, setValue] = useState(initial);
  const field = formatChurchCode(value);
  return (
    <Sheet visible={visible} onClose={onClose} title="Church code">
      <Text style={[type.body, { color: t.textMuted, marginBottom: space.md }]}>
        The code your parish admin gave you. It is used the next time you sign in; to switch church now, sign out and sign in with the new code.
      </Text>
      <TextInput
        value={field.value}
        onChangeText={setValue}
        placeholder="XXXX-XXXX"
        placeholderTextColor={t.textMuted}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={9}
        accessibilityLabel="Church code"
        style={[styles.input, { color: t.text, backgroundColor: t.input, borderColor: field.state === 'invalid' ? t.danger : field.state === 'complete' ? t.ok : t.border }]}
      />
      {field.hint ? (
        <Text accessibilityLiveRegion="polite" style={[type.caption, { color: field.state === 'invalid' ? t.dangerText : t.textMuted, marginTop: space.xs }]}>
          {field.hint}
        </Text>
      ) : null}
      <PrimaryButton label="Save code" disabled={field.state !== 'complete'} onPress={() => void onSave(field.value)} style={{ marginTop: space.lg }} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: 2, marginTop: space.md },
  section: { marginTop: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_HIT + 8, paddingVertical: space.xs },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_HIT },
  iconTile: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  iconHit: { width: MIN_HIT, height: MIN_HIT, alignItems: 'center', justifyContent: 'center', marginRight: -space.md },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md },
  tools: { flexDirection: 'row', gap: space.sm },
  tool: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: space.md, paddingHorizontal: space.xs, borderRadius: radius.tile, borderWidth: 1 },
  footer: { textAlign: 'center', marginTop: space.xl },
  version: { textAlign: 'center', marginTop: space.xs },
  input: { borderWidth: 1, borderRadius: radius.input, paddingHorizontal: space.md, minHeight: MIN_HIT + 4, fontSize: 20, fontWeight: '700', letterSpacing: 1.5 },
});
