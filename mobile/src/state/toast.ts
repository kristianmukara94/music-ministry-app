// Non-blocking messages ("Added to 25 Dec · Offertory", "Synced"). Announced to VoiceOver/TalkBack as they appear.
import { AccessibilityInfo } from 'react-native';
import { create } from 'zustand';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastState {
  toasts: Toast[];
}

export const useToasts = create<ToastState>(() => ({ toasts: [] }));

let next = 1;
const TOAST_MS = 3200;

export function showToast(message: string, tone: ToastTone = 'info'): void {
  const id = next++;
  useToasts.setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, tone }] }));
  AccessibilityInfo.announceForAccessibility(message);
  setTimeout(() => useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), TOAST_MS);
}

export const dismissToast = (id: number): void => useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
