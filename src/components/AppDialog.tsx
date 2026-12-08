// The app's own OK / Cancel and message boxes, in place of the browser's window.confirm and window.alert. Those are native, blocking
// dialogs, and on Windows Electron they can leave the console taking clicks but no typing when they close. These are ordinary React boxes:
// `await confirmDialog(text)` answers true for OK, false for Cancel or Escape.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { useT } from '../i18n/strings';
import { NO_DRAG } from './appRegion';

export interface ConfirmOptions {
  /** A heading above the message. */
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

interface Request extends ConfirmOptions {
  id: number;
  kind: 'confirm' | 'alert';
  message: string;
  resolve: (ok: boolean) => void;
}

const useDialogs = create<{ queue: Request[] }>()(() => ({ queue: [] }));
let nextId = 1;

function ask(kind: Request['kind'], message: string, options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    useDialogs.setState((s) => ({ queue: [...s.queue, { ...options, id: nextId++, kind, message: String(message ?? ''), resolve }] }));
  });
}

/** Asks an OK / Cancel question. True for OK; false for Cancel or Escape. Questions asked together are shown one after another. */
export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return ask('confirm', message, options);
}

/** Shows a message with one OK button. Resolves when it is closed. */
export async function alertDialog(message: string, options: ConfirmOptions = {}): Promise<void> {
  await ask('alert', message, options);
}

/** An error's message, as a message box. For `.catch(alertError)`. */
export function alertError(err: unknown): void {
  void alertDialog(err instanceof Error ? err.message : String(err));
}

/** True while one of these boxes is on screen. */
export function isAppDialogOpen(): boolean {
  return useDialogs.getState().queue.length > 0;
}

function settle(id: number, ok: boolean) {
  const request = useDialogs.getState().queue.find((r) => r.id === id);
  if (!request) return;
  useDialogs.setState((s) => ({ queue: s.queue.filter((r) => r.id !== id) }));
  request.resolve(request.kind === 'confirm' ? ok : true);
}

const FOCUSABLE = 'button:not([disabled])';

/**
 * While a box is up, no key reaches anything behind it, as with the native dialogs: no slide steps on Enter or Space, no hotkey fires. Added
 * when this module is first imported (App.tsx imports it before anything mounts), so it runs before every other window listener, capture
 * ones included. Escape cancels, Tab stays inside the box, and Enter or Space work the focused button as usual.
 */
function guardKeys(e: KeyboardEvent) {
  const request = useDialogs.getState().queue[0];
  if (!request) return;
  e.stopImmediatePropagation();
  if (e.type !== 'keydown') return;
  const box = document.querySelector<HTMLElement>('[data-app-dialog]');
  const inBox = Boolean(box && document.activeElement && box.contains(document.activeElement));
  if (e.key === 'Escape') {
    e.preventDefault();
    settle(request.id, false);
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const buttons = box ? [...box.querySelectorAll<HTMLElement>(FOCUSABLE)] : [];
    if (buttons.length === 0) return;
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
    buttons[next].focus();
  } else if (!inBox) {
    // The focus slipped out of the box: the key is not typed into the page behind it. Enter still answers OK.
    e.preventDefault();
    if (e.key === 'Enter') settle(request.id, true);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', guardKeys, true);
  window.addEventListener('keyup', guardKeys, true);
}

const BUTTON =
  'h-10 rounded-lg border px-4 text-xs font-bold tracking-wider uppercase focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none';

/** Draws the box at the front of the queue. Mounted once in each window that asks questions (the console and the slide editor). */
export function AppDialogHost() {
  const t = useT();
  const request = useDialogs((s) => s.queue[0] ?? null);
  const okRef = useRef<HTMLButtonElement>(null);
  const id = request?.id ?? null;

  // OK has the focus first, as it did in the native dialog. Closing gives the focus back to what had it before.
  useEffect(() => {
    if (id == null) return undefined;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    okRef.current?.focus();
    return () => {
      if (back?.isConnected && !isAppDialogOpen()) back.focus({ preventScroll: true });
    };
  }, [id]);

  if (!request) return null;
  const titleId = `app-dialog-title-${request.id}`;
  const messageId = `app-dialog-message-${request.id}`;
  return createPortal(
    <div className="no-drag fixed inset-0 z-[9000] flex items-center justify-center bg-black/70 p-4" style={NO_DRAG} data-app-dialog-backdrop>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={request.title ? titleId : undefined}
        aria-describedby={messageId}
        data-app-dialog
        style={NO_DRAG}
        className="flex max-h-[80vh] w-full max-w-md flex-col gap-5 rounded-xl border border-line bg-surface p-6 shadow-2xl"
      >
        {request.title && (
          <h2 id={titleId} className="text-lg font-bold tracking-tight text-fg">
            {request.title}
          </h2>
        )}
        <p id={messageId} className="overflow-y-auto text-sm whitespace-pre-line text-fg">
          {request.message}
        </p>
        <div className="flex justify-end gap-2">
          {request.kind === 'confirm' && (
            <button type="button" onClick={() => settle(request.id, false)} className={`${BUTTON} border-fg/20 bg-panel-2 text-fg hover:border-fg/40`}>
              {request.cancelLabel ?? t('dialog.cancel')}
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            onClick={() => settle(request.id, true)}
            className={`${BUTTON} border-accent bg-accent text-on-accent hover:brightness-110`}
          >
            {request.confirmLabel ?? t('dialog.ok')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
