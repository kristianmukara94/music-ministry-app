// The update checks: the GitHub Releases fallback, silent failure offline, and the background schedule.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

register('./test-support/electron-hook.mjs', import.meta.url);
const { setupUpdater } = await import('./updater.js');

const LATEST = {
  tag_name: 'v1.0.105',
  draft: false,
  prerelease: false,
  published_at: '2026-12-01T00:00:00Z',
  html_url: 'https://github.com/kristianmukara94/music-ministry-app/releases/tag/v1.0.105',
  body: '* **Planner:** faster loading\n* Fixed the lower third',
  assets: [
    { name: 'APCCMMA-Setup-1.0.105.exe.blockmap', browser_download_url: 'https://github.com/x/y/releases/download/v1.0.105/a.blockmap' },
    { name: 'APCCMMA-Setup-1.0.105.exe', browser_download_url: 'https://github.com/x/y/releases/download/v1.0.105/APCCMMA-Setup-1.0.105.exe' },
  ],
};

/** A set-up updater with every outside effect recorded. */
function rig(t, { version = '1.0.104', checkForUpdates, downloadUpdate, fetchImpl, packaged = true } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'apccmma-updater-test-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const handlers = new Map();
  const sent = [];
  const opened = [];
  const scheduled = [];
  const intervals = [];
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args.join(' ')));
  const listeners = {};
  const autoUpdater = {
    on: (event, fn) => (listeners[event] = fn),
    checkForUpdates: checkForUpdates ?? (async () => {}),
    downloadUpdate: downloadUpdate ?? (async () => {}),
  };
  const { startBackgroundChecks } = setupUpdater({
    userData,
    ipc: { handle: (channel, fn) => handlers.set(channel, fn) },
    electronApp: { isPackaged: packaged, getVersion: () => version },
    load: () => ({ autoUpdater }),
    schedule: (fn, ms) => scheduled.push({ fn, ms }),
    every: (fn, ms) => {
      intervals.push({ fn, ms });
      return null;
    },
    fetchImpl: fetchImpl ?? (async () => ({ ok: true, json: async () => LATEST })),
    windows: () => [{ isDestroyed: () => false, webContents: { send: (channel, payload) => sent.push({ channel, payload }) } }],
    openExternal: async (url) => opened.push(url),
    verifySignature,
    platform: 'win32',
  });
  return { handlers, sent, opened, scheduled, intervals, warnings, startBackgroundChecks, autoUpdater, listeners };
}

const verifySignature = async () => null;

const failingUpdater = async () => {
  throw new Error('Cannot find latest.yml');
};
const offline = async () => {
  throw new TypeError('fetch failed');
};

test('background checks start after the console is shown: once at 10 s, then every 6 hours', (t) => {
  const r = rig(t);
  assert.equal(r.scheduled.length, 0);
  r.startBackgroundChecks();
  r.startBackgroundChecks();
  assert.equal(r.scheduled.length, 1, 'starting twice schedules once');
  assert.equal(r.scheduled[0].ms, 10_000);
  assert.deepEqual(
    r.intervals.map((i) => i.ms),
    [6 * 60 * 60 * 1000],
  );
});

test('a development run never checks in the background', (t) => {
  const r = rig(t, { packaged: false });
  r.startBackgroundChecks();
  assert.equal(r.scheduled.length, 0);
  assert.equal(r.intervals.length, 0);
});

test('when electron-updater cannot check, the GitHub Releases API finds the newer release', async (t) => {
  const r = rig(t, { checkForUpdates: failingUpdater });
  await r.handlers.get('app:check-for-updates')();
  const available = r.sent.find((e) => e.channel === 'UPDATE_AVAILABLE');
  assert.ok(available, 'the update is announced');
  assert.equal(available.payload.version, '1.0.105');
  assert.equal(available.payload.manualInstall, true);
  assert.match(available.payload.downloadUrl, /APCCMMA-Setup-1\.0\.105\.exe$/);
  assert.equal(available.payload.releaseUrl, LATEST.html_url);
  assert.ok(!r.sent.some((e) => e.channel === 'UPDATE_ERROR'), 'the updater failure is not shown when the fallback answered');

  // Download opens the installer in the browser; Release Notes opens the release page.
  await r.handlers.get('START_UPDATE_DOWNLOAD')(null, {});
  await r.handlers.get('updater:open-release')();
  assert.deepEqual(r.opened, [available.payload.downloadUrl, LATEST.html_url]);
});

test('the fallback reports no update when the latest release is not newer', async (t) => {
  const r = rig(t, { version: '1.0.105', checkForUpdates: failingUpdater });
  await r.handlers.get('CHECK_FOR_UPDATES')();
  assert.deepEqual(
    r.sent.map((e) => e.channel),
    ['UPDATE_NOT_AVAILABLE'],
  );
});

test('a background check offline or rate-limited fails silently', async (t) => {
  for (const fetchImpl of [offline, async () => ({ ok: false, status: 403, json: async () => ({}) })]) {
    const r = rig(t, { checkForUpdates: failingUpdater, fetchImpl });
    r.startBackgroundChecks();
    r.scheduled[0].fn();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(r.sent, [], 'nothing reaches the page');
    assert.equal(r.warnings.length, 1, 'only a log line');
  }
});

test('a background check whose updater module cannot load fails silently too', async (t) => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'apccmma-updater-test-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  t.mock.method(console, 'warn', () => undefined);
  const sent = [];
  const scheduled = [];
  const { startBackgroundChecks } = setupUpdater({
    userData,
    ipc: { handle: () => undefined },
    electronApp: { isPackaged: true, getVersion: () => '1.0.104' },
    load: () => {
      throw new Error('electron-updater is missing');
    },
    schedule: (fn) => scheduled.push(fn),
    every: () => null,
    fetchImpl: offline,
    windows: () => [{ isDestroyed: () => false, webContents: { send: (channel) => sent.push(channel) } }],
  });
  startBackgroundChecks();
  assert.doesNotThrow(() => scheduled[0]());
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(sent, []);
});

test('a manual check offline reports the error the operator asked about', async (t) => {
  const r = rig(t, { checkForUpdates: failingUpdater, fetchImpl: offline });
  await r.handlers.get('CHECK_FOR_UPDATES')();
  assert.deepEqual(
    r.sent.map((e) => e.channel),
    ['UPDATE_ERROR'],
  );
});

test('a background check announces a found update once per version, and respects a skipped version', async (t) => {
  const r = rig(t, { checkForUpdates: failingUpdater });
  r.startBackgroundChecks();
  r.scheduled[0].fn();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(r.sent.filter((e) => e.channel === 'UPDATE_AVAILABLE').length, 1);

  await r.handlers.get('updater:skip-version')(null, '1.0.105');
  r.intervals[0].fn();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(r.sent.filter((e) => e.channel === 'UPDATE_AVAILABLE').length, 1, 'the skipped version stays quiet');
});

test('a manual check during a background check joins it and reports its result', async (t) => {
  let release;
  const r = rig(t, {
    checkForUpdates: failingUpdater,
    fetchImpl: () => new Promise((resolve) => (release = () => resolve({ ok: false, status: 503, json: async () => ({}) }))),
  });
  r.startBackgroundChecks();
  r.scheduled[0].fn();
  await new Promise((resolve) => setTimeout(resolve, 10));
  const manual = r.handlers.get('CHECK_FOR_UPDATES')();
  release();
  await manual;
  assert.deepEqual(
    r.sent.map((e) => e.channel),
    ['UPDATE_CHECKING', 'UPDATE_ERROR'],
  );
});

test('the open handlers only ever open github.com addresses', async (t) => {
  const r = rig(t, {
    checkForUpdates: failingUpdater,
    fetchImpl: async () => ({ ok: true, json: async () => ({ ...LATEST, html_url: 'https://evil.example/x', assets: [{ name: 'a.exe', browser_download_url: 'file:///C:/a.exe' }] }) }),
  });
  await r.handlers.get('CHECK_FOR_UPDATES')();
  await r.handlers.get('updater:open-download')();
  await r.handlers.get('updater:open-release')();
  for (const url of r.opened) assert.match(url, /^https:\/\/github\.com\//);
});

test('the parish signature check replaces electron-updater\'s own on Windows', async (t) => {
  const r = rig(t);
  await r.handlers.get('CHECK_FOR_UPDATES')();
  assert.equal(r.autoUpdater.verifyUpdateCodeSignature, verifySignature);
});

test('a refused installer reports a short message and opens the installer on GitHub', async (t) => {
  const dump = 'New version 1.0.107 is not signed by the application owner: publisherNames: APCCMMA Presentation, raw info: {\n  "Status": 1\n}';
  const r = rig(t, {
    version: '1.0.105',
    checkForUpdates: async function () {
      r.listeners['update-available']({ version: '1.0.107', files: [{ url: 'APCCMMA-Setup-1.0.107.exe' }], path: 'APCCMMA-Setup-1.0.107.exe' });
    },
    downloadUpdate: async () => {
      throw Object.assign(new Error(dump), { code: 'ERR_UPDATER_INVALID_SIGNATURE' });
    },
  });
  await r.handlers.get('CHECK_FOR_UPDATES')();
  await r.handlers.get('START_UPDATE_DOWNLOAD')(null, { force: true });
  const error = r.sent.find((e) => e.channel === 'UPDATE_ERROR');
  assert.equal(error.payload.kind, 'signature');
  assert.doesNotMatch(error.payload.message, /raw info|Status/);
  assert.ok(r.warnings.some((w) => w.includes('raw info')), 'the full error is kept in the log');
  await r.handlers.get('updater:open-download')();
  assert.deepEqual(r.opened, ['https://github.com/kristianmukara94/music-ministry-app/releases/download/v1.0.107/APCCMMA-Setup-1.0.107.exe']);
});
