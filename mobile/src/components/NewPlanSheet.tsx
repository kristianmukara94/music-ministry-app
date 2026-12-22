// "+" on Plans and Sessions: a new, empty plan. The name, date rules and request are the web planner's own (plan-model checkNewPlan,
// suggestPlanName, newPlanRequest). The plan is made on the phone as a Draft and sent with plan-create when online.
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { checkNewPlan, dateShortcut, newPlanRequest, suggestPlanName } from '@apccmma/web/plan-model.js';
import { messageOf } from '@/lib/api/errors';
import { haptic } from '@/lib/haptics';
import { createPlanLocal } from '@/state/app';
import { showToast } from '@/state/toast';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { Chip, MIN_HIT, PrimaryButton } from './primitives';
import { Sheet } from './Sheet';

const SHORTCUTS = [
  { key: 'today', label: 'Today' },
  { key: 'saturday', label: 'This Saturday' },
  { key: 'sunday', label: 'Next Sunday' },
] as const;

export function NewPlanSheet({ kind, visible, onClose, onCreated }: { kind: 'mass' | 'pw'; visible: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const t = useTheme();
  const [date, setDate] = useState(() => dateShortcut('sunday'));
  const [name, setName] = useState('');
  const [named, setNamed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shownName = named ? name : suggestPlanName({ kind, date });

  const create = async () => {
    const error = checkNewPlan({ name: shownName, date, kind });
    setProblem(error);
    if (error) {
      haptic.warning();
      return;
    }
    setBusy(true);
    try {
      const body = newPlanRequest({ name: shownName, date, kind }, Crypto.randomUUID());
      await createPlanLocal(body);
      haptic.success();
      showToast(`Made "${body.name}"`, 'success');
      setNamed(false);
      setName('');
      onCreated(body.id);
    } catch (err) {
      setProblem(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={kind === 'pw' ? 'New session' : 'New plan'}>
      <Text style={[type.caption, { color: t.textMuted }]}>Date</Text>
      <View style={styles.chips}>
        {SHORTCUTS.map((s) => {
          const value = dateShortcut(s.key);
          return <Chip key={s.key} label={s.label} active={date === value} onPress={() => setDate(value)} />;
        })}
      </View>
      <TextInput
        value={date}
        onChangeText={(text) => {
          setDate(text.trim());
          setProblem(null);
        }}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={t.textMuted}
        keyboardType="numbers-and-punctuation"
        autoCorrect={false}
        maxLength={10}
        accessibilityLabel="Date, year month day"
        style={[styles.input, { color: t.text, backgroundColor: t.input, borderColor: t.border }]}
      />
      <Text style={[type.caption, { color: t.textMuted, marginTop: space.lg }]}>Name</Text>
      <TextInput
        value={shownName}
        onChangeText={(text) => {
          setNamed(true);
          setName(text);
          setProblem(null);
        }}
        maxLength={120}
        placeholderTextColor={t.textMuted}
        accessibilityLabel="Plan name"
        style={[styles.input, { color: t.text, backgroundColor: t.input, borderColor: t.border }]}
      />
      {problem ? (
        <Text accessibilityRole="alert" style={[type.caption, { color: t.dangerText, marginTop: space.sm }]}>
          {problem}
        </Text>
      ) : null}
      <PrimaryButton label={kind === 'pw' ? 'Create session' : 'Create plan'} busy={busy} onPress={() => void create()} style={{ marginTop: space.xl }} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginVertical: space.sm },
  input: { borderWidth: 1, borderRadius: radius.input, paddingHorizontal: space.md, minHeight: MIN_HIT + 4, fontSize: 16, marginTop: space.xs },
});
