// "Add to plan" (screen 06): one row with the plan, the step and Confirm. The next service and the song's own step are already chosen, so most
// songs need one tap; tapping the plan or the step opens its list above the row.
// The step rules are the web Songs page's (plan-model songSteps). A plan with unsaved builder changes gets the song in those changes.
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CalendarDays, Check, Music, type LucideIcon } from 'lucide-react-native';
import { localDate } from '@apccmma/web/plan-model.js';
import type { WireSong } from '@/lib/api/types';
import { defaultStep, songStepChoices } from '@/lib/plan/builder';
import { builderTitle, orderPlans, shortDate } from '@/lib/plan/list';
import { shownTitle } from '@/lib/songs';
import { haptic } from '@/lib/haptics';
import { ApiError, messageOf } from '@/lib/api/errors';
import { addSongToPlan, useApp, visiblePlansOf } from '@/state/app';
import { addToDraft, hasDraft } from '@/state/drafts';
import { showToast } from '@/state/toast';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { MIN_HIT, PrimaryButton } from './primitives';
import { Sheet } from './Sheet';

export function AddToPlanSheet({ song, onClose }: { song: WireSong | null; onClose: () => void }) {
  if (!song) return null;
  return <AddToPlanBody key={song.id} song={song} onClose={onClose} />;
}

function AddToPlanBody({ song, onClose }: { song: WireSong; onClose: () => void }) {
  const t = useTheme();
  const storedPlans = useApp((s) => s.plans);
  // Upcoming plans only: a song is added to a service still to come. Holy Mass and P&W together, soonest first.
  const plans = useMemo(() => {
    const today = localDate();
    return orderPlans(visiblePlansOf(storedPlans), today).filter((p) => p.date >= today);
  }, [storedPlans]);
  const [planId, setPlanId] = useState<string | null>(plans[0]?.id ?? null);
  const plan = plans.find((p) => p.id === planId) ?? null;
  const steps = useMemo(() => (plan ? songStepChoices(plan, song.id, song.category) : []), [plan, song]);
  const [stepId, setStepId] = useState<string | null>(null);
  const chosenStep = steps.find((s) => s.id === stepId && !s.hasSong) ?? defaultStep(steps);
  const [open, setOpen] = useState<'plan' | 'step' | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (!plan || !chosenStep) return;
    setBusy(true);
    try {
      if (hasDraft(plan.id)) {
        const result = addToDraft(plan, song.id, song.category, chosenStep.id);
        if (result.error !== undefined) throw new ApiError('validation', result.error);
        showToast(`Added to the unsaved changes of ${plan.name}. Open it to save.`, 'info');
      } else {
        const added = await addSongToPlan(plan.id, chosenStep.id, song.id);
        if (!added) throw new ApiError('validation', 'That step already has this song.');
        showToast(`Added to ${shortDate(plan.date)} · ${chosenStep.label}`, 'success');
      }
      onClose();
    } catch (err) {
      haptic.error();
      showToast(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (which: 'plan' | 'step') => setOpen((current) => (current === which ? null : which));

  return (
    <Sheet visible onClose={onClose} title="Add to plan">
      <Text style={[type.bodyStrong, { color: t.text }]} numberOfLines={2}>
        {shownTitle(song.title)}
      </Text>
      {!plan ? (
        <Text style={[type.body, { color: t.textMuted, marginVertical: space.lg }]}>There is no upcoming plan to add it to. Make one on Plans or Sessions.</Text>
      ) : (
        <>
          <Text style={[type.caption, { color: t.textMuted, marginTop: 2 }]} numberOfLines={1}>
            {chosenStep ? `${builderTitle(plan)} › ${chosenStep.label}` : steps.length ? 'This plan already has this song in every step it fits.' : 'This plan has no step that takes songs.'}
          </Text>
          {open ? (
            <ScrollView style={[styles.options, { borderColor: t.border, backgroundColor: t.input }]} keyboardShouldPersistTaps="handled">
              {open === 'plan'
                ? plans.map((p) => (
                    <Option
                      key={p.id}
                      label={builderTitle(p)}
                      selected={p.id === plan.id}
                      onPress={() => {
                        setPlanId(p.id);
                        setStepId(null);
                        setOpen(null);
                      }}
                    />
                  ))
                : steps.map((s) => (
                    <Option
                      key={s.id}
                      label={s.label}
                      note={s.hasSong ? 'Already has it' : s.filled ? `${s.filled} song${s.filled === 1 ? '' : 's'}` : undefined}
                      selected={s.id === chosenStep?.id}
                      disabled={s.hasSong}
                      onPress={() => {
                        setStepId(s.id);
                        setOpen(null);
                      }}
                    />
                  ))}
            </ScrollView>
          ) : null}
          <View style={styles.bar}>
            <PickerChip Icon={CalendarDays} label={shortDate(plan.date)} spoken={`Plan: ${builderTitle(plan)}`} open={open === 'plan'} onPress={() => toggle('plan')} />
            <PickerChip Icon={Music} label={chosenStep?.label ?? 'Step'} spoken={`Step: ${chosenStep?.label ?? 'none'}`} open={open === 'step'} disabled={!steps.length} onPress={() => toggle('step')} />
            <PrimaryButton
              compact
              label="Confirm"
              icon={<Check size={16} color={t.onAccent} />}
              busy={busy}
              disabled={!chosenStep}
              onPress={() => void confirm()}
              style={styles.confirm}
            />
          </View>
        </>
      )}
    </Sheet>
  );
}

function PickerChip({ Icon, label, spoken, open, disabled, onPress }: { Icon: LucideIcon; label: string; spoken: string; open: boolean; disabled?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint="Opens the list to choose another"
      accessibilityState={{ expanded: open, disabled: Boolean(disabled) }}
      style={({ pressed }) => [styles.picker, { backgroundColor: pressed ? t.pressed : t.input, borderColor: open ? t.accent : t.border, opacity: disabled ? 0.5 : 1 }]}
    >
      <Icon size={15} color={open ? t.accentText : t.textMuted} />
      <Text style={[type.caption, { color: t.text, fontWeight: '700', flexShrink: 1 }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function Option({ label, note, selected, disabled, onPress }: { label: string; note?: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: Boolean(disabled) }}
      accessibilityLabel={note ? `${label}, ${note}` : label}
      style={({ pressed }) => [styles.option, { backgroundColor: pressed ? t.pressed : 'transparent', opacity: disabled ? 0.5 : 1 }]}
    >
      <Text style={[type.callout, { color: selected ? t.accentText : t.text, flex: 1 }]} numberOfLines={1}>
        {label}
      </Text>
      {note ? <Text style={[type.caption, { color: t.textMuted }]}>{note}</Text> : null}
      {selected ? <Check size={16} color={t.accentText} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  options: { maxHeight: 260, borderWidth: 1, borderRadius: radius.tile, marginTop: space.md, flexGrow: 0 },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: MIN_HIT, paddingHorizontal: space.lg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.lg },
  picker: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: MIN_HIT, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.md },
  confirm: { flexGrow: 1, flexShrink: 0 },
});
