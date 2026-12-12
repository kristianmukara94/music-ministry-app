// Tests for the API.Bible service: key handling, discovery and registration, chapter fetch vs SQLite cache hits, the offline fallback,
// the 30-day background refresh, the full-Bible download (progress, pause, cancel) and clearing a cached translation. The schema is real
// and in memory; the network is a fake `fetch` that counts its calls.
// Run with: node --test electron/api-bible.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const { BIBLE_MIGRATIONS, BIBLE_NABRE_MIGRATIONS } = await import('./bible-seed.js');
const { createBibleService } = await import('./bible-service.js');
const { createApiBibleService, createKeyStore, maskKey } = await import('./api-bible.js');
const { NOT_CACHED_MESSAGE, NOT_IN_TRANSLATION_MESSAGE, NO_BIBLES_MESSAGE, chapterUrl } = await import('../shared/api-bible.js');
const { cleanIpcMessage } = await import('../shared/bible-errors.js');
const { translationFooter } = await import('../shared/bible-translations.js');

const NLT = 'b907c8622b59a1f7-01';
const DRA = '179568874c45066f-01';
const NLT_COPYRIGHT = 'Holy Bible, New Living Translation, copyright © Tyndale House Foundation.';

function newDb() {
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
  for (const sql of BIBLE_MIGRATIONS) db.exec(sql);
  db.exec("INSERT INTO bible_translations VALUES ('WEB', 'World English Bible', 'en', 'Public domain', 'WEB.')");
  for (const sql of BIBLE_NABRE_MIGRATIONS) db.transaction(() => db.exec(sql))();
  return db;
}

const memoryKeys = (initial = '') => {
  let key = initial;
  return { get: () => key, set: (next) => (key = next) };
};

const verse = (n, text) => [
  { name: 'verse', type: 'tag', attrs: { number: String(n) } },
  { text, type: 'text', attrs: { verseId: `WIS.3.${n}` } },
];
const chapterBody = (copyright = NLT_COPYRIGHT) => ({
  data: { copyright, content: [{ name: 'para', type: 'tag', attrs: { style: 'p' }, items: [...verse(1, 'But the souls of the just are in the hand of God.'), ...verse(2, 'In the view of the foolish they seemed to die.')] }] },
});

/** A fake API.Bible. `state.offline` makes every call fail like a dead connection; `calls` records each URL and key. */
function fakeApi({ bibles = [], chapters = {}, lists = {}, bookLists = {}, notFound = [] } = {}) {
  const state = { offline: false, calls: [], status: null };
  const fetchImpl = async (url, init) => {
    state.calls.push({ url, key: init.headers['api-key'] });
    if (state.offline) throw new TypeError('fetch failed');
    if (state.status) return new Response('{}', { status: state.status });
    if (notFound.some((part) => url.includes(part))) return new Response('{"statusCode":404}', { status: 404 });
    const listed = /\/bibles\/([^/]+)\/books$/.exec(url);
    if (listed) return new Response(JSON.stringify(bookLists[listed[1]] ?? { data: [] }), { status: 200 });
    const body = url.includes('/v1/bibles?')
      ? { data: bibles }
      : /\/books\/[^/]+\/chapters$/.test(url)
        ? (lists[url.split('/books/')[1].split('/')[0]] ?? { data: [{ id: `${url.split('/books/')[1].split('/')[0]}.1` }] })
        : (chapters[url] ?? chapterBody());
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { state, fetchImpl };
}

const nltBible = { id: NLT, abbreviation: 'NLTCE', name: 'NLT Catholic', language: { id: 'eng', name: 'English' }, copyright: NLT_COPYRIGHT, info: 'Imprimatur' };
const draBible = { id: DRA, abbreviation: 'engDRA', name: 'Douay', language: { id: 'eng', name: 'English' }, copyright: 'Public Domain' };

function setup({ bibles = [nltBible, draBible], key = 'secret-key-1234', ...opts } = {}) {
  const db = newDb();
  const api = fakeApi({ bibles, ...opts });
  const clock = { now: new Date('2026-12-01T10:00:00Z') };
  const events = [];
  const service = createApiBibleService(db, {
    keyStore: memoryKeys(key),
    fetchImpl: api.fetchImpl,
    now: () => clock.now,
    env: {},
    sleep: async () => {},
    onProgress: (p) => events.push(p),
  });
  const reader = createBibleService(db, { apiBible: service });
  return { db, api, clock, events, service, reader };
}

const WIS = 69;
// node:sqlite rows have a null prototype (better-sqlite3's are plain objects), so compare them as plain data.
const plain = (rows) => rows.map((r) => ({ ...r }));

test('a key with no Bibles enabled says so, and registers nothing', async () => {
  const { service, reader, api } = setup({ bibles: [] });
  const result = await service.syncVersions();
  assert.equal(result.kind, 'empty');
  assert.equal(result.message, NO_BIBLES_MESSAGE);
  assert.deepEqual(result.bibles, []);
  assert.equal(api.state.calls[0].url, 'https://rest.api.bible/v1/bibles?include-full-details=true');
  assert.equal(api.state.calls[0].key, 'secret-key-1234');
  assert.deepEqual(reader.getTranslations().map((t) => t.id).filter((id) => !['WEB', 'NABRE'].includes(id)), []);
});

test('enabled Bibles join the translation list with 73 books each and their copyright', async () => {
  const { service, reader } = setup();
  const result = await service.syncVersions();
  assert.equal(result.kind, 'ok');
  assert.deepEqual(result.bibles.map((b) => [b.id, b.openAccess]), [['NLTCE', false], ['ENGDRA', true]]);
  const list = reader.getTranslations();
  const nlt = list.find((t) => t.id === 'NLTCE');
  assert.equal(nlt.source, 'api-bible');
  assert.equal(nlt.name, 'New Living Translation Catholic Edition');
  assert.equal(nlt.installed, true);
  assert.equal(translationFooter(nlt, 'License'), NLT_COPYRIGHT);
  assert.equal(list.find((t) => t.id === 'WEB').source, undefined);
  const books = reader.getBooks('NLTCE');
  assert.equal(books.length, 73);
  assert.equal(books[WIS - 1].code, 'WIS');
  assert.equal(books[WIS - 1].chapters, 19);
  // Syncing again changes nothing and does not duplicate.
  await service.syncVersions();
  assert.equal(reader.getBooks('NLTCE').length, 73);
});

test('a refused key and a dead connection read as plain messages', async () => {
  const { service, api } = setup();
  api.state.status = 401;
  await assert.rejects(service.syncVersions(), /did not accept this key/);
  api.state.status = null;
  api.state.offline = true;
  await assert.rejects(service.syncVersions(), /Could not reach API\.Bible/);
  const keyless = setup({ key: '' });
  await assert.rejects(keyless.service.syncVersions(), /Add your API\.Bible key/);
});

test('the key is masked for the renderer and encrypted on disk when the OS allows it', () => {
  assert.equal(maskKey('abcdefgh1234'), '••••••••1234');
  assert.equal(maskKey(''), '');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apibible-key-'));
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from(text.split('').reverse().join('')),
    decryptString: (buf) => buf.toString().split('').reverse().join(''),
  };
  try {
    const store = createKeyStore(dir, { safeStorage });
    assert.equal(store.get(), '');
    store.set('  my-api-key  ');
    assert.equal(store.get(), 'my-api-key');
    assert.ok(!fs.readFileSync(path.join(dir, 'api-bible-key.json'), 'utf8').includes('my-api-key'));
    store.set('');
    assert.equal(store.get(), '');
    const plain = createKeyStore(dir);
    plain.set('k');
    assert.equal(plain.get(), 'k');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const { service } = setup();
  const status = service.status();
  assert.equal(status.hasKey, true);
  assert.equal(status.keyMask, '••••••••1234');
  assert.ok(!JSON.stringify(status).includes('secret-key'));
});

test('an uncached chapter is fetched once, saved, and then read from SQLite with no network', async () => {
  const { service, reader, api } = setup();
  await service.syncVersions();
  const before = api.state.calls.length;

  const first = await reader.getVerses('NLTCE', WIS, 3);
  assert.deepEqual(first.map((v) => v.verse), [1, 2]);
  assert.equal(api.state.calls.length, before + 1);
  assert.equal(api.state.calls.at(-1).url, chapterUrl(NLT, 'WIS.3'));

  api.state.offline = true; // from here the network is gone
  const second = await reader.getVerses('NLTCE', WIS, 3);
  assert.deepEqual(plain(second), plain(first));
  assert.equal(api.state.calls.length, before + 1, 'a cache hit makes no request');
  assert.equal(service.copyrightFor('NLTCE', WIS, 3), NLT_COPYRIGHT);
  assert.equal(service.info('NLTCE').cachedChapters, 1);
  assert.equal(reader.getChapters('NLTCE', WIS)[2].verses, 2);
});

test('an uncached chapter offline gives the inline notice and never hangs', async () => {
  const { service, reader, api } = setup();
  await service.syncVersions();
  api.state.offline = true;
  await assert.rejects(reader.getVerses('NLTCE', WIS, 4), (err) => err.message === NOT_CACHED_MESSAGE && err.code === 'not-cached');
  // The other translations are still plain synchronous reads.
  assert.deepEqual(reader.getVerses('WEB', 1, 1), []);
});

test('a chapter the API has no text for is an error, not an empty page', async () => {
  const { service, reader } = setup({ chapters: { [chapterUrl(NLT, 'WIS.9')]: { data: { content: [] } } } });
  await service.syncVersions();
  await assert.rejects(reader.getVerses('NLTCE', WIS, 9), /no text for that chapter/);
});

test('standard-licence chapters older than 30 days show at once and refresh in the background; open access ones do not', async () => {
  const { service, reader, api, clock } = setup();
  await service.syncVersions();
  await reader.getVerses('NLTCE', WIS, 3);
  await reader.getVerses('ENGDRA', WIS, 3);
  const after = api.state.calls.length;

  clock.now = new Date('2026-12-15T10:00:00Z'); // 14 days: fresh
  await reader.getVerses('NLTCE', WIS, 3);
  assert.equal(api.state.calls.length, after);

  clock.now = new Date('2027-01-05T10:00:00Z'); // 35 days: stale
  api.state.offline = true; // the refresh fails quietly; the cached text is still served at once
  const served = await reader.getVerses('NLTCE', WIS, 3);
  assert.equal(served.length, 2);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(api.state.calls.length, after + 1, 'the stale chapter tried to refresh');

  const dra = await reader.getVerses('ENGDRA', WIS, 3);
  assert.equal(dra.length, 2);
  assert.equal(api.state.calls.length, after + 1, 'open access never refreshes');
});

test('a refresh replaces the cached verses, keeps search in step, and updates the copyright', async () => {
  const db = newDb();
  const bodies = [chapterBody(), { data: { copyright: 'NEW COPYRIGHT', content: [{ name: 'para', type: 'tag', attrs: { style: 'p' }, items: verse(1, 'Zebra gospel words.') }] } }];
  let n = 0;
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('/v1/bibles?')) return new Response(JSON.stringify({ data: [nltBible] }), { status: 200 });
    return new Response(JSON.stringify(bodies[Math.min(n++, 1)]), { status: 200 });
  };
  const clock = { now: new Date('2026-12-01T00:00:00Z') };
  const service = createApiBibleService(db, { keyStore: memoryKeys('k'), fetchImpl, now: () => clock.now, env: {} });
  const reader = createBibleService(db, { apiBible: service });
  await service.syncVersions();
  await reader.getVerses('NLTCE', WIS, 3);
  assert.equal(reader.search({ query: 'souls just', translationId: 'NLTCE' }).length, 1);

  clock.now = new Date('2027-02-01T00:00:00Z');
  await reader.getVerses('NLTCE', WIS, 3); // stale: served, refreshed behind it
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(plain(await reader.getVerses('NLTCE', WIS, 3)), [{ verse: 1, text: 'Zebra gospel words.' }]);
  assert.equal(service.copyrightFor('NLTCE', WIS, 3), 'NEW COPYRIGHT');
  assert.equal(reader.search({ query: 'souls just', translationId: 'NLTCE' }).length, 0);
  assert.equal(reader.search({ query: 'zebra', translationId: 'NLTCE' }).length, 1);
});

test('two requests for one chapter share a single fetch', async () => {
  const { service, reader, api } = setup();
  await service.syncVersions();
  const before = api.state.calls.length;
  await Promise.all([reader.getVerses('NLTCE', WIS, 3), reader.getVerses('NLTCE', WIS, 3)]);
  assert.equal(api.state.calls.length, before + 1);
});

test('unknown translations are still refused', async () => {
  const { reader } = setup();
  assert.throws(() => reader.getVerses('NOPE', 1, 1), /Translation must be one of/);
});

test('Download Full Bible Offline caches every chapter, reports books, and can be run again to resume', async () => {
  const { service, reader, api, events } = setup();
  await service.syncVersions();
  service.startDownload('NLTCE');
  await waitFor(() => service.info('NLTCE').download?.state === 'done');
  const info = service.info('NLTCE');
  assert.equal(info.download.booksDone, 73);
  assert.equal(info.download.booksTotal, 73);
  assert.equal(info.cachedChapters, 73, 'one chapter per book in the fake lists');
  assert.ok(events.some((e) => e.state === 'running' && e.booksDone > 0 && e.booksDone < 73), 'progress was reported while it ran');
  assert.equal(events.at(-1).state, 'done');
  assert.match(info.download.message, /works offline/);
  // Everything is readable offline now.
  api.state.offline = true;
  assert.equal((await reader.getVerses('NLTCE', 1, 1)).length, 2);

  const calls = api.state.calls.length;
  api.state.offline = false;
  service.startDownload('NLTCE');
  await waitFor(() => service.info('NLTCE').download?.state === 'done' && api.state.calls.length >= calls + 73);
  assert.equal(api.state.calls.filter((c) => c.url.includes('/chapters/')).length, 73, 'cached chapters are not fetched again');
});

test('a download can be paused, resumed and cancelled, and a dropped connection stops it cleanly', async () => {
  const { service, api } = setup();
  await service.syncVersions();
  service.startDownload('NLTCE');
  service.pauseDownload('NLTCE');
  assert.equal(service.info('NLTCE').download.state, 'paused');
  const frozen = api.state.calls.length;
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(api.state.calls.length <= frozen + 4, 'a paused download stops asking for chapters');
  service.resumeDownload('NLTCE');
  assert.equal(service.info('NLTCE').download.state, 'running');
  service.cancelDownload('NLTCE');
  assert.equal(service.info('NLTCE').download.state, 'cancelled');
  assert.match(service.info('NLTCE').download.message, /stays on this computer/);

  const second = setup();
  await second.service.syncVersions();
  second.api.state.offline = true;
  second.service.startDownload('NLTCE');
  await waitFor(() => second.service.info('NLTCE').download?.state === 'error');
  assert.match(second.service.info('NLTCE').download.message, /connection dropped/);
  assert.throws(() => second.service.startDownload('WEB'), /not an API\.Bible translation/);
});

test('Clear Cached Translation deletes the text and search entries but keeps the translation listed', async () => {
  const { service, reader, api } = setup();
  await service.syncVersions();
  await reader.getVerses('NLTCE', WIS, 3);
  await reader.getVerses('ENGDRA', WIS, 3);
  assert.equal(reader.search({ query: 'souls', translationId: 'NLTCE' }).length, 1);
  assert.deepEqual(service.clearCache('NLTCE'), { cleared: true });
  assert.equal(service.info('NLTCE').cachedChapters, 0);
  assert.equal(reader.search({ query: 'souls', translationId: 'NLTCE' }).length, 0);
  assert.equal(reader.search({ query: 'souls', translationId: 'ENGDRA' }).length, 1, 'other translations are untouched');
  assert.ok(reader.getTranslations().some((t) => t.id === 'NLTCE'));
  api.state.offline = true;
  await assert.rejects(reader.getVerses('NLTCE', WIS, 3), /not cached yet/);
  assert.throws(() => service.clearCache('WEB'), /not an API\.Bible translation/);
});

async function waitFor(check, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 2));
  }
  throw new Error('Timed out waiting for the condition.');
}

// -- Curated activation -------------------------------------------------------------------------------------------------------
const open = (n, extra = {}) => ({ id: `${String(n).padStart(16, '0')}-01`, abbreviation: `open${n}`, name: `Open ${n}`, language: { id: 'fra', name: 'French' }, copyright: 'Public Domain', ...extra });
const licensed = { id: 'eeeeeeeeeeeeeeee-01', abbreviation: 'LIC', name: 'Licensed Bible', language: { id: 'eng', name: 'English' }, copyright: '© A Publisher. All rights reserved.' };
const GNT = '61fd76eafa1577c2-01';

test('Bibles are requested with full details, and only Catholic and licensed ones join the dropdowns', async () => {
  const flood = Array.from({ length: 250 }, (_, i) => open(i + 1));
  const { service, reader, api } = setup({ bibles: [nltBible, draBible, { ...nltBible, id: GNT, abbreviation: 'GNTD' }, licensed, ...flood] });
  const result = await service.syncVersions();
  assert.equal(api.state.calls[0].url, 'https://rest.api.bible/v1/bibles?include-full-details=true');
  assert.equal(result.catalog.length, 254);
  assert.deepEqual(result.bibles.map((b) => b.id).sort(), ['ENGDRA', 'GNTD', 'LIC', 'NLTCE']);
  assert.deepEqual(reader.getTranslations().filter((t) => t.source === 'api-bible').map((t) => t.id).sort(), ['ENGDRA', 'GNTD', 'LIC', 'NLTCE']);
  assert.equal(result.catalog.filter((b) => b.enabled).length, 4);
});

test('duplicate dblId editions never appear twice in the catalog', async () => {
  const dup = { ...open(7), dblId: 'same' };
  const { service } = setup({ bibles: [{ ...dup, id: '0000000000000007-03' }, dup, { ...dup, id: '0000000000000007-02' }] });
  const result = await service.syncVersions();
  assert.deepEqual(result.catalog.map((b) => b.apiId), ['0000000000000007-01']);
});

test('a Bible switched on in Settings joins the dropdowns, survives a refresh, and one switched off leaves them', async () => {
  const { service, reader, api } = setup({ bibles: [nltBible, open(1), open(2)] });
  await service.syncVersions();
  const fra = service.status().catalog.find((b) => b.apiId === '0000000000000001-01');
  assert.equal(fra.enabled, false);
  assert.equal(reader.getTranslations().some((t) => t.id === fra.id), false);
  assert.throws(() => reader.getBooks(fra.id), /Translation must be one of/);

  service.setEnabled(fra.id, true);
  service.setEnabled('NLTCE', false);
  const ids = () => reader.getTranslations().filter((t) => t.source === 'api-bible').map((t) => t.id);
  assert.deepEqual(ids(), [fra.id]);
  assert.equal(reader.getBooks(fra.id).length, 73);

  await service.syncVersions(); // a refresh keeps the user's choices
  assert.deepEqual(ids(), [fra.id]);
  assert.equal(service.status().catalog.find((b) => b.id === 'NLTCE').enabled, false);
  assert.equal(api.state.calls.filter((c) => c.url.includes('/v1/bibles?')).length, 2);
  assert.throws(() => service.setEnabled('NOPE', true), /not in the list/);
});

test('syncing never touches the built-in translations or an enabled Bible already in use', async () => {
  const { service, reader, db } = setup({ bibles: [nltBible, draBible] });
  const before = reader.getTranslations().map((t) => t.id);
  assert.ok(before.includes('WEB'));
  await service.syncVersions();
  await reader.getVerses('NLTCE', WIS, 3);
  await service.syncVersions();
  const after = reader.getTranslations().map((t) => t.id);
  assert.ok(['WEB', 'NABRE'].every((id) => after.includes(id)));
  assert.equal(plain(await reader.getVerses('NLTCE', WIS, 3)).length, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM bible_translations WHERE id = 'WEB'").get().n, 1);
});

test('Reset to Catholic & Licensed Defaults switches off hand-picked open-access Bibles and keeps downloaded ones', async () => {
  const { service, reader } = setup({ bibles: [nltBible, draBible, licensed, open(1), open(2)] });
  await service.syncVersions();
  const idOf = (apiId) => service.status().catalog.find((b) => b.apiId === apiId).id;
  const one = idOf('0000000000000001-01');
  const two = idOf('0000000000000002-01');
  service.setEnabled(one, true);
  service.setEnabled(two, true);
  service.setEnabled('NLTCE', false);
  const ids = () => reader.getTranslations().filter((t) => t.source === 'api-bible').map((t) => t.id).sort();
  assert.ok(ids().includes(one) && !ids().includes('NLTCE'));

  const catalog = service.resetToDefaults();
  assert.deepEqual(catalog.filter((b) => b.enabled).map((b) => b.id).sort(), ['ENGDRA', 'LIC', 'NLTCE']);
  assert.deepEqual(ids(), ['ENGDRA', 'LIC', 'NLTCE']);
});

test('a refresh keeps a hand-picked open-access Bible while others stay off', async () => {
  const { service, reader } = setup({ bibles: [nltBible, open(1), open(2)] });
  await service.syncVersions();
  const catalog = service.status().catalog;
  const two = catalog.find((b) => b.apiId === '0000000000000002-01').id;
  service.setEnabled(two, true); // a deliberate choice
  const ids = () => reader.getTranslations().filter((t) => t.source === 'api-bible').map((t) => t.id).sort();
  await service.syncVersions();
  assert.deepEqual(ids(), ['NLTCE', two].sort());
});

// -- A translation that lacks the open book (e.g. a New Testament only edition while the reader is on 2 Chronicles) ------------------

const KP = 'kp25-api-id-01';
const kpBible = { id: KP, abbreviation: 'KP25', name: 'Kolami Bible, 2025', language: { id: 'eng', name: 'English' }, copyright: 'Kolami', info: 'Imprimatur' };
const NT_CODES = ['MAT', 'MRK', 'LUK', 'JHN'];
const CHR2 = 14;
const MATTHEW = 40;

function ntOnly() {
  return setup({
    bibles: [kpBible],
    bookLists: { [KP]: { data: NT_CODES.map((id) => ({ id })) } },
    notFound: ['/chapters/2CH.', '/chapters/GEN.'],
  });
}

test('bible:getVerses answers a missing book as a structured result, never a raw IPC error string', async () => {
  const { service, reader } = ntOnly();
  await service.syncVersions();
  const result = await reader.getVersesResult('KP25', CHR2, 1);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'NOT_IN_TRANSLATION');
  assert.equal(result.message, NOT_IN_TRANSLATION_MESSAGE);
  assert.doesNotMatch(JSON.stringify(result), /Error invoking remote method|bible:getVerses/);
  // A chapter that exists still answers ok.
  const ok = await reader.getVersesResult('KP25', MATTHEW, 1);
  assert.equal(ok.ok, true);
  assert.equal(ok.verses.length, 2);
  // Failures that carry Electron's wrapper are cleaned, and an offline chapter is NOT_CACHED.
  assert.equal(cleanIpcMessage(new Error("Error invoking remote method 'bible:getVerses': Error: Boom")), 'Boom');
  const { service: s2, reader: r2, api } = ntOnly();
  await s2.syncVersions();
  api.state.offline = true;
  assert.deepEqual({ ...(await r2.getVersesResult('KP25', MATTHEW, 3)) }, { ok: false, reason: 'NOT_CACHED', message: NOT_CACHED_MESSAGE });
  const bad = await r2.getVersesResult('NOPE', 1, 1);
  assert.equal(bad.ok, false);
  assert.doesNotMatch(bad.message, /Error invoking/);
});

test('the book list marks the books a partial translation lacks, from its own book list and from a chapter 404', async () => {
  const { service, reader, api } = ntOnly();
  await service.syncVersions();
  assert.equal(reader.getBooks('KP25').every((b) => b.available), true, 'nothing is known yet, so nothing is dimmed');
  await reader.refreshBooks('KP25');
  const books = reader.getBooks('KP25');
  assert.deepEqual(books.filter((b) => b.available).map((b) => b.code), NT_CODES);
  assert.equal(books[CHR2 - 1].available, false);
  assert.equal(reader.getBooks('WEB').every((b) => b.available !== false), true);
  assert.equal(api.state.calls.filter((c) => /\/books$/.test(c.url)).length, 1);
  await reader.refreshBooks('KP25');
  assert.equal(api.state.calls.filter((c) => /\/books$/.test(c.url)).length, 1, 'asked once per session');

  // Without the book list, a chapter 404 on chapter 1 is enough to dim the book.
  const fresh = setup({ bibles: [kpBible], notFound: ['/chapters/2CH.'] });
  await fresh.service.syncVersions();
  await fresh.reader.getVersesResult('KP25', CHR2, 1);
  assert.equal(fresh.reader.getBooks('KP25')[CHR2 - 1].available, false);
  // A later chapter missing does not dim the whole book.
  await fresh.reader.getVersesResult('KP25', 15, 4);
  assert.equal(fresh.reader.getBooks('KP25')[15 - 1].available, true);
});
