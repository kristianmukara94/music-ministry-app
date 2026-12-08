// Click-to-recover for the console's keyboard on Windows. Chromium there can be left with a page that takes clicks but no typing: the window
// is in front, but its page does not hold the keyboard (after a native dialog, or another window taking the focus). A click in a text field
// while that is so asks the main process to give this window's page the keyboard again, then puts the caret in the field the operator chose.
import { editableTargetOf, needsFocusRecovery } from '../../shared/typing-target.js';
import { bridge } from '../live/bridge';

let installed = false;

/**
 * Installs the guard on this window. For the operator console and the slide editor only: the output windows take no typing. Also wraps the
 * browser's own alert, confirm and prompt (none are used by the app any more; see src/components/AppDialog.tsx), so one that slips back in
 * still gives the keyboard back when it closes.
 */
export function installFocusRecovery(): void {
  if (installed || typeof window === 'undefined' || !bridge.isElectron) return;
  installed = true;

  let asking = false;
  const recover = (field: HTMLElement | null) => {
    if (asking) return;
    asking = true;
    void bridge.system
      .ensureFocus()
      .catch(() => false)
      .then(() => {
        asking = false;
        if (field?.isConnected && document.activeElement !== field) field.focus({ preventScroll: true });
      });
  };

  window.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 0) return;
      const field = editableTargetOf(e.target);
      if (!field) return;
      // Checked once the click's own default action has had its turn to place the caret (and to activate the window, for a click that
      // came from another program).
      window.setTimeout(() => {
        if (!field.isConnected) return;
        const stuck = needsFocusRecovery({
          target: field,
          activeElement: document.activeElement,
          documentHasFocus: document.hasFocus(),
          defaultPrevented: e.defaultPrevented,
        });
        if (stuck) recover(field);
      }, 0);
    },
    true,
  );

  // The native dialogs block the page and, on Windows, can leave it without the keyboard when they close.
  for (const name of ['alert', 'confirm', 'prompt'] as const) {
    const original = window[name] as (...args: unknown[]) => unknown;
    if (typeof original !== 'function') continue;
    (window as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      try {
        return original.apply(window, args);
      } finally {
        recover(back);
      }
    };
  }
}
