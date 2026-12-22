// Sign-in (screens 01 and 02). Planner or Booth Sync (a sign-in choice that sets the words and where the app opens; not a server role), username,
// password with reveal and a CAPS hint, the optional church code, Stay signed in (30 days), and Face ID / fingerprint for a session already on
// this phone. The health pill shows the website's live desktop version, or Offline.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { capsLikely } from '@/lib/auth/caps';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputInstance,
  type TextInputKeyPressEvent,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Eye, EyeOff, Fingerprint, KeyRound, Lock, Plus, ScanFace, User } from 'lucide-react-native';
import { Crest } from '@/components/Crest';
import { Sheet } from '@/components/Sheet';
import { MIN_HIT, PrimaryButton, Segmented, StatusPill } from '@/components/primitives';
import { messageOf } from '@/lib/api/errors';
import { biometricSupport, unlockWithBiometrics, type BiometricSupport } from '@/lib/auth/biometric';
import { formatChurchCode, landingTabFor, signInLabel, type SignInMode } from '@/lib/auth/deepLink';
import { isExpired } from '@/lib/auth/session';
import { haptic } from '@/lib/haptics';
import { checkHealth, setBiometricEnabled, signIn, unlockStoredSession, useApp } from '@/state/app';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';

const MODES = [
  { value: 'planner' as const, label: 'Planner' },
  { value: 'booth' as const, label: 'Booth Sync', check: true },
];

export default function SignIn() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // Android puts the crest beside the name (screen 02); so does any short screen, to keep the button in view.
  const compact = Platform.OS === 'android' || height < 720;

  const health = useApp((s) => s.health);
  const invite = useApp((s) => s.invite);
  const savedCode = useApp((s) => s.savedChurchCode);
  const stored = useApp((s) => s.session);
  const biometricOn = useApp((s) => s.biometricEnabled);
  const reason = useApp((s) => s.signOutReason);

  const [mode, setMode] = useState<SignInMode>(invite?.mode ?? stored?.mode ?? 'planner');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [keys, setKeys] = useState<string[]>([]);
  const [codeOpen, setCodeOpen] = useState(Boolean(savedCode || invite?.churchCode));
  const [code, setCode] = useState(savedCode ?? invite?.churchCode ?? '');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(reason);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [bio, setBio] = useState<BiometricSupport | null>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const codeRef = useRef<TextInputInstance>(null);

  const codeState = formatChurchCode(code);
  const canQuickUnlock = Boolean(stored && !isExpired(stored) && biometricOn && bio?.available);

  useEffect(() => {
    void checkHealth();
    void biometricSupport().then(setBio);
  }, []);

  // A link that arrives while this screen is open fills the form in.
  useEffect(() => {
    if (invite?.mode) setMode(invite.mode);
    if (invite?.churchCode) {
      setCode(invite.churchCode);
      setCodeOpen(true);
    }
  }, [invite]);

  // Face ID straight away when this phone holds a valid session and biometrics are on.
  const prompted = useRef(false);
  useEffect(() => {
    if (canQuickUnlock && !prompted.current) {
      prompted.current = true;
      void quickUnlock();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuickUnlock]);

  async function quickUnlock() {
    if (!(await unlockWithBiometrics('Unlock APCCMMA'))) return;
    if (!unlockStoredSession()) {
      setError('Your session has ended. Sign in again.');
      return;
    }
    haptic.success();
    router.replace(landingTabFor(useApp.getState().session?.mode ?? 'planner'));
  }

  async function submit() {
    if (busy) return;
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    if (codeOpen && codeState.state !== 'empty' && codeState.state !== 'complete') {
      setError(codeState.state === 'invalid' ? codeState.hint : 'Finish the church code, or clear it.');
      codeRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await signIn({
        username,
        password,
        churchCode: codeOpen && codeState.state === 'complete' ? codeState.value : null,
        remember,
        mode,
      });
      setPassword('');
      haptic.success();
      await offerBiometrics();
      router.replace(landingTabFor(session.mode));
    } catch (err) {
      haptic.error();
      const message = messageOf(err);
      setError(message.startsWith('Username or password') && codeState.state === 'complete' ? `${message} Check the church code too.` : message);
    } finally {
      setBusy(false);
    }
  }

  async function offerBiometrics() {
    if (biometricOn || !bio?.available) return;
    await new Promise<void>((resolve) => {
      Alert.alert(`Use ${bio.label}?`, `Unlock APCCMMA with ${bio.label} instead of typing your password, while your session lasts.`, [
        { text: 'Not now', style: 'cancel', onPress: () => resolve() },
        {
          text: `Use ${bio.label}`,
          onPress: () => {
            void setBiometricEnabled(true);
            resolve();
          },
        },
      ]);
    });
  }

  function onPasswordKey(e: TextInputKeyPressEvent) {
    const key = e.nativeEvent.key;
    setKeys((prev) => (key === 'Backspace' ? prev : [...prev.slice(-5), key]));
  }

  const caps = password.length > 0 && capsLikely(keys);
  const healthPill =
    health.state === 'online'
      ? { tone: 'ok' as const, label: health.version ? `v${health.version}` : 'Online', a11y: health.version ? `Online, desktop version ${health.version}` : 'Online' }
      : health.state === 'offline'
        ? { tone: 'warn' as const, label: 'Offline', a11y: 'Offline' }
        : { tone: 'neutral' as const, label: 'Checking…', a11y: 'Checking connection' };

  const BioIcon = bio?.kind === 'fingerprint' ? Fingerprint : ScanFace;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: t.canvas }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + (compact ? space.lg : space.xxxl), paddingBottom: insets.bottom + space.xxl }]}
      >
        <View style={styles.column}>
          {compact ? (
            <View style={styles.compactHeader}>
              <Crest size={44} />
              <View style={{ gap: 4 }}>
                <Text style={[styles.brand, { color: t.text, fontSize: 20 }]}>APCCMMA</Text>
                <StatusPill tone={healthPill.tone} label={healthPill.label} accessibilityLabel={healthPill.a11y} />
              </View>
            </View>
          ) : (
            <View style={styles.header}>
              <Crest size={56} />
              <Text style={[styles.brand, { color: t.text }]}>APCCMMA</Text>
              {/* The pill aligns itself to the start of a row; this keeps it centred under the name. */}
              <View>
                <StatusPill tone={healthPill.tone} label={healthPill.label} accessibilityLabel={healthPill.a11y} />
              </View>
            </View>
          )}

          <Segmented options={MODES} value={mode} onChange={(m) => { haptic.select(); setMode(m); }} accessibilityLabel="Sign in as" />

          <View style={{ gap: space.md, marginTop: space.lg }}>
            <Field icon={<User size={18} color={t.textMuted} />}>
              <TextInput
                value={username}
                onChangeText={setUsername}
                placeholder="Username"
                placeholderTextColor={t.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                accessibilityLabel="Username"
                style={[styles.input, { color: t.text }]}
              />
            </Field>

            <Field icon={<Lock size={18} color={t.textMuted} />}>
              <TextInput
                ref={passwordRef}
                value={password}
                onChangeText={setPassword}
                onKeyPress={onPasswordKey}
                placeholder="Password"
                placeholderTextColor={t.textMuted}
                secureTextEntry={!reveal}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={() => void submit()}
                accessibilityLabel="Password"
                style={[styles.input, { color: t.text }]}
              />
              {caps ? <StatusPill tone="warn" label="CAPS" dot={false} accessibilityLabel="Caps Lock may be on" /> : null}
              <Pressable
                onPress={() => setReveal((r) => !r)}
                accessibilityRole="button"
                accessibilityLabel={reveal ? 'Hide password' : 'Show password'}
                hitSlop={8}
                style={styles.iconHit}
              >
                {reveal ? <EyeOff size={19} color={t.textMuted} /> : <Eye size={19} color={t.textMuted} />}
              </Pressable>
            </Field>

            {codeOpen ? (
              <Field icon={<KeyRound size={18} color={t.textMuted} />} highlight={codeState.state === 'complete'} danger={codeState.state === 'invalid'}>
                <TextInput
                  ref={codeRef}
                  value={code}
                  onChangeText={(v) => setCode(formatChurchCode(v).value)}
                  placeholder="PTGS-X2D9"
                  placeholderTextColor={t.textMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={9}
                  accessibilityLabel="Church code"
                  accessibilityHint={codeState.hint || 'Eight characters, for example PTGS-X2D9'}
                  style={[styles.input, styles.code, { color: t.text }]}
                />
                {codeState.state === 'complete' ? <Check size={18} color={t.ok} accessibilityLabel="Church code complete" /> : null}
              </Field>
            ) : (
              <Pressable
                onPress={() => {
                  setCodeOpen(true);
                  setTimeout(() => codeRef.current?.focus(), 50);
                }}
                accessibilityRole="button"
                accessibilityLabel="Add church code"
                style={[styles.codeChip, { borderColor: t.border, backgroundColor: t.card }]}
              >
                <Plus size={14} color={t.text} />
                <Text style={{ color: t.text, fontSize: 13, fontWeight: '600' }}>Church code</Text>
              </Pressable>
            )}
            {codeOpen && codeState.hint ? (
              <Text style={[type.caption, { color: codeState.state === 'invalid' ? t.dangerText : t.textMuted }]} accessibilityLiveRegion="polite">
                {codeState.hint}
              </Text>
            ) : null}

            <Pressable
              onPress={() => setRemember((r) => !r)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: remember }}
              accessibilityLabel="Stay signed in for 30 days"
              style={styles.checkRow}
            >
              <View style={[styles.checkbox, { borderColor: remember ? t.accent : t.borderStrong, backgroundColor: remember ? t.accent : 'transparent' }]}>
                {remember ? <Check size={14} color={t.onAccent} strokeWidth={3} /> : null}
              </View>
              <Text style={{ color: t.text, fontSize: 15, fontWeight: '500' }}>Stay signed in</Text>
            </Pressable>
          </View>

          {error ? (
            <Text accessibilityLiveRegion="assertive" accessibilityRole="alert" style={[type.callout, { color: t.dangerText, marginTop: space.md }]}>
              {error}
            </Text>
          ) : null}

          <PrimaryButton label={signInLabel(mode)} busy={busy} onPress={() => void submit()} style={[{ marginTop: space.lg }, Platform.OS === 'ios' && { borderRadius: radius.input }]} />

          <View style={[styles.bottomRow, Platform.OS === 'android' && styles.bottomColumn]}>
            <Pressable
              onPress={() => void quickUnlock()}
              disabled={!canQuickUnlock}
              accessibilityRole="button"
              accessibilityLabel={`Unlock with ${bio?.label ?? 'biometrics'}`}
              accessibilityState={{ disabled: !canQuickUnlock }}
              style={[styles.bioButton, { borderColor: t.border, backgroundColor: t.card, opacity: canQuickUnlock ? 1 : 0.45 }]}
            >
              <BioIcon size={22} color={canQuickUnlock ? t.accentText : t.textMuted} />
            </Pressable>
            <Pressable onPress={() => setForgotOpen(true)} accessibilityRole="button" accessibilityLabel="Forgot password" hitSlop={10} style={styles.forgot}>
              <Text style={{ color: t.accentText, fontSize: 15, fontWeight: '700' }}>Forgot?</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      <Sheet visible={forgotOpen} onClose={() => setForgotOpen(false)} title="Forgot your password?">
        <Text style={[type.body, { color: t.text }]}>APCCMMA is invite-only for your parish.</Text>
        <Text style={[type.body, { color: t.textMuted, marginTop: space.sm }]}>
          Ask your music ministry lead or parish admin to reset it. They can give you a temporary password, and you will choose a new one the next
          time you sign in.
        </Text>
        <PrimaryButton label="OK" onPress={() => setForgotOpen(false)} style={{ marginTop: space.xl }} />
      </Sheet>
    </KeyboardAvoidingView>
  );
}

function Field({ icon, children, highlight, danger }: { icon: ReactNode; children: ReactNode; highlight?: boolean; danger?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.field, { backgroundColor: t.input, borderColor: danger ? t.danger : highlight ? t.accent : t.border }]}>
      {icon}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: space.xl },
  column: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  header: { alignItems: 'center', gap: space.md, marginBottom: space.xxl },
  compactHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.xl },
  brand: { fontSize: 24, fontWeight: '900', letterSpacing: 4 },
  field: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.input, paddingHorizontal: space.md, minHeight: MIN_HIT + 8 },
  input: { flex: 1, fontSize: 16, paddingVertical: space.md },
  code: { letterSpacing: 2, fontWeight: '700' },
  iconHit: { minWidth: MIN_HIT - 8, minHeight: MIN_HIT - 8, alignItems: 'center', justifyContent: 'center' },
  codeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.chip, paddingHorizontal: 12, minHeight: 36 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: MIN_HIT },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  bottomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xl },
  // Android (screen 02): a round fingerprint button in the middle. iOS (screen 01): a rounded square on the left, Forgot? on the right.
  bottomColumn: { flexDirection: 'column', gap: space.md },
  bioButton: { width: MIN_HIT + 4, height: MIN_HIT + 4, borderRadius: Platform.OS === 'android' ? radius.pill : radius.tile, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  forgot: { minHeight: MIN_HIT, justifyContent: 'center' },
});
