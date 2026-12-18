// GET /api/health: the sign-in page's connection check and desktop version. No database, no session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHealthApi } from '../lib/health.js';

const get = (api) => api.health({ httpMethod: 'GET', headers: {} });
const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

test('health answers ok with the version in package.json, uncached', async () => {
  const res = await get(createHealthApi({ env: {} }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.deepEqual(JSON.parse(res.body), { ok: true, desktopVersion: pkg.version, publishedVersion: null }, 'package.json is not claimed as the published release');
});

test('DESKTOP_LATEST_VERSION wins over package.json, with or without a leading v; a malformed one is ignored', async () => {
  assert.deepEqual(JSON.parse((await get(createHealthApi({ env: { DESKTOP_LATEST_VERSION: 'v1.0.111' } }))).body), { ok: true, desktopVersion: '1.0.111', publishedVersion: '1.0.111' });
  assert.equal(JSON.parse((await get(createHealthApi({ env: { DESKTOP_LATEST_VERSION: '1.0.111' } }))).body).desktopVersion, '1.0.111');
  assert.deepEqual(JSON.parse((await get(createHealthApi({ env: { DESKTOP_LATEST_VERSION: '<b>1</b>' } }))).body), { ok: true, desktopVersion: pkg.version, publishedVersion: null });
});

test('no readable version means none is claimed', async () => {
  const res = await get(createHealthApi({ env: {}, readVersion: () => null }));
  assert.deepEqual(JSON.parse(res.body), { ok: true, desktopVersion: null, publishedVersion: null });
});

test('only GET and HEAD are served', async () => {
  const res = await createHealthApi({ env: {} }).health({ httpMethod: 'POST', headers: {} });
  assert.equal(res.statusCode, 405);
});
