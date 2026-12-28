// Keyboard focus for the operator console on Windows.
//
// Chromium on Windows can be left with a window that takes clicks but no key presses: the window is in front, yet its page (webContents) no
// longer holds the keyboard. Typing then does nothing in any field until the operator switches to another program and back. It happens after
// a native dialog closes (file pickers, message boxes) and when another APCCMMA window, such as the projector, takes the focus when it opens.
// This module gives the keyboard back to the page in each of those cases.

const WRAPPED = Symbol.for('apccmma.dialogFocusRestore');

/** The dialog functions that open a native, modal window. Each one is wrapped so the owner window gets the keyboard back when it closes. */
export const ASYNC_DIALOGS = Object.freeze(['showOpenDialog', 'showSaveDialog', 'showMessageBox']);
export const SYNC_DIALOGS = Object.freeze(['showOpenDialogSync', 'showSaveDialogSync', 'showMessageBoxSync', 'showErrorBox']);

/** True for a live BrowserWindow (or a test double of one): it has a webContents and has not been destroyed. */
export function isLiveWindow(win) {
  if (!win || typeof win !== 'object' || !win.webContents) return false;
  try {
    return typeof win.isDestroyed !== 'function' || !win.isDestroyed();
  } catch {
    return false;
  }
}

/**
 * Gives `win`'s page the keyboard: the window is focused, then its webContents. A hidden or minimised window is left alone, so a message box
 * shown during start-up never pops the console up early. True when the focus was given.
 */
export function restoreWindowFocus(win) {
  if (!isLiveWindow(win)) return false;
  try {
    if (typeof win.isVisible === 'function' && !win.isVisible()) return false;
    if (typeof win.isMinimized === 'function' && win.isMinimized()) return false;
    win.focus();
    if (win.webContents && !(win.webContents.isDestroyed?.() ?? false)) win.webContents.focus();
    return true;
  } catch {
    return false;
  }
}

/** The window a dialog was opened over (its first argument, when that is a window), else the fallback (the operator console). */
export function dialogOwner(args, fallbackWindow) {
  const first = args[0];
  if (isLiveWindow(first)) return first;
  const fallback = typeof fallbackWindow === 'function' ? fallbackWindow() : fallbackWindow;
  return isLiveWindow(fallback) ? fallback : null;
}

/**
 * Runs `run()` (sync or async) and afterwards, whether it succeeded or threw, gives the keyboard back to `target()`'s window. Returns what
 * `run` returns, so a caller awaits the same answer as before.
 */
export function withFocusRestore(run, target, restore = restoreWindowFocus) {
  const refocus = () => {
    try {
      restore(typeof target === 'function' ? target() : target);
    } catch {
      // Giving the focus back must never turn a dialog's answer into an error.
    }
  };
  let result;
  try {
    result = run();
  } catch (err) {
    refocus();
    throw err;
  }
  if (result && typeof result.then === 'function') {
    return Promise.resolve(result).finally(refocus);
  }
  refocus();
  return result;
}

/**
 * Wraps Electron's `dialog` in place, so every module that calls `dialog.showOpenDialog`, `showSaveDialog`, `showMessageBox` (and their sync
 * forms, and showErrorBox) gives the keyboard back to the dialog's owner window, or to `fallbackWindow()` when it has none, as soon as the
 * dialog closes. Safe to call twice. Returns the dialog.
 */
export function installDialogFocusRestore(dialog, { fallbackWindow, restore = restoreWindowFocus } = {}) {
  if (!dialog || dialog[WRAPPED]) return dialog;
  for (const name of [...ASYNC_DIALOGS, ...SYNC_DIALOGS]) {
    const original = dialog[name];
    if (typeof original !== 'function') continue;
    dialog[name] = function focusRestoringDialog(...args) {
      return withFocusRestore(() => original.apply(this, args), () => dialogOwner(args, fallbackWindow), restore);
    };
  }
  Object.defineProperty(dialog, WRAPPED, { value: true });
  return dialog;
}

/**
 * Keeps a window's page holding the keyboard: whenever the window itself is focused, restored from the taskbar or shown, its webContents is
 * focused too. Windows can activate the frame without passing the keyboard on to the page. A window shown without being activated (another
 * program is in front) is left alone, so showing it never pulls the keyboard from that program. `holder()` names another page of the window
 * that had the keyboard (the Find Lyrics browser), which then gets it back instead.
 */
export function attachFocusKeeper(win, { holder = () => null } = {}) {
  if (!isLiveWindow(win)) return;
  const give = () => {
    if (isLiveWindow(win) && !(win.webContents.isDestroyed?.() ?? false)) (holder() ?? win.webContents).focus();
  };
  win.on('focus', give);
  win.on('restore', give);
  win.on('show', () => {
    if (typeof win.isFocused !== 'function' || win.isFocused()) give();
  });
}

/**
 * The `window:ensure-focus` answer: the page that asked (the operator console or a slide editor) clicked a text field while its document had
 * no keyboard focus. Only the asking page's own window is focused. True when it was.
 */
export function ensureSenderFocus(sender, fromWebContents) {
  return restoreWindowFocus(fromWebContents(sender));
}
