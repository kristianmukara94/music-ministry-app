// A list whose rows are reordered by dragging their ≡ handle (the Plan Builder, screen 04). Built on React Native's own PanResponder and
// Animated, so it needs no extra native module. The rows around the dragged one slide out of the way; dropping calls onDrop(from, to), and the
// screen decides what the move means (a Holy Mass song changes slot; a P&W segment changes place). Drag is not accessible on its own, so every
// row also offers "Move up" / "Move down" actions to VoiceOver and TalkBack.
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, View, type AccessibilityActionEvent, type AccessibilityActionInfo, type LayoutChangeEvent, type PanResponderInstance } from 'react-native';
import { haptic } from '@/lib/haptics';

export interface DragHandleProps {
  panHandlers: PanResponderInstance['panHandlers'];
  dragging: boolean;
  /**
   * Move up / Move down for VoiceOver and TalkBack. Spread onto the row's focusable element (the one with the label): actions on a wrapper
   * that is not itself an accessibility element are never offered.
   */
  a11y: { accessibilityActions: AccessibilityActionInfo[]; onAccessibilityAction: (e: AccessibilityActionEvent) => void };
}

interface Props<T> {
  items: readonly T[];
  keyOf: (item: T) => string;
  canDrag: (item: T, index: number) => boolean;
  renderItem: (item: T, index: number, handle: DragHandleProps | null) => ReactNode;
  onDrop: (from: number, to: number) => void;
  /** The accessible alternative to dragging. Return false when the move is not possible (the action is then not offered). */
  onNudge?: (index: number, delta: -1 | 1) => void;
  canNudge?: (index: number, delta: -1 | 1) => boolean;
  /** Turns the surrounding ScrollView's scrolling off while a row is held. */
  onDragActive?: (active: boolean) => void;
  gap?: number;
}

export function ReorderableList<T>({ items, keyOf, canDrag, renderItem, onDrop, onNudge, canNudge, onDragActive, gap = 0 }: Props<T>) {
  const heights = useRef<number[]>([]);
  const offsets = useRef(new Map<string, Animated.Value>()).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const [active, setActive] = useState<number | null>(null);
  const hover = useRef<number | null>(null);

  const offsetFor = useCallback(
    (key: string) => {
      let value = offsets.get(key);
      if (!value) {
        value = new Animated.Value(0);
        offsets.set(key, value);
      }
      return value;
    },
    [offsets],
  );

  const rowTop = (index: number) => heights.current.slice(0, index).reduce((sum, h) => sum + h + gap, 0);

  /** The index a row dragged by `dy` would land on. */
  const targetIndex = (from: number, dy: number) => {
    const center = rowTop(from) + (heights.current[from] ?? 0) / 2 + dy;
    let top = 0;
    for (let i = 0; i < items.length; i += 1) {
      const h = (heights.current[i] ?? 0) + gap;
      if (center < top + h) return i;
      top += h;
    }
    return items.length - 1;
  };

  const shiftOthers = (from: number, to: number) => {
    const size = (heights.current[from] ?? 0) + gap;
    items.forEach((item, i) => {
      if (i === from) return;
      let shift = 0;
      if (to > from && i > from && i <= to) shift = -size;
      if (to < from && i >= to && i < from) shift = size;
      Animated.timing(offsetFor(keyOf(item)), { toValue: shift, duration: 140, useNativeDriver: true }).start();
    });
  };

  const reset = () => {
    dragY.setValue(0);
    items.forEach((item) => offsetFor(keyOf(item)).setValue(0));
    hover.current = null;
    setActive(null);
    onDragActive?.(false);
  };

  const responders = useMemo(
    () =>
      items.map((_, index) =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponder: () => true,
          onPanResponderTerminationRequest: () => false,
          onShouldBlockNativeResponder: () => true,
          onPanResponderGrant: () => {
            haptic.pickUp();
            hover.current = index;
            setActive(index);
            onDragActive?.(true);
          },
          onPanResponderMove: (_e, g) => {
            dragY.setValue(g.dy);
            const to = targetIndex(index, g.dy);
            if (to !== hover.current) {
              hover.current = to;
              haptic.select();
              shiftOthers(index, to);
            }
          },
          onPanResponderRelease: () => {
            const to = hover.current ?? index;
            haptic.drop();
            reset();
            if (to !== index) onDrop(index, to);
          },
          onPanResponderTerminate: () => reset(),
        }),
      ),
    // Rebuilt when the rows change, so each handler knows its row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, gap],
  );

  return (
    <View>
      {items.map((item, index) => {
        const key = keyOf(item);
        const draggable = canDrag(item, index);
        const isActive = active === index;
        const actions = onNudge
          ? ([
              ...(canNudge?.(index, -1) !== false && index > 0 ? [{ name: 'moveUp', label: 'Move up' }] : []),
              ...(canNudge?.(index, 1) !== false && index < items.length - 1 ? [{ name: 'moveDown', label: 'Move down' }] : []),
            ] as { name: string; label: string }[])
          : [];
        // Offered on the row's own focusable element, through the handle props (see DragHandleProps.a11y).
        return (
          <Animated.View
            key={key}
            onLayout={(e: LayoutChangeEvent) => {
              heights.current[index] = e.nativeEvent.layout.height;
            }}
            style={{
              marginBottom: gap,
              zIndex: isActive ? 10 : 0,
              elevation: isActive ? 8 : 0,
              transform: [{ translateY: isActive ? dragY : offsetFor(key) }, { scale: isActive ? 1.02 : 1 }],
              opacity: isActive ? 0.96 : 1,
            }}
          >
            {renderItem(
              item,
              index,
              draggable && responders[index]
                ? {
                    panHandlers: responders[index].panHandlers,
                    dragging: isActive,
                    a11y: {
                      accessibilityActions: actions,
                      onAccessibilityAction: (e) => {
                        if (e.nativeEvent.actionName === 'moveUp') onNudge?.(index, -1);
                        if (e.nativeEvent.actionName === 'moveDown') onNudge?.(index, 1);
                      },
                    },
                  }
                : null,
            )}
          </Animated.View>
        );
      })}
    </View>
  );
}
