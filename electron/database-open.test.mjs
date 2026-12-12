// The database health check: which file the app opens, the status the sidebar badge reads through config:get, and the cause it shows.
// Run with: node --test electron/database-open.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { NOT_OPENED, describeOpenError, openConfiguredOrLocal } from './database-open.js';

// settings.js imports electron; the hook gives it a stand-in so the service runs in plain Node.
register(new URL('./test-support/electron-hook.mjs', import.meta.url));
const { createSettingsService } = await import('./settings.js');
const { setActiveAssetRoot } = await import('./assets.js');

const CONFIGURED = path.join('E:', 'Share', 'apccmma.db');
const LOCAL = path.join('C:', 'UserData', 'apccmma.db');

/** A log that keeps what it is given, so a test can check the full error reached the main-process console. */
const recorder = () => {
  const lines = { error: [], warn: [] };
  return { lines, log: { error: (...a) => lines.error.push(a), warn: (...a) => lines.warn.push(a) } };
};

/** `attempt` that opens the paths in `ok` and throws `errors[path]` for the rest. */
const opener = (ok, errors = {}) => {
  const calls = [];
  const attempt = (p) => {
    calls.push(p);
    if (ok.includes(p)) return { db: { name: p } };
    throw errors[p] ?? Object.assign(new Error('unable to open database file'), { code: 'SQLITE_CANTOPEN' });
  };
  return { calls, attempt };
};

test('the configured database opens: connected, no fallback, no error, nothing logged', () => {
  const { lines, log } = recorder();
  const { calls, attempt } = opener([CONFIGURED]);
  const { handles, status } = openConfiguredOrLocal({ configured: CONFIGURED, local: LOCAL, attempt, exists: () => true, log });
  assert.deepEqual(status, { connected: true, path: CONFIGURED, fallback: false, error: null });
  assert.equal(handles.db.name, CONFIGURED);
  assert.deepEqual(calls, [CONFIGURED], 'the local copy is never touched');
  assert.equal(lines.error.length, 0);
});

test('a configured database whose folder was moved falls back to the local copy and says the folder is gone', () => {
  const { lines, log } = recorder();
  const { calls, attempt } = opener([LOCAL]);
  const exists = (p) => p !== path.dirname(CONFIGURED);
  const { handles, status } = openConfiguredOrLocal({ configured: CONFIGURED, local: LOCAL, attempt, exists, log });
  assert.deepEqual(calls, [CONFIGURED, LOCAL]);
  assert.equal(handles.db.name, LOCAL);
  assert.equal(status.connected, true);
  assert.equal(status.fallback, true, 'a fallback is what turns the badge red');
  assert.equal(status.path, LOCAL);
  assert.match(status.error, /^Could not open /);
  assert.ok(status.error.includes(CONFIGURED), 'names the file it could not open');
  assert.ok(status.error.includes(`The folder ${path.dirname(CONFIGURED)} does not exist`), 'says why, in words the operator can act on');
  assert.ok(status.error.includes(`Using the local copy at ${LOCAL}.`));
  // The main-process console gets the path, the cause and the original error object (its stack and SQLite code).
  assert.equal(lines.error.length, 1);
  assert.ok(lines.error[0][0].includes(CONFIGURED));
  assert.equal(lines.error[0][1].code, 'SQLITE_CANTOPEN');
  assert.equal(lines.warn.length, 1);
});

test('a SQLite error on a file that exists keeps its message and code', () => {
  const corrupt = Object.assign(new Error('database disk image is malformed'), { code: 'SQLITE_CORRUPT' });
  const { attempt } = opener([LOCAL], { [CONFIGURED]: corrupt });
  const { status } = openConfiguredOrLocal({ configured: CONFIGURED, local: LOCAL, attempt, exists: () => true, log: recorder().log });
  assert.ok(status.error.includes('database disk image is malformed (SQLITE_CORRUPT).'));
});

test('when the configured database is the local one, a failure is not hidden by a fallback: it throws with the status', () => {
  const { lines, log } = recorder();
  const { calls, attempt } = opener([]);
  assert.throws(
    () => openConfiguredOrLocal({ configured: LOCAL, local: LOCAL, attempt, exists: () => true, log }),
    (err) => {
      assert.deepEqual(err.dbStatus, { connected: false, path: LOCAL, fallback: false, error: 'unable to open database file (SQLITE_CANTOPEN)' });
      return true;
    },
  );
  assert.deepEqual(calls, [LOCAL], 'tried once');
  assert.equal(lines.error.length, 1);
});

test('when the local copy fails too, the thrown status names both causes', () => {
  const { lines, log } = recorder();
  const { attempt } = opener([]);
  assert.throws(
    () => openConfiguredOrLocal({ configured: CONFIGURED, local: LOCAL, attempt, exists: () => true, log }),
    (err) => {
      assert.equal(err.dbStatus.connected, false);
      assert.match(err.dbStatus.error, /^Could not open .+ The local copy failed too: /);
      return true;
    },
  );
  assert.equal(lines.error.length, 2, 'both failures are logged');
});

test('describeOpenError: a message that already holds its code is not repeated, and a bare throw still reads', () => {
  const exists = () => true;
  assert.equal(describeOpenError(CONFIGURED, Object.assign(new Error('SQLITE_BUSY: database is locked'), { code: 'SQLITE_BUSY' }), exists), 'SQLITE_BUSY: database is locked');
  assert.equal(describeOpenError(CONFIGURED, 'boom', exists), 'boom');
  assert.equal(describeOpenError(CONFIGURED, undefined, exists), 'Unknown error');
});

test('config:get (settings.get) hands the renderer the live database status, so the badge and its tooltip show it', () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'apccmma-dbstatus-'));
  try {
    // The app sets this when it opens the database; config:get reports the media folder beside the status.
    setActiveAssetRoot(path.join(userData, 'apccmma_assets'));
    let status = { ...NOT_OPENED };
    const service = createSettingsService({ userData, getDb: () => null, getStatus: () => status, appVersion: '9.9.9', showOpenDirectory: async () => ({ canceled: true, filePaths: [] }) });
    assert.deepEqual(service.get().status, NOT_OPENED);
    status = { connected: true, path: LOCAL, fallback: true, error: 'Could not open X: gone. Using the local copy at Y.' };
    const got = service.get();
    assert.deepEqual(got.status, status, 'read at call time, not captured at start');
    assert.equal(got.version, '9.9.9');
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
  }
});

test('main.js opens the database through openConfiguredOrLocal and logs the status error at start-up', () => {
  const source = fs.readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  assert.match(source, /openConfiguredOrLocal\(\{ configured, local, attempt \}\)/);
  assert.match(source, /if \(dbStatus\.error\) console\.error\('\[DB Status\]:', dbStatus\.error\);/);
  assert.match(source, /getStatus: \(\) => dbStatus,/);
});
