// The Plan Builder (screen 04, and the right pane of screen 09). Shared by Plans (Holy Mass) and Sessions (Praise & Worship).
//
// Edits are made on a draft (src/state/drafts.ts) and only reach the outbox on Save, which sends them with plan-save and the version the draft
// started from, so a change made on the website in between comes back as a conflict instead of being overwritten. Offline, Save keeps the
// change on the phone and it goes when the phone is back online.
//
// Holy Mass: songs are dragged from one song step to another (or within a step); the steps keep their liturgical order. P&W: the session's
// segments are dragged into a new order. Every drag has a Move up / Move down action for VoiceOver and TalkBack.
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Copy, Menu, Plus, Save, TriangleAlert } from 'lucide-react-native';
import { canCreatePlans } from '@apccmma/web/plan-model.js';
import type { PlanItem, ServerPlan } from '@/lib/api/types';
import { messageOf } from '@/lib/api/errors';
import {
  addSegment,
  addSong,
  builderCards,
  canNudgeCard,
  dropCard,
  isDraggable,
  isSession,
  nudgeCard,
  removeEntry,
  replaceEntry,
  songStepChoices,
  stepCategory,
  type BuilderCard,
  type MoveResult,
} from '@/lib/plan/builder';
import { builderTitle, savedAtLabel } from '@/lib/plan/list';
import { categoryChipOf } from '@/lib/songs';
import { planStatus } from '@/lib/sync/queue';
import { haptic } from '@/lib/haptics';
import { canEdit, planView, savePlanEdit, syncNow, useApp } from '@/state/app';
import { clearDraft, setDraft, useDrafts } from '@/state/drafts';
import { askDuplicatePlan } from '@/state/planActions';
import { showToast } from '@/state/toast';
import { stampOf } from '@/lib/time';
import { useIsSplit, useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { EmptyState } from './layout';
import { statusPillProps } from './PlanCards';
import { CodeBadge, LangTag, MIN_HIT, OutlineButton, PrimaryButton, RoundButton, StatusPill, VersionPill } from './primitives';
import { ReorderableList, type DragHandleProps } from './ReorderableList';
import { Sheet } from './Sheet';
import { SongPicker } from './SongPicker';

type Picker = { mode: 'add'; stepId: string } | { mode: 'replace'; stepId: string; index: number } | { mode: 'step' };

interface Props {
  planId: string;
  /** Shows the back button (the builder on its own screen). The split pane has none. */
  onBack?: () => void;
  /** Opens another plan (after Duplicate). */
  onOpenPlan: (planId: string) => void;
}

export function PlanBuilder({ planId, onBack, onOpenPlan }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  // Tablet (screen 09): Duplicate and Save are icons beside the title. Phone (screen 04): an action bar along the bottom.
  const wide = useIsSplit();
  const stored = useApp((s) => s.plans[planId]);
  const songs = useApp((s) => s.songs);
  const session = useApp((s) => s.session);
  const outbox = useApp((s) => s.outbox);
  const online = useApp((s) => s.health.state !== 'offline' && s.online !== false);
  const draft = useDrafts((s) => s.drafts[planId]);
  const plan = planView(stored);

  const [picker, setPicker] = useState<Picker | null>(null);
  const [options, setOptions] = useState<BuilderCard | null>(null);
  const [naming, setNaming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [scrollable, setScrollable] = useState(true);

  const working: ServerPlan | null = useMemo(() => (plan ? { ...plan, items: draft?.items ?? plan.items } : null), [plan, draft]);
  const cards = useMemo(() => (working ? builderCards(working, songs) : []), [working, songs]);

  if (!plan || !working) {
    return (
      <View style={[styles.fill, { backgroundColor: t.canvas }]}>
        {onBack ? (
          <View style={styles.header}>
            <BackButton onBack={onBack} />
          </View>
        ) : null}
        <EmptyState
          icon={<TriangleAlert size={24} color={t.accentText} />}
          title="This plan is not here any more"
          body="It may have been deleted on the website or on another device."
        />
      </View>
    );
  }

  const editable = canEdit(session);
  const mayCreate = session ? canCreatePlans(session.user.role) : false;
  const dirty = Boolean(draft);
  const pwSession = isSession(plan);
  const status = planStatus(outbox, planId);
  // Beside the title only when there is something to say; a plan that is saved and synced shows just its version.
  const pill = dirty ? { tone: 'warn' as const, label: 'Unsaved' } : status.status === 'synced' ? null : statusPillProps(status.status, status.count);
  const changedElsewhere = dirty && Boolean(draft?.base) && plan.updatedAt !== draft?.base && status.status === 'synced';

  /** Every edit lands here: new items go into the draft; a refused move says why. */
  const apply = (result: MoveResult | PlanItem[] | null) => {
    if (!result) return;
    if (Array.isArray(result)) {
      setDraft(planId, result, plan.updatedAt);
      return;
    }
    if (result.error !== undefined) {
      haptic.warning();
      showToast(result.error, 'warning');
      return;
    }
    setDraft(planId, result.items, plan.updatedAt);
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await savePlanEdit(planId, draft.items, { baseUpdatedAt: draft.base || undefined });
      clearDraft(planId);
      haptic.success();
      showToast(online ? 'Saved' : 'Saved on this phone. It will be sent when you are online.', 'success');
      void syncNow({ quiet: true, only: 'push' });
    } catch (err) {
      haptic.error();
      showToast(messageOf(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const duplicate = () => askDuplicatePlan(plan, { onMade: onOpenPlan });

  const addStep = () => (pwSession ? setNaming(true) : setPicker({ mode: 'step' }));
  const addStepLabel = pwSession ? 'Add a step' : 'Add a song to a step';

  const pickSong = (songId: string, stepId: string | null) => {
    const current = picker;
    setPicker(null);
    if (!current) return;
    if (current.mode === 'replace') return apply(replaceEntry(working, current.stepId, current.index, songId));
    const step = current.mode === 'add' ? current.stepId : stepId;
    if (!step) return;
    const items = addSong(working, step, songId);
    if (!items) return apply({ error: 'That step already has this song.' });
    haptic.success();
    apply(items);
  };

  const pickerCategory = (stepId: string) => {
    const label = stepCategory(working, stepId);
    return songs.some((s) => categoryChipOf(s) === label) ? label : undefined;
  };

  return (
    <View style={[styles.fill, { backgroundColor: t.canvas }]}>
      <View style={styles.header}>
        {onBack ? <BackButton onBack={onBack} /> : null}
        <View style={styles.headerText}>
          <Text accessibilityRole="header" style={[wide ? type.title : type.headline, { color: t.text, flexShrink: 1 }]} numberOfLines={2}>
            {builderTitle(plan)}
          </Text>
          {pill ? <StatusPill tone={pill.tone} label={pill.label} /> : null}
        </View>
        {plan.updatedAt ? <VersionPill label={stampOf(plan.updatedAt)} accessibilityLabel={savedAtLabel(plan.updatedAt)} /> : null}
        {wide && editable ? (
          <>
            <RoundButton tone="neutral" icon={<Copy size={17} color={t.text} />} label="Duplicate" disabled={!mayCreate} onPress={duplicate} />
            <RoundButton icon={<Save size={18} color={t.onAccent} />} label="Save" busy={saving} disabled={!dirty} onPress={() => void save()} />
          </>
        ) : null}
      </View>

      {changedElsewhere ? (
        <View style={[styles.notice, { backgroundColor: t.warnSoft }]} accessibilityRole="alert">
          <TriangleAlert size={16} color={t.warnText} />
          <Text style={[type.caption, { color: t.warnText, flex: 1 }]}>
            This plan was changed on another device after you started. When you save, Sync will ask which version to keep.
          </Text>
        </View>
      ) : null}
      {!editable ? (
        <View style={[styles.notice, { backgroundColor: t.input }]}>
          <Text style={[type.caption, { color: t.textMuted, flex: 1 }]}>View only. Your account can see plans but not change them.</Text>
        </View>
      ) : null}

      <ScrollView
        scrollEnabled={scrollable}
        style={styles.fill}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.xl + (wide || !editable ? insets.bottom : 0) }}
      >
        <ReorderableList
          items={cards}
          keyOf={(card) => card.cardId}
          gap={space.sm}
          canDrag={(card) => editable && isDraggable(working, card)}
          onDragActive={(active) => setScrollable(!active)}
          onDrop={(from, to) => apply(dropCard(working, cards, from, to))}
          onNudge={(index, delta) => apply(nudgeCard(working, cards, index, delta))}
          canNudge={(index, delta) => canNudgeCard(working, cards, index, delta)}
          renderItem={(card, _index, handle) => (
            <StepCard
              card={card}
              handle={handle}
              editable={editable}
              onAdd={() => setPicker({ mode: 'add', stepId: card.stepId })}
              onPress={() => setOptions(card)}
            />
          )}
        />
        {wide && editable ? (
          <Pressable
            onPress={addStep}
            accessibilityRole="button"
            accessibilityLabel={addStepLabel}
            style={({ pressed }) => [styles.stepRow, { borderColor: t.borderStrong, backgroundColor: pressed ? t.pressed : 'transparent' }]}
          >
            <Plus size={16} color={t.accentText} />
            <Text style={[styles.addText, { color: t.accentText }]}>Step</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      {editable && !wide ? (
        <View style={[styles.bar, { backgroundColor: t.card, borderTopColor: t.border, paddingBottom: Math.max(insets.bottom, space.sm) + space.xs }]}>
          <OutlineButton
            compact
            label="Step"
            icon={<Plus size={17} color={t.text} />}
            accessibilityLabel={addStepLabel}
            onPress={addStep}
            style={[styles.barButton, { backgroundColor: t.accentSoft, borderColor: t.accentSoft }]}
          />
          <OutlineButton
            compact
            label="Duplicate"
            icon={<Copy size={16} color={t.text} />}
            disabled={!mayCreate}
            onPress={duplicate}
            style={[styles.barButton, styles.barButtonWide]}
          />
          <PrimaryButton
            compact
            label="Save"
            icon={<Save size={16} color={t.onAccent} />}
            busy={saving}
            disabled={!dirty}
            accessibilityHint={online ? 'Sends the changes to the website' : 'Keeps the changes on this phone until it is online'}
            onPress={() => void save()}
            style={styles.barButton}
          />
        </View>
      ) : null}

      {picker ? (
        <SongPicker
          key={picker.mode === 'step' ? 'step' : `${picker.mode}:${picker.stepId}`}
          visible
          onClose={() => setPicker(null)}
          songs={songs}
          title={picker.mode === 'replace' ? 'Replace song' : picker.mode === 'add' ? `Add to ${stepCategory(working, picker.stepId)}` : 'Add a song'}
          steps={picker.mode === 'step' ? songStepChoices(working, '', '') : undefined}
          initialStep={picker.mode === 'step' ? null : picker.stepId}
          suggestedCategory={picker.mode === 'step' ? undefined : pickerCategory(picker.stepId)}
          onPick={pickSong}
        />
      ) : null}

      <StepOptions
        card={options}
        session={pwSession}
        onClose={() => setOptions(null)}
        onAdd={(card) => {
          setOptions(null);
          setPicker({ mode: 'add', stepId: card.stepId });
        }}
        onReplace={(card, index) => {
          setOptions(null);
          setPicker({ mode: 'replace', stepId: card.stepId, index });
        }}
        onRemove={(card, index) => {
          setOptions(null);
          haptic.warning();
          apply(removeEntry(working, card.stepId, index));
        }}
      />

      <NameStepSheet
        visible={naming}
        onClose={() => setNaming(false)}
        onAdd={(name) => {
          const result = addSegment(working, name);
          if (result.error !== undefined) return result.error;
          setNaming(false);
          haptic.success();
          apply(result);
          return null;
        }}
      />
    </View>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} style={styles.back}>
      <ChevronLeft size={26} color={t.text} />
    </Pressable>
  );
}

// ---- One step card ----

function StepCard({
  card,
  handle,
  editable,
  onAdd,
  onPress,
}: {
  card: BuilderCard;
  handle: DragHandleProps | null;
  editable: boolean;
  onAdd: () => void;
  onPress: () => void;
}) {
  const t = useTheme();
  const emptySong = card.empty && card.stepKind === 'song';
  const title = card.title || (card.empty ? 'Empty' : 'Untitled');
  const spoken = emptySong && editable ? `Add a song to ${card.label}` : [card.label, card.empty ? 'empty' : title, ...card.more].join(', ');
  const moves = Boolean(handle?.a11y.accessibilityActions.length);
  // The whole card is one button for VoiceOver and TalkBack: an empty song step adds a song, any other card opens its options. The dashed
  // "+ Add" pill is only drawn, since a button inside a button cannot be reached by a screen reader.
  return (
    <Pressable
      onPress={emptySong ? onAdd : onPress}
      disabled={!editable}
      accessibilityRole={editable ? 'button' : undefined}
      accessibilityLabel={spoken}
      accessibilityHint={editable ? (moves ? `${emptySong ? 'Opens the songs' : 'Opens options'}. Use the actions to move it.` : emptySong ? 'Opens the songs' : 'Opens options') : undefined}
      {...(editable && handle ? handle.a11y : {})}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: handle?.dragging || pressed ? t.pressed : card.empty ? 'transparent' : t.card,
          borderColor: handle?.dragging ? t.accent : card.empty ? t.borderStrong : t.border,
          borderStyle: card.empty ? 'dashed' : 'solid',
        },
      ]}
    >
      {handle ? (
        <View {...handle.panHandlers} style={styles.grip} accessible={false} importantForAccessibility="no-hide-descendants">
          <Menu size={18} color={t.textMuted} />
        </View>
      ) : (
        <View style={[styles.grip, { opacity: emptySong ? 0.5 : 0 }]} accessible={false} importantForAccessibility="no-hide-descendants">
          <Menu size={18} color={t.textMuted} />
        </View>
      )}
      <View style={styles.cardBody}>
        <Text style={[type.caption, { color: t.textMuted }]} numberOfLines={1}>
          {card.label}
        </Text>
        {emptySong ? null : (
          <Text style={[type.bodyStrong, { color: card.empty ? t.textMuted : t.text }]} numberOfLines={2}>
            {title}
          </Text>
        )}
        {card.more.map((line, i) => (
          <Text key={`${line}:${i}`} style={[type.caption, { color: t.textMuted }]} numberOfLines={1}>
            {line}
          </Text>
        ))}
      </View>
      {card.code ? <CodeBadge code={card.code} /> : card.language ? <LangTag code={card.language} /> : null}
      {emptySong && editable ? (
        <View style={[styles.addButton, { borderColor: t.accent }]}>
          <Plus size={14} color={t.accentText} />
          <Text maxFontSizeMultiplier={1.6} style={[styles.addText, { color: t.accentText }]}>
            Add
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

// ---- Card options: Replace, Remove, Add ----

function StepOptions({
  card,
  session,
  onClose,
  onAdd,
  onReplace,
  onRemove,
}: {
  card: BuilderCard | null;
  session: boolean;
  onClose: () => void;
  onAdd: (card: BuilderCard) => void;
  onReplace: (card: BuilderCard, index: number) => void;
  onRemove: (card: BuilderCard, index: number) => void;
}) {
  const t = useTheme();
  if (!card) return null;
  const songStep = card.stepKind === 'song';
  return (
    <Sheet visible onClose={onClose} title={card.label}>
      <View style={{ gap: space.sm }}>
        {card.songEntries.map((entry) => (
          <View key={entry.index} style={[styles.optionRow, { borderColor: t.border }]}>
            <Text style={[type.bodyStrong, { color: t.text, flex: 1 }]} numberOfLines={2}>
              {entry.title}
            </Text>
            {!session ? <OutlineButton compact label="Replace" onPress={() => onReplace(card, entry.index)} /> : null}
            <OutlineButton compact label="Remove" accessibilityLabel={`Remove ${entry.title}`} onPress={() => onRemove(card, entry.index)} />
          </View>
        ))}
        {songStep ? (
          <PrimaryButton label={card.songEntries.length ? 'Add another song' : 'Add a song'} icon={<Plus size={18} color={t.onAccent} />} onPress={() => onAdd(card)} />
        ) : null}
        {!songStep && card.songEntries.length === 0 ? (
          <Text style={[type.body, { color: t.textMuted }]}>Readings, prayers and notes are edited on the website or the laptop.</Text>
        ) : null}
      </View>
    </Sheet>
  );
}

// ---- "+ Step" for a P&W session: a new song segment ----

function NameStepSheet({ visible, onClose, onAdd }: { visible: boolean; onClose: () => void; onAdd: (name: string) => string | null }) {
  const t = useTheme();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const problem = onAdd(name.trim());
    setError(problem);
    if (!problem) setName('');
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="New step">
      <Text style={[type.caption, { color: t.textMuted, marginBottom: space.sm }]}>A song step at the end of Praise & Worship. Drag it to move it.</Text>
      <TextInput
        value={name}
        onChangeText={(text) => {
          setName(text);
          setError(null);
        }}
        placeholder="Step name, e.g. Response song"
        placeholderTextColor={t.textMuted}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={submit}
        accessibilityLabel="Step name"
        style={[styles.input, { color: t.text, backgroundColor: t.input, borderColor: error ? t.danger : t.border }]}
      />
      {error ? (
        <Text accessibilityRole="alert" style={[type.caption, { color: t.dangerText, marginTop: space.xs }]}>
          {error}
        </Text>
      ) : null}
      <PrimaryButton label="Add step" disabled={!name.trim()} onPress={submit} style={{ marginTop: space.lg }} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, minHeight: MIN_HIT + 20 },
  headerText: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  back: { width: MIN_HIT, height: MIN_HIT, marginLeft: -space.md, alignItems: 'center', justifyContent: 'center' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: radius.tile },
  card: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.card, minHeight: 60, paddingRight: space.lg, paddingVertical: space.sm },
  grip: { width: MIN_HIT, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  cardBody: { flex: 1, gap: 1, marginRight: space.sm },
  addButton: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: 30 },
  addText: { fontSize: 13, fontWeight: '700' },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: MIN_HIT + 4, borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.card },
  bar: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  barButton: { flex: 1, paddingHorizontal: space.sm },
  barButtonWide: { flex: 1.2 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: space.sm },
  input: { borderWidth: 1, borderRadius: radius.input, paddingHorizontal: space.md, minHeight: MIN_HIT + 4, fontSize: 16 },
});
