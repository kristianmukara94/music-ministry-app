// Tests for fetching a day from the CBCP into the Lectionary: readings land in the Lectionary tables, fetched days are cached so they work
// offline, and a day with text already saved is not overwritten. The network is a stand-in; the Lectionary schema is real and in memory.
// Run with: node --test electron/cbcp-readings.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

register(new URL('./test-support/electron-hook.mjs', import.meta.url));
const { LECTIONARY_ACCLAMATION_MIGRATIONS, LECTIONARY_MIGRATIONS, LECTIONARY_PRAYER_MIGRATIONS, LECTIONARY_STYLE_MIGRATIONS, createLectionaryService } = await import('./lectionary.js');
const { createCbcpReadings } = await import('./cbcp-readings.js');

const PAGE = `<div class="et_pb_text_inner"><p>March 7, 2027</p></div></div>
<div class="et_pb_text_2"><div class="et_pb_text_inner"><p>Third Sunday of Lent</p></div></div>
<div class="et_pb_text_inner"><h3>Reading I<br /><span>Exodus 3:1-8a</span></h3><p>First text.</p>
<h3>Responsorial Psalm<br /><span>Psalm 103:1-2</span></h3><p><strong>R. (8a) Be kind.</strong></p><p>Stanza.</p>
<h3>Gospel<br /><span>Luke 13:1-9</span></h3><p>Gospel text.</p></div>`;

function lectionary() {
  const db = new DatabaseSync(':memory:');
  db.transaction = (work) => (...args) => {
    db.exec('BEGIN');
    try {
      const result = work(...args);
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
  for (const sql of [...LECTIONARY_MIGRATIONS, ...LECTIONARY_STYLE_MIGRATIONS, ...LECTIONARY_ACCLAMATION_MIGRATIONS, ...LECTIONARY_PRAYER_MIGRATIONS]) db.exec(sql);
  return createLectionaryService(db, {});
}

const ok = (body) => async (url) => ({ ok: true, status: 200, text: async () => body, url });
const offline = async () => {
  throw new TypeError('fetch failed');
};
const cacheDir = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cbcp-')), 'cache');

test('fetching a day saves its readings in the Lectionary, ready for the reader and the Mass planner', async () => {
  const svc = lectionary();
  const urls = [];
  const cbcp = createCbcpReadings({ lectionary: svc, cacheDir: cacheDir(), fetchImpl: async (url, init) => (urls.push(url), ok(PAGE)(url, init)) });
  const out = await cbcp.fetchDay('2027-03-07');
  assert.deepEqual(urls, ['https://cbcp.ph/readings/march-7-2027/']);
  assert.deepEqual(out.saved, ['First Reading', 'Responsorial Psalm', 'Gospel']);
  assert.equal(out.fromCache, false);
  const day = svc.getDay('2027-03-07');
  assert.equal(day.seasonInfo, 'Third Sunday of Lent');
  const get = (type) => day.readings.find((r) => r.readingType === type);
  assert.equal(get('First Reading').citation, 'Exodus 3:1-8a');
  assert.equal(get('First Reading').rawText, 'First text.');
  assert.equal(get('Responsorial Psalm').congregationResponse, 'Be kind.');
  assert.match(get('Responsorial Psalm').rawText, /^R\. Be kind\./);
  assert.equal(get('Gospel').rawText, 'Gospel text.');
});

test('a fetched day is cached, so it is still there with no network', async () => {
  const dir = cacheDir();
  await createCbcpReadings({ lectionary: lectionary(), cacheDir: dir, fetchImpl: ok(PAGE) }).fetchDay('2027-03-07');
  assert.ok(fs.existsSync(path.join(dir, '2027-03-07.json')));

  const svc = lectionary();
  const out = await createCbcpReadings({ lectionary: svc, cacheDir: dir, fetchImpl: offline }).fetchDay('2027-03-07');
  assert.equal(out.fromCache, true);
  assert.equal(svc.getDay('2027-03-07').readings.find((r) => r.readingType === 'Gospel').rawText, 'Gospel text.');
});

test('offline with nothing cached says so plainly and saves nothing', async () => {
  const svc = lectionary();
  const cbcp = createCbcpReadings({ lectionary: svc, cacheDir: cacheDir(), fetchImpl: offline });
  await assert.rejects(() => cbcp.fetchDay('2027-03-07'), /offline and these readings have not been fetched/);
  assert.ok(svc.getDay('2027-03-07').readings.every((r) => !r.rawText));
});

test('a day the CBCP has not posted, a server error and a bad date are each reported, and nothing is cached', async () => {
  const dir = cacheDir();
  const notFound = createCbcpReadings({ lectionary: lectionary(), cacheDir: dir, fetchImpl: async () => ({ ok: false, status: 404 }) });
  await assert.rejects(() => notFound.fetchDay('2027-03-07'), /has not posted readings/);
  const broken = createCbcpReadings({ lectionary: lectionary(), cacheDir: dir, fetchImpl: ok('<html>changed</html>') });
  await assert.rejects(() => broken.fetchDay('2027-03-07'), /No readings were found/);
  await assert.rejects(() => notFound.fetchDay('2027-02-30'), /real date/);
  assert.equal(fs.existsSync(dir), false);
});

test('a 404 on the /readings/ permalink falls back to the ?daily_reading= page; 404 on both is not posted', async () => {
  const urls = [];
  const viaQuery = async (url, init) => (urls.push(url), url.includes('?daily_reading=') ? ok(PAGE)(url, init) : { ok: false, status: 404 });
  const out = await createCbcpReadings({ lectionary: lectionary(), cacheDir: cacheDir(), fetchImpl: viaQuery }).fetchDay('2027-03-07');
  assert.deepEqual(urls, ['https://cbcp.ph/readings/march-7-2027/', 'https://cbcp.ph/?daily_reading=march-7-2027']);
  assert.equal(out.seasonInfo, 'Third Sunday of Lent');
  const dir = cacheDir();
  const calls = [];
  const none = createCbcpReadings({ lectionary: lectionary(), cacheDir: dir, fetchImpl: async (url) => (calls.push(url), { ok: false, status: 404 }) });
  await assert.rejects(() => none.fetchDay('2027-03-07'), /has not posted readings/);
  assert.equal(calls.length, 2);
  assert.equal(fs.existsSync(dir), false);
});

test('readings already saved are kept; replacing them is the operator\'s choice', async () => {
  const svc = lectionary();
  svc.saveReading({ date: '2027-03-07', readingType: 'First Reading', citation: 'Mine', rawText: 'My own text' });
  const cbcp = createCbcpReadings({ lectionary: svc, cacheDir: cacheDir(), fetchImpl: ok(PAGE) });
  const first = await cbcp.fetchDay('2027-03-07');
  assert.deepEqual(first.kept, ['First Reading']);
  assert.equal(svc.getDay('2027-03-07').readings.find((r) => r.readingType === 'First Reading').rawText, 'My own text');
  const again = await cbcp.fetchDay('2027-03-07', { overwrite: true });
  assert.ok(again.saved.includes('First Reading'));
  assert.equal(svc.getDay('2027-03-07').readings.find((r) => r.readingType === 'First Reading').rawText, 'First text.');
});

test('Sync CBCP caches each day, and offline it serves the cached days and reports the uncached ones', async () => {
  const dir = cacheDir();
  const seen = [];
  const online = createCbcpReadings({ lectionary: lectionary(), cacheDir: dir, fetchImpl: async (url, init) => (seen.push(url), ok(PAGE)(url, init)) });
  const first = await online.syncRange('2027-03-07', 2);
  assert.equal(seen.length, 2);
  assert.deepEqual(first.map((r) => r.ok), [true, true]);
  assert.ok(fs.existsSync(path.join(dir, '2027-03-08.json')));

  const off = createCbcpReadings({ lectionary: lectionary(), cacheDir: dir, fetchImpl: offline });
  const again = await off.syncRange('2027-03-07', 3);
  assert.deepEqual(again.map((r) => r.ok), [true, true, false]);
  assert.equal(again[0].fromCache, true);
  assert.match(again[2].message, /offline/i);
});

test('automatic sync fetches an uncached date, applies it, and uses the cache with no network afterwards', async () => {
  const dir = cacheDir();
  const svc = lectionary();
  let calls = 0;
  const cbcp = createCbcpReadings({ lectionary: svc, cacheDir: dir, fetchImpl: async (url, init) => (calls++, ok(PAGE)(url, init)) });
  const first = await cbcp.ensureDay('2027-03-07');
  assert.equal(first.fromCache, false);
  assert.equal(calls, 1);
  assert.equal(svc.getDay('2027-03-07').readings.find((r) => r.readingType === 'Gospel').rawText, 'Gospel text.');

  // Cleared (or restored from a backup without the text), the day is filled again from the JSON cache: no network call.
  svc.clearReading('2027-03-07', 'Gospel');
  const again = await cbcp.ensureDay('2027-03-07');
  assert.equal(calls, 1);
  assert.equal(again.fromCache, true);
  assert.deepEqual(again.saved, ['Gospel']);
  assert.equal(svc.getDay('2027-03-07').readings.find((r) => r.readingType === 'Gospel').rawText, 'Gospel text.');
});

test('automatic prefetch skips cached days, stops at the first unreachable day, and never throws', async () => {
  const dir = cacheDir();
  await createCbcpReadings({ lectionary: lectionary(), cacheDir: dir, fetchImpl: ok(PAGE) }).syncRange('2027-03-07', 2);
  let calls = 0;
  const off = createCbcpReadings({ lectionary: lectionary(), cacheDir: dir, fetchImpl: async () => (calls++, offline()) });
  const out = await off.ensureRange('2027-03-07', 5);
  assert.deepEqual(out.map((r) => r.ok), [true, true, false, false, false]);
  assert.equal(out[0].fromCache, true);
  assert.equal(calls, 1, 'only the first uncached day tries the network');
  assert.equal(out[3].offline, true);
});

test('a Mass plan opened for a CBCP-synced date finds its readings saved in the Lectionary', async () => {
  const svc = lectionary();
  const cbcp = createCbcpReadings({ lectionary: svc, cacheDir: cacheDir(), fetchImpl: ok(PAGE) });
  await cbcp.ensureDay('2027-03-07');
  const day = svc.getDay('2027-03-07');
  const { withAllReadings } = await import('../shared/daily-readings.js');
  const out = withAllReadings([], '2027-03-07', day);
  const sources = out.items.map((i) => i.sourceId);
  for (const type of ['First Reading', 'Responsorial Psalm', 'Gospel']) assert.ok(sources.includes(`2027-03-07|${type}`), type);
});
