export function isTypingTarget(target: unknown): boolean;
export function isTypingKeyEvent(event: { target: EventTarget | null } | null | undefined): boolean;
export function editableTargetOf(target: EventTarget | null): HTMLElement | null;
export function needsFocusRecovery(input: {
  target: HTMLElement | null;
  activeElement: Element | null;
  documentHasFocus: boolean;
  defaultPrevented?: boolean;
}): boolean;
