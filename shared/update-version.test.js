import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareVersions,
  clearDismissed,
  describeUpdateError,
  GITHUB_INSTALLER_LABEL,
  NETWORK_ERROR_MESSAGE,
  SIGNATURE_ERROR_MESSAGE,
  dismissedVersion,
  dismissVersion,
  highlights,
  isNewerVersion,
  PANEL_DISMISS_KEY,
  PANEL_HIDDEN,
  panelActed,
  panelReducer,
  panelView,
  parseVersion,
  readLatestRelease,
} from './update-version.js';

test('versions compare by strict semver, with or without a v', () => {
  assert.equal(compareVersions('1.0.105', '1.0.104'), 1);
  assert.equal(compareVersions('v1.0.104', '1.0.104'), 0);
  assert.equal(compareVersions('1.0.99', '1.0.100'), -1, 'numeric, not text, order');
  assert.equal(compareVersions('2.0.0', '1.99.99'), 1);
  assert.equal(compareVersions('1.1.0', '1.0.999'), 1);
  assert.equal(compareVersions('1.0.105-beta.1', '1.0.105'), -1, 'a pre-release is older than its release');
  assert.equal(compareVersions('1.0.105-beta.2', '1.0.105-beta.10'), -1);
  assert.equal(compareVersions('1.0.105-alpha', '1.0.105-beta'), -1);
  assert.equal(compareVersions('1.0.105-beta', '1.0.105-beta.1'), -1);
  assert.equal(compareVersions('1.0.105+build.7', '1.0.105'), 0, 'build metadata is ignored');
});

test('anything that is not strict semver is never an update', () => {
  for (const bad of ['1.0', '1.0.104.1', 'latest', '01.0.0', '', null, undefined, 105]) {
    assert.equal(parseVersion(bad), null, String(bad));
    assert.equal(isNewerVersion(bad, '1.0.104'), false, String(bad));
  }
  assert.throws(() => compareVersions('1.0', '1.0.0'));
  assert.equal(isNewerVersion('1.0.105', '1.0.104'), true);
  assert.equal(isNewerVersion('1.0.104', '1.0.104'), false);
  assert.equal(isNewerVersion('1.0.103', '1.0.104'), false);
});

test('the latest release is read from the GitHub API answer', () => {
  const release = readLatestRelease({
    tag_name: 'v1.0.105',
    published_at: '2026-12-01T00:00:00Z',
    html_url: 'https://github.com/o/r/releases/tag/v1.0.105',
    body: 'Notes',
    assets: [
      { name: 'latest.yml', browser_download_url: 'https://github.com/o/r/releases/download/v1.0.105/latest.yml' },
      { name: 'APCCMMA-Setup-1.0.105.exe', browser_download_url: 'https://github.com/o/r/releases/download/v1.0.105/APCCMMA-Setup-1.0.105.exe' },
    ],
  });
  assert.equal(release.version, '1.0.105');
  assert.equal(release.downloadUrl, 'https://github.com/o/r/releases/download/v1.0.105/APCCMMA-Setup-1.0.105.exe');
  assert.equal(release.releaseUrl, 'https://github.com/o/r/releases/tag/v1.0.105');
  assert.equal(readLatestRelease({ tag_name: 'v1.0.105', draft: true }), null);
  assert.equal(readLatestRelease({ tag_name: 'v1.0.105', prerelease: true }), null);
  assert.equal(readLatestRelease({ tag_name: 'nightly' }), null);
  assert.equal(readLatestRelease(null), null);
  const elsewhere = readLatestRelease({ tag_name: '1.0.105', html_url: 'https://evil.example/', assets: [{ name: 'a.exe', browser_download_url: 'http://github.com/a.exe' }] });
  assert.equal(elsewhere.releaseUrl, null, 'only github.com pages are kept');
  assert.equal(elsewhere.downloadUrl, null);
});

/** A sessionStorage stand-in. */
function memoryStorage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) };
}

test('dismissing hides the panel for that version only', () => {
  const storage = memoryStorage();
  assert.equal(dismissedVersion(storage), null);
  dismissVersion(storage, '1.0.105');
  assert.equal(storage.getItem(PANEL_DISMISS_KEY), '1.0.105');
  const found = panelReducer(PANEL_HIDDEN, { channel: 'UPDATE_AVAILABLE', payload: { version: '1.0.105', notes: '' } });
  assert.equal(panelView(found, '1.0.104', dismissedVersion(storage)), null);
  const newer = panelReducer(found, { channel: 'UPDATE_AVAILABLE', payload: { version: '1.0.106', notes: '' } });
  assert.ok(panelView(newer, '1.0.104', dismissedVersion(storage)), 'a newer release shows again');
  // A manual check from Settings forgets the dismissal, so the card comes back.
  clearDismissed(storage);
  assert.ok(panelView(found, '1.0.104', dismissedVersion(storage)));
  // Storage that throws (blocked, full) never breaks the panel.
  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
  assert.equal(dismissedVersion(broken), null);
  assert.doesNotThrow(() => dismissVersion(broken, '1.0.105'));
});

test('panel states: hidden, available, downloading, ready', () => {
  assert.equal(panelView(PANEL_HIDDEN, '1.0.104', null), null);

  const info = { version: '1.0.105', notes: '## What\'s Changed\n* **Planner:** faster\n* `Lower third` fix', releaseDate: null };
  let state = panelReducer(PANEL_HIDDEN, { channel: 'UPDATE_AVAILABLE', payload: info });
  let view = panelView(state, '1.0.104', null);
  assert.equal(view.badge, 'UPDATE AVAILABLE');
  assert.equal(view.title, 'APCCMMA v1.0.105');
  assert.equal(view.installed, 'Installed: v1.0.104');
  assert.deepEqual(view.notes, ['Planner: faster', 'Lower third fix']);
  assert.deepEqual(view.primary, { action: 'download', label: 'Download & Install' });
  assert.equal(view.progress, null);

  state = panelReducer(panelActed(state), { channel: 'UPDATE_PROGRESS', payload: { percent: 45.4, transferred: 1, total: 2, bytesPerSecond: 1 } });
  view = panelView(state, '1.0.104', null);
  assert.equal(view.progress, 'Downloading update… 45%');
  assert.equal(view.primary, null);

  state = panelReducer(state, { channel: 'UPDATE_DOWNLOADED', payload: info });
  view = panelView(state, '1.0.104', null);
  assert.equal(view.badge, 'UPDATE READY');
  assert.deepEqual(view.primary, { action: 'install', label: 'Restart to Update' });

  assert.equal(panelReducer(state, { channel: 'UPDATE_NOT_AVAILABLE', payload: { version: '1.0.104' } }).phase, 'hidden');
});

test('an update found through the GitHub fallback offers the installer download', () => {
  const state = panelReducer(PANEL_HIDDEN, { channel: 'UPDATE_AVAILABLE', payload: { version: '1.0.105', notes: '', manualInstall: true, downloadUrl: 'x' } });
  assert.deepEqual(panelView(state, '1.0.104', null).primary, { action: 'open-download', label: 'Download Installer' });
});

test('the panel never offers a version that is not newer than the installed one', () => {
  const state = panelReducer(PANEL_HIDDEN, { channel: 'UPDATE_AVAILABLE', payload: { version: '1.0.104', notes: '' } });
  assert.equal(panelView(state, '1.0.104', null), null);
});

test('errors and pauses show only after the operator pressed a panel button', () => {
  const found = panelReducer(PANEL_HIDDEN, { channel: 'UPDATE_AVAILABLE', payload: { version: '1.0.105', notes: '' } });
  const error = { channel: 'UPDATE_ERROR', payload: { message: 'net::ERR_INTERNET_DISCONNECTED' } };
  assert.equal(panelReducer(found, error), found, 'a background failure changes nothing');
  assert.equal(panelReducer(PANEL_HIDDEN, error), PANEL_HIDDEN, 'and never opens the panel');
  const failed = panelReducer(panelActed(found), error);
  assert.equal(panelView(failed, '1.0.104', null).message, NETWORK_ERROR_MESSAGE);
  assert.equal(panelView(failed, '1.0.104', null).primary.action, 'download', 'the operator can try again');
  assert.deepEqual(panelView(failed, '1.0.104', null).secondary, { action: 'open-download', label: GITHUB_INSTALLER_LABEL });
  const paused = panelReducer(panelActed(found), { channel: 'UPDATE_PAUSED', payload: { reason: 'metered' } });
  assert.deepEqual(panelView(paused, '1.0.104', null).primary, { action: 'download-anyway', label: 'Download Anyway' });
});

test('release highlights fall back to a summary when the notes are empty', () => {
  assert.deepEqual(highlights(''), ['Bug fixes and improvements. See the release notes for details.']);
  assert.equal(highlights('a\nb\nc\nd\ne\nf').length, 4);
  assert.ok(highlights('x'.repeat(300))[0].length <= 140);
});

// electron-updater's real message: the PowerShell dump is pretty-printed JSON over many lines.
const SIGNATURE_DUMP = `New version 1.0.106 is not signed by the application owner: publisherNames: APCCMMA Presentation, raw info: {
  "SignerCertificate": {
    "Subject": "CN=APCCMMA Presentation",
    "Thumbprint": "C9C6FF08F9FB07AA401D977D7DA9471011DBCA30"
  },
  "Status": 1,
  "StatusMessage": "A certificate chain processed, but terminated in a root certificate which is not trusted by the trust provider.",
  "Path": "C:\\Users\\x\\AppData\\Local\\apccmma-updater\\pending\\temp-APCCMMA-Setup-1.0.106.exe"
}`;

test('update errors: the certificate dump never reaches the operator', () => {
  const err = Object.assign(new Error(SIGNATURE_DUMP), { code: 'ERR_UPDATER_INVALID_SIGNATURE' });
  assert.deepEqual(describeUpdateError(err), { kind: 'signature', message: SIGNATURE_ERROR_MESSAGE });
  // Without the code too (a message that went through IPC), and wrapped by a failed invoke.
  const wrapped = describeUpdateError(`Error invoking remote method 'START_UPDATE_DOWNLOAD': Error: ${SIGNATURE_DUMP}`);
  assert.equal(wrapped.kind, 'signature');
  assert.doesNotMatch(wrapped.message, /raw info|Thumbprint|\{/);
  // Idempotent: a payload the main process already cleaned stays the same.
  assert.deepEqual(describeUpdateError(describeUpdateError(err)), { kind: 'signature', message: SIGNATURE_ERROR_MESSAGE });
  assert.deepEqual(describeUpdateError({ message: SIGNATURE_ERROR_MESSAGE }), { kind: 'signature', message: SIGNATURE_ERROR_MESSAGE });
});

test('update errors: any raw info tail is cut, network failures are explained, long text is shortened', () => {
  assert.equal(describeUpdateError('Something odd, raw info: {\n "a": 1\n}').message, 'Something odd');
  assert.equal(describeUpdateError(new TypeError('fetch failed')).kind, 'network');
  assert.equal(describeUpdateError('net::ERR_NAME_NOT_RESOLVED').message, NETWORK_ERROR_MESSAGE);
  assert.match(describeUpdateError('Cannot find latest.yml in the latest release artifacts').message, /not on GitHub yet/);
  assert.equal(describeUpdateError('').message, 'The update failed.');
  assert.ok(describeUpdateError('x'.repeat(1000)).message.length <= 300);
  assert.equal(describeUpdateError('Updates can only be checked in the installed app.').message, 'Updates can only be checked in the installed app.');
});

test('a signature error makes the GitHub installer the panel\'s main button', () => {
  const found = panelReducer(PANEL_HIDDEN, { channel: 'UPDATE_AVAILABLE', payload: { version: '1.0.107', notes: '' } });
  const failed = panelReducer(panelActed(found), { channel: 'UPDATE_ERROR', payload: { message: SIGNATURE_DUMP } });
  const view = panelView(failed, '1.0.105', null);
  assert.equal(view.message, SIGNATURE_ERROR_MESSAGE);
  assert.deepEqual(view.primary, { action: 'open-download', label: GITHUB_INSTALLER_LABEL });
  assert.equal(view.secondary, null, 'retrying in the app would fail the same way');
  // Pressing it clears the error until the next event.
  assert.equal(panelActed(failed).errorKind, null);
});
