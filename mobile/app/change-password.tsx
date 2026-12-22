// Shown after signing in with a temporary password (the server refuses the planner until a new one is chosen), and from More > Change password.
// The checklist uses the website's own rules (web/js/password-rules.js); the server checks again.
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, X } from 'lucide-react-native';
import { passwordFormState } from '@apccmma/web/password-rules.js';
import { Crest } from '@/components/Crest';
import { MIN_HIT, OutlineButton, PrimaryButton } from '@/components/primitives';
import { messageOf } from '@/lib/api/errors';
import { landingTabFor } from '@/lib/auth/deepLink';
import { changePassword, signOut, useApp } from '@/state/app';
import { showToast } from '@/state/toast';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';

export default function ChangePassword() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const required = useApp((s) => Boolean(s.session?.user.mustChangePassword));
  const mode = useApp((s) => s.session?.mode ?? 'planner');
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [confirmPassword, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = passwordFormState({ currentPassword, newPassword, confirmPassword });

  async function submit() {
    if (!form.canSubmit || busy) return;
    setBusy(true);
    setError(null);
    try {
      await changePassword(currentPassword, newPassword);
      showToast('Password changed', 'success');
      if (required) router.replace(landingTabFor(mode));
      else if (router.canGoBack()) router.back();
      else router.replace('/more');
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, value: string, onChange: (v: string) => void, autoComplete: 'current-password' | 'new-password') => (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={label}
      placeholderTextColor={t.textMuted}
      secureTextEntry
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={autoComplete}
      textContentType={autoComplete === 'new-password' ? 'newPassword' : 'password'}
      accessibilityLabel={label}
      style={[styles.input, { color: t.text, backgroundColor: t.input, borderColor: t.border }]}
    />
  );

  const rule = (ok: boolean, text: string) => (
    <View style={styles.rule} accessible accessibilityLabel={`${text}: ${ok ? 'done' : 'not yet'}`}>
      {ok ? <Check size={16} color={t.okText} /> : <X size={16} color={t.textMuted} />}
      <Text style={{ color: ok ? t.okText : t.textMuted, fontSize: 14 }}>{text}</Text>
    </View>
  );

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: t.canvas }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, paddingTop: insets.top + space.xxxl }}>
        <View style={{ maxWidth: 440, width: '100%', alignSelf: 'center', gap: space.md }}>
          <Crest size={48} />
          <Text accessibilityRole="header" style={[type.title, { color: t.text }]}>
            {required ? 'Choose your own password' : 'Change password'}
          </Text>
          <Text style={[type.body, { color: t.textMuted }]}>
            {required ? 'You signed in with a temporary password. Choose a new one to continue.' : 'The same password works on the website and on this app.'}
          </Text>
          {field(required ? 'Temporary password' : 'Current password', currentPassword, setCurrent, 'current-password')}
          {field('New password', newPassword, setNew, 'new-password')}
          {field('Repeat new password', confirmPassword, setConfirm, 'new-password')}
          <View style={{ gap: 6 }}>
            {rule(form.checks.length, 'At least 10 characters')}
            {rule(form.checks.numberOrSymbol, 'A number or a symbol')}
            {rule(confirmPassword !== '' && !form.mismatch, 'Both new passwords match')}
          </View>
          {error ? (
            <Text accessibilityRole="alert" style={{ color: t.dangerText }}>
              {error}
            </Text>
          ) : null}
          <PrimaryButton label="Save password" busy={busy} disabled={!form.canSubmit} onPress={() => void submit()} />
          {required ? (
            <OutlineButton label="Sign out" onPress={() => void signOut()} />
          ) : (
            <OutlineButton label="Cancel" onPress={() => (router.canGoBack() ? router.back() : router.replace('/more'))} />
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: radius.input, paddingHorizontal: space.md, minHeight: MIN_HIT + 8, fontSize: 16 },
  rule: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
