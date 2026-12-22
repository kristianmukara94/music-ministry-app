// The Plans card's long-press menu: Open, Duplicate, Delete.
import type { ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Copy, FolderOpen, Trash2, type LucideProps } from 'lucide-react-native';
import type { ServerPlan } from '@/lib/api/types';
import { spokenDate } from '@/lib/plan/list';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type } from '@/theme/tokens';
import { MIN_HIT } from './primitives';
import { Sheet } from './Sheet';

interface Props {
  /** The plan the menu is for, or null while it is closed. */
  plan: ServerPlan | null;
  onClose: () => void;
  onOpen: (plan: ServerPlan) => void;
  onDuplicate: (plan: ServerPlan) => void;
  onDelete: (plan: ServerPlan) => void;
}

export function PlanMenuSheet({ plan, onClose, onOpen, onDuplicate, onDelete }: Props) {
  const t = useTheme();
  if (!plan) return null;
  return (
    <Sheet visible onClose={onClose} title={plan.name}>
      <Text style={[type.caption, { color: t.textMuted, marginTop: -space.sm, marginBottom: space.md }]}>{spokenDate(plan.date)}</Text>
      <View style={{ marginHorizontal: -space.md }}>
        <MenuRow Icon={FolderOpen} label="Open" color={t.text} onPress={() => onOpen(plan)} />
        <MenuRow Icon={Copy} label="Duplicate" color={t.text} onPress={() => onDuplicate(plan)} />
        <MenuRow Icon={Trash2} label="Delete" color={t.dangerText} onPress={() => onDelete(plan)} />
      </View>
    </Sheet>
  );
}

function MenuRow({ Icon, label, color, onPress }: { Icon: ComponentType<LucideProps>; label: string; color: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.pressed : t.card }]}
    >
      <Icon size={20} color={color} />
      <Text style={[type.bodyStrong, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_HIT + 4, paddingHorizontal: space.md, borderRadius: radius.tile },
});
