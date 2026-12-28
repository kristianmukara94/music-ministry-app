// Keyboard focus on Windows: every native dialog gives the keyboard back to its window when it closes, the console's page is focused with its
// window, the projector opens without taking the focus, and the page can ask for its focus back. Fakes only; no Electron.
// Run with: env -u ELECTRON_RUN_AS_NODE node --test electron/focus-restore.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import {
  attachFocusKeeper,
  dialogOwner,
  ensureSenderFocus,
  installDialogFocusRestore,
  restoreWindowFocus,
  withFocusRestore,
} from './focus-restore.js';
import { createLineupPrinter } from './print-lineup.js';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** A stand-in BrowserWindow that logs focus calls: `win.focus` and `<name>.webContents.focus`. */
function fakeWindow(name, log, { visible = true, minimized = false, destroyed = false } = {}) {
  const win = new EventEmitter();
  win.webContents = { focus: () => log.push(`${name}.webContents.focus`), isDestroyed: () => false };
  win.focus = () => log.push(`${name}.focus`);
  win.isDestroyed = () => destroyed;
  win.isVisible = () => visible;
  win.isMinimized = () => minimized;
  return win;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('restoreWindowFocus focuses the window, then its page', () => {
  const log = [];
  assert.equal(restoreWindowFocus(fakeWindow('main', log)), true);
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus']);
});

test('restoreWindowFocus leaves a missing, destroyed, hidden or minimised window alone', () => {
  const log = [];
  assert.equal(restoreWindowFocus(null), false);
  assert.equal(restoreWindowFocus(fakeWindow('gone', log, { destroyed: true })), false);
  assert.equal(restoreWindowFocus(fakeWindow('hidden', log, { visible: false })), false, 'a start-up message box must not pop the console up early');
  assert.equal(restoreWindowFocus(fakeWindow('min', log, { minimized: true })), false);
  assert.deepEqual(log, []);
});

test('withFocusRestore gives the focus back after an async dialog resolves, and returns its answer', async () => {
  const log = [];
  const main = fakeWindow('main', log);
  let resolveDialog;
  const pending = withFocusRestore(() => new Promise((resolve) => (resolveDialog = resolve)), main);
  await tick();
  assert.deepEqual(log, [], 'nothing is focused while the dialog is open');
  resolveDialog({ canceled: false, filePaths: ['C:\\sample.docx'] });
  assert.deepEqual(await pending, { canceled: false, filePaths: ['C:\\sample.docx'] });
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus']);
});

test('withFocusRestore gives the focus back after a dialog that fails, and still rejects', async () => {
  const log = [];
  await assert.rejects(withFocusRestore(() => Promise.reject(new Error('sample failure')), fakeWindow('main', log)), /sample failure/);
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus']);
  log.length = 0;
  assert.throws(() => withFocusRestore(() => { throw new Error('sync failure'); }, fakeWindow('main', log)), /sync failure/);
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus']);
});

test('withFocusRestore works for a sync dialog, and a focus error never replaces the answer', () => {
  const log = [];
  assert.equal(withFocusRestore(() => 1, fakeWindow('main', log)), 1);
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus']);
  assert.equal(withFocusRestore(() => 2, null, () => { throw new Error('focus failed'); }), 2);
});

test('dialogOwner is the window passed to the dialog, else the operator window', () => {
  const log = [];
  const editor = fakeWindow('editor', log);
  const main = fakeWindow('main', log);
  assert.equal(dialogOwner([editor, { title: 'x' }], () => main), editor);
  assert.equal(dialogOwner([{ title: 'x' }], () => main), main, 'an options object is not a window');
  assert.equal(dialogOwner([null, { title: 'x' }], () => main), main);
  assert.equal(dialogOwner([{ title: 'x' }], () => null), null);
});

test('the dialog wrapper focuses the owner after showOpenDialog, showSaveDialog and showMessageBox close', async () => {
  const log = [];
  const main = fakeWindow('main', log);
  const editor = fakeWindow('editor', log);
  const calls = [];
  const dialog = {
    showOpenDialog: async (...args) => {
      calls.push(['open', args.length]);
      return { canceled: true, filePaths: [] };
    },
    showSaveDialog: async () => ({ canceled: false, filePath: 'C:\\sample.json' }),
    showMessageBox: async () => ({ response: 1 }),
    showMessageBoxSync: () => 0,
    showErrorBox: () => undefined,
  };
  installDialogFocusRestore(dialog, { fallbackWindow: () => main });

  assert.deepEqual(await dialog.showOpenDialog(editor, { properties: ['openFile'] }), { canceled: true, filePaths: [] });
  assert.deepEqual(calls, [['open', 2]], 'the arguments reach the real dialog unchanged');
  assert.deepEqual(log, ['editor.focus', 'editor.webContents.focus'], 'a dialog over the slide editor gives the editor its keyboard back');

  log.length = 0;
  assert.equal((await dialog.showSaveDialog({ title: 'Save' })).filePath, 'C:\\sample.json');
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus'], 'with no owner the operator console gets it');

  log.length = 0;
  assert.equal((await dialog.showMessageBox(main, { message: 'Sample' })).response, 1);
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus']);

  log.length = 0;
  assert.equal(dialog.showMessageBoxSync(main, { message: 'Sample' }), 0);
  dialog.showErrorBox('Sample', 'Sample');
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus', 'main.focus', 'main.webContents.focus']);
});

test('the dialog wrapper gives the focus back when the file dialog is cancelled or fails', async () => {
  const log = [];
  const main = fakeWindow('main', log);
  const dialog = { showOpenDialog: async () => { throw new Error('dialog failed'); } };
  installDialogFocusRestore(dialog, { fallbackWindow: () => main });
  await assert.rejects(dialog.showOpenDialog(main, {}), /dialog failed/);
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus']);
});

test('installing the dialog wrapper twice wraps once', async () => {
  const log = [];
  const main = fakeWindow('main', log);
  const dialog = { showOpenDialog: async () => ({ canceled: true }) };
  installDialogFocusRestore(dialog, { fallbackWindow: () => main });
  installDialogFocusRestore(dialog, { fallbackWindow: () => main });
  await dialog.showOpenDialog({});
  assert.deepEqual(log, ['main.focus', 'main.webContents.focus']);
});

test('attachFocusKeeper focuses the page whenever the window is focused, restored or shown', () => {
  const log = [];
  const main = fakeWindow('main', log);
  let focused = true;
  main.isFocused = () => focused;
  attachFocusKeeper(main);
  main.emit('focus');
  main.emit('restore');
  main.emit('show');
  assert.deepEqual(log, ['main.webContents.focus', 'main.webContents.focus', 'main.webContents.focus']);
  // Shown while another program is in front: the page is not focused, so the keyboard stays with that program.
  focused = false;
  main.emit('show');
  assert.equal(log.length, 3);
  // Another page of the window that had the keyboard gets it back instead.
  const browser = fakeWindow('browser', log);
  let holder = browser.webContents;
  const other = fakeWindow('other', log);
  attachFocusKeeper(other, { holder: () => holder });
  other.emit('focus');
  holder = null;
  other.emit('focus');
  assert.deepEqual(log.slice(3), ['browser.webContents.focus', 'other.webContents.focus']);
});

test('window:ensure-focus focuses only the asking page\'s own window', () => {
  const log = [];
  const editor = fakeWindow('editor', log);
  const sender = { id: 7 };
  assert.equal(ensureSenderFocus(sender, (contents) => (contents === sender ? editor : null)), true);
  assert.deepEqual(log, ['editor.focus', 'editor.webContents.focus']);
  assert.equal(ensureSenderFocus({ id: 8 }, () => null), false);
});

test('Print Lineup gives the keyboard back to the console after the system Print dialog closes', async () => {
  const log = [];
  const owner = fakeWindow('main', log);
  class FakeBrowserWindow {
    constructor() {
      this.destroyed = false;
      this.webContents = {
        executeJavaScript: async () => true,
        print: (_options, done) => done(false, 'cancelled'),
      };
    }
    async loadURL() {}
    isDestroyed() {
      return this.destroyed;
    }
    destroy() {
      this.destroyed = true;
      log.push('sheet.destroy');
    }
  }
  const printer = createLineupPrinter({ BrowserWindow: FakeBrowserWindow, showSaveDialog: async () => ({ canceled: true }), writeFile: async () => {} });
  const lineup = {
    type: 'pw',
    title: 'Sample Session',
    subtitle: 'Sample Day',
    minutes: 3,
    sections: [{ heading: 'Sample Segment', minutes: 3, entries: [{ number: '01', name: 'Sample Slot', kind: 'song', minutes: 3, items: [{ kind: 'song', title: 'Sample Song', key: 'G' }] }] }],
  };
  const result = await printer.print({ lineup, layout: 'double', mode: 'original', lang: 'en', church: 'Sample Parish' }, owner);
  assert.equal(result.canceled, true);
  assert.deepEqual(log, ['sheet.destroy', 'main.focus', 'main.webContents.focus']);
});

test('main.js wraps every dialog, keeps the console focused, and opens the projector without taking the focus', () => {
  const main = read('electron/main.js');
  assert.match(main, /installDialogFocusRestore\(dialog, \{ fallbackWindow: \(\) => windows\.operator \}\);/);
  assert.match(main, /windows\.operator = win;\n\s+\/\/[^\n]*\n\s+attachFocusKeeper\(win, \{ holder: \(\) => webLyrics\.keyHolder\(\) \}\);/);
  assert.match(main, /ipcMain\.handle\('window:ensure-focus'/);

  const projector = main.slice(main.indexOf('  projector: () => {'), main.indexOf('  lowerThird: () => {'));
  assert.ok(projector.length > 0);
  assert.match(projector, /show: false,/, 'created hidden');
  assert.match(projector, /if \(!parked\) win\.showInactive\(\);/, 'shown without activating');
  assert.doesNotMatch(projector, /win\.focus\(\)/, 'never focused');
  assert.doesNotMatch(projector, /win\.show\(\)/, 'never shown with activation');

  // Every other window the app opens on its own either never shows, shows inactive, or cannot take focus.
  const lowerThird = main.slice(main.indexOf('  lowerThird: () => {'), main.indexOf('  preview: () => openPreviewWindow()'));
  assert.match(lowerThird, /focusable: false,/, 'the lower-third window cannot take focus');
  assert.match(main, /win\.once\('ready-to-show', \(\) => win\.showInactive\(\)\);/, 'the confidence mirror shows inactive');
  assert.match(read('electron/windows.js'), /focusable: false,/, 'the failover surface cannot take focus');
});

test('the preload exposes ensureFocus on the window:ensure-focus channel', () => {
  assert.match(read('electron/preload.cjs'), /ensureFocus: \(\) => ipcRenderer\.invoke\('window:ensure-focus'\)/);
});
