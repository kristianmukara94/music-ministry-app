// The sidebar "vX - DB ok / DB error" badge: its text, tone and hover tooltip. Run with: node --test src/system/databaseBadge.test.mjs
// (Node runs the TypeScript source directly by stripping its types.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { databaseBadge } from './databaseBadge.ts';

const stateWith = (status) => ({ config: {}, databasePath: 'E:\\Share\\apccmma.db', defaultDatabasePath: 'C:\\UserData\\apccmma.db', status, assetsPath: '', version: '1.0.111' });

test('while config:get has not answered, the badge says it is checking, not "DB error"', () => {
  const badge = databaseBadge(null);
  assert.equal(badge.tone, 'checking');
  assert.notEqual(badge.text, 'DB error');
});

test('the configured database is open: DB ok, and the tooltip shows its path', () => {
  const badge = databaseBadge(stateWith({ connected: true, path: 'E:\\Share\\apccmma.db', fallback: false, error: null }));
  assert.deepEqual([badge.tone, badge.text], ['ok', 'DB ok']);
  assert.match(badge.title, /E:\\Share\\apccmma\.db/);
});

test('running on the local fallback copy: DB error, and the tooltip carries the exact cause', () => {
  const error = 'Could not open E:\\Share\\apccmma.db: The folder E:\\Share does not exist. Using the local copy at C:\\UserData\\apccmma.db.';
  const badge = databaseBadge(stateWith({ connected: true, path: 'C:\\UserData\\apccmma.db', fallback: true, error }));
  assert.deepEqual([badge.tone, badge.text], ['error', 'DB error']);
  assert.ok(badge.title.includes(error));
});

test('a fallback or closed database with no recorded reason still explains itself', () => {
  assert.match(databaseBadge(stateWith({ connected: true, path: 'x', fallback: true, error: null })).title, /local copy/);
  assert.match(databaseBadge(stateWith({ connected: false, path: null, fallback: false, error: null })).title, /not open/);
});

test('a failed config:get is an error with its message in the tooltip, even if an older answer is held', () => {
  const healthy = stateWith({ connected: true, path: 'x', fallback: false, error: null });
  const badge = databaseBadge(healthy, "Error invoking remote method 'config:get': boom");
  assert.deepEqual([badge.tone, badge.text], ['error', 'DB error']);
  assert.match(badge.title, /config:get': boom/);
});
