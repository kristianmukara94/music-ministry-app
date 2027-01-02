// The Musicians View over HTTP: its access code opens the live feed and the songs of the plan, and is refused (403) on everything that could change
// something, on its own port and on the operator's two. The servers run on 127.0.0.1 with free ports, and the songs come from the laptop's real
// schema, in memory. Run with: node --test electron/musician-server.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { register } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createMusicianLibrary } from './musician-library.js';
import { createMusicianServer } from './musician-server.js';
import { createRemoteViewServer } from './remote-view-server.js';
import { initialLiveState, liveReducer } from '../shared/live.js';
import { lyricsStanzaFrame } from '../shared/stage-plan-row.js';
import { musicianCode, musicianSnapshot } from '../shared/musician-view.js';

register(new URL('./test-support/electron-hook.mjs', import.meta.url));
const { readConfig, writeConfig } = await import('./config.js');
const { createSettingsService } = await import('./settings.js');
const { setActiveAssetRoot } = await import('./assets.js');

const CODE = 'ABCDEFGH';
const OTHER = 'HGFEDCBA';
const ROOT = path.resolve(import.meta.dirname, '..');

const SONGS = [
  { id: 1, title: 'Amazing Grace', composer: 'John Newton', musicalKey: 'G', stanzas: [
    { id: 10, stanzaType: 'Intro', lyricsText: 'G  C  G' },
    { id: 11, stanzaType: 'Verse 1', lyricsText: '[G]Amazing [C]grace, how sweet the sound' },
  ] },
  { id: 2, title: 'Holy, Holy, Holy', composer: '', musicalKey: '', stanzas: [{ id: 20, stanzaType: 'Verse 1', lyricsText: 'Holy, holy, holy! Lord God Almighty' }] },
  { id: 3, title: 'Not in the plan', composer: '', musicalKey: 'C', stanzas: [{ id: 30, stanzaType: 'Verse 1', lyricsText: '[C]Hidden words' }] },
];
const library = { song: (id) => SONGS.find((s) => s.id === id) ?? null, plan: () => ({ name: 'Sunday', language: 'en' }), session: () => null, setlists: () => [], rev: () => 0 };

function liveOn(position = 1) {
  const queue = [1, 2].map((id) => ({ id: `q${id}`, label: SONGS[id - 1].title, block: 'word', module: 'lyrics', sourceId: String(id) }));
  const state = liveReducer({ ...initialLiveState(), queue, queuePlanId: 1, queueCursor: 0 }, { type: 'output/set', output: 'projector', on: true });
  return liveReducer(state, { type: 'projector/show', source: 'MASS_QUEUE', frame: lyricsStanzaFrame(SONGS[0], position) });
}

function makeDist(t) {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'apccmma-musician-'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.mkdirSync(path.join(dist, 'remote'));
  fs.writeFileSync(path.join(dist, 'musician.html'), '<!doctype html><title>Musicians View</title>');
  fs.writeFileSync(path.join(dist, 'assets', 'musician-abc.js'), 'console.log("band");');
  fs.writeFileSync(path.join(dist, 'remote', 'viewer.html'), '<!doctype html><title>viewer</title>');
  fs.writeFileSync(path.join(dist, 'secret.txt'), 'not for a phone');
  t.after(() => fs.rmSync(dist, { recursive: true, force: true }));
  return dist;
}

async function musicians(t, { token = CODE, ...options } = {}) {
  const server = createMusicianServer({ distDir: makeDist(t), song: library.song, ...options });
  t.after(() => server.stop());
  const started = await server.start({ host: '127.0.0.1', port: 0, token });
  assert.equal(started.ok, true, started.error);
  server.push(musicianSnapshot(liveOn(), library));
  return { server, port: started.port };
}

/** One request, with the code in the header unless `key` says otherwise. */
function request(port, target, { method = 'GET', key = CODE, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, method, headers: { ...(key ? { 'X-Musician-Key': key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

async function waitFor(check, what, limitMs = 5000) {
  const until = Date.now() + limitMs;
  while (!check()) {
    if (Date.now() > until) assert.fail(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Opens the live feed and collects its messages. */
function follow(t, port, target = `/api/musician/stream?k=${CODE}`) {
  const feed = { messages: [], status: 0, closed: false };
  const req = http.get({ host: '127.0.0.1', port, path: target }, (res) => {
    feed.status = res.statusCode;
    let rest = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      const parts = (rest + chunk).split('\n\n');
      rest = parts.pop();
      for (const part of parts) if (part.startsWith('data: ')) feed.messages.push(JSON.parse(part.slice(6)));
    });
    res.on('close', () => (feed.closed = true));
  });
  req.on('error', () => (feed.closed = true));
  t.after(() => req.destroy());
  return feed;
}

test('the code opens the live state and the songs of the plan, with their chords', async (t) => {
  const { port } = await musicians(t);
  const state = await request(port, '/api/musician/state');
  assert.equal(state.status, 200);
  assert.equal(state.headers['cache-control'], 'no-store');
  assert.equal(state.json().song.title, 'Amazing Grace');
  assert.match(state.json().now.text, /\[C\]grace/);
  const song = await request(port, '/api/musician/song/1');
  assert.equal(song.status, 200);
  assert.deepEqual(song.json().sections.map((s) => s.label), ['Intro', 'Verse 1']);
  assert.equal((await request(port, '/api/musician/song/2')).json().chords, false);
  assert.equal((await request(port, `/api/musician/state?k=${CODE.toLowerCase()}`, { key: null })).status, 200, 'the code in the link, in any case');
});

test('without the right code there is no state, no feed and no song; the empty page still opens to ask for it', async (t) => {
  const { port } = await musicians(t);
  for (const key of [null, OTHER, 'short', `${CODE}X`]) {
    for (const target of ['/api/musician/state', '/api/musician/stream', '/api/musician/song/1']) assert.equal((await request(port, target, { key })).status, 401, `${key} ${target}`);
  }
  const page = await request(port, '/musician', { key: null });
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /Amazing|grace/);
});

test('only songs of the plan can be opened, never the rest of the library', async (t) => {
  const { port } = await musicians(t);
  const other = await request(port, '/api/musician/song/3');
  assert.equal(other.status, 404);
  assert.doesNotMatch(other.text, /Hidden/);
  for (const bad of ['99', 'abc', '1/edit', '', '-1', '1%20OR%201']) assert.equal((await request(port, `/api/musician/song/${bad}`)).status, 404, bad);
});

const OPERATOR_ACTIONS = [
  { action: 'next' },
  { action: 'previous' },
  { action: 'jump', index: 0 },
  { action: 'segment', index: 0 },
  { action: 'blackout' },
  { action: 'welcome' },
  { action: 'golive' },
  { action: 'clear' },
  { action: 'edit', text: 'changed' },
];

test('on its own port every operator address and every method that could change something answers 403, code or no code', async (t) => {
  const { port } = await musicians(t);
  for (const key of [CODE, null, OTHER]) {
    for (const body of OPERATOR_ACTIONS) assert.equal((await request(port, '/api/remote/control', { method: 'POST', key, body })).status, 403, `${key} ${body.action}`);
    for (const target of ['/api/remote/status', '/api/remote/unlock', '/api/remote/stream', '/api/remote/control', '/api/remote/media/1', '/api/remote/slide/1']) {
      assert.equal((await request(port, target, { key })).status, 403, `${key} GET ${target}`);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      for (const target of ['/musician', '/api/musician/state', '/api/musician/song/1', '/api/musician/next', '/api/musician/blackout', '/']) {
        assert.equal((await request(port, target, { method, key })).status, 403, `${key} ${method} ${target}`);
      }
    }
  }
});

test("on the operator's own ports the musicians' code is refused with 403 on every remote route, and controls nothing", async (t) => {
  const controlled = [];
  const dist = makeDist(t);
  for (const role of ['primary', 'secondary']) {
    const server = createRemoteViewServer({ distDir: dist, role, isMusicianCode: (k) => musicianCode(k) === CODE, onControl: (r) => (controlled.push(r), { ok: true }) });
    t.after(() => server.stop());
    const { port } = await server.start({ host: '127.0.0.1', port: 0, pin: null });
    for (const body of OPERATOR_ACTIONS) {
      assert.equal((await request(port, '/api/remote/control', { method: 'POST', body })).status, 403, `${role} header ${body.action}`);
      assert.equal((await request(port, `/api/remote/control?k=${CODE}`, { method: 'POST', key: null, body })).status, 403, `${role} link ${body.action}`);
    }
    for (const target of ['/api/remote/status', '/api/remote/unlock', '/api/remote/stream', '/api/remote/media/1', '/api/remote/slide/1']) assert.equal((await request(port, target)).status, 403, `${role} ${target}`);
    assert.equal((await request(port, '/api/musician/state')).status === 200, false, 'nor does that port serve the songs');
    assert.equal((await request(port, '/api/remote/status', { key: null })).status, 200, 'the operator, with no code, is served as before');
  }
  assert.deepEqual(controlled, []);
});

test('the feed sends the live slide at once and each change after it, and the same slide twice only once', async (t) => {
  const { server, port } = await musicians(t);
  const feed = follow(t, port);
  await waitFor(() => feed.messages.length === 1, 'the first message');
  assert.equal(feed.messages[0].now.label, 'Verse 1');
  assert.deepEqual([server.devices(), server.clients().length], [1, 1]);
  server.push(musicianSnapshot(liveOn(), library));
  server.push(musicianSnapshot(liveReducer(liveOn(), { type: 'projector/blackout' }), library));
  await waitFor(() => feed.messages.length >= 2, 'the change');
  assert.deepEqual(feed.messages.map((m) => m.dark), [false, true]);
});

test('a device the operator disconnected is dropped and stays out', async (t) => {
  const { server, port } = await musicians(t);
  const feed = follow(t, port);
  await waitFor(() => feed.messages.length === 1, 'the first message');
  server.disconnect('127.0.0.1');
  await waitFor(() => feed.closed, 'the feed to close');
  assert.equal(server.devices(), 0);
  assert.equal((await request(port, '/api/musician/state')).status, 403);
});

test('a new code shuts out the old one', async (t) => {
  const { server } = await musicians(t);
  await server.stop();
  const { port } = await server.start({ host: '127.0.0.1', port: 0, token: OTHER });
  assert.equal((await request(port, '/api/musician/state')).status, 401);
  assert.equal((await request(port, '/api/musician/state', { key: OTHER })).status, 200);
});

test('without a code the page does not start, and a taken port is named', async (t) => {
  const { port } = await musicians(t);
  const second = createMusicianServer({ distDir: makeDist(t) });
  t.after(() => second.stop());
  assert.equal((await second.start({ host: '127.0.0.1', port: 0, token: null })).ok, false);
  const taken = await second.start({ host: '127.0.0.1', port, token: CODE });
  assert.deepEqual([taken.ok, /Port in use/.test(taken.error), second.running()], [false, true, false]);
});

test('only the built page is served: no other file, no other web site, and nothing when the license has run out', async (t) => {
  let expired = false;
  const { port } = await musicians(t, { isExpired: () => expired });
  const home = await request(port, `/?k=${CODE}`, { key: null });
  assert.deepEqual([home.status, home.headers.location], [302, `/musician?k=${CODE}`]);
  assert.equal((await request(port, '/assets/musician-abc.js')).status, 200);
  for (const bad of ['/assets/..%2Fsecret.txt', '/secret.txt', '/assets/', '/remote/viewer.html', '/remote', '/tv']) assert.equal((await request(port, bad)).status, 404, bad);
  assert.equal((await request(port, '/api/musician/state', { headers: { Host: 'evil.example' } })).status, 403, 'a web site that points its name here');
  const page = await request(port, '/musician');
  assert.match(page.headers['content-security-policy'], /default-src 'self'/);
  assert.equal(page.headers['set-cookie'], undefined, 'a cookie would be sent to the other ports too');
  expired = true;
  for (const target of ['/musician', '/api/musician/state']) assert.equal((await request(port, target)).status, 403, target);
});

test('a build without the page says so instead of a blank screen', async (t) => {
  const dist = makeDist(t);
  fs.rmSync(path.join(dist, 'musician.html'));
  const server = createMusicianServer({ distDir: dist });
  t.after(() => server.stop());
  const { port } = await server.start({ host: '127.0.0.1', port: 0, token: CODE });
  const page = await request(port, '/musician');
  assert.deepEqual([page.status, /npm run build/.test(page.text)], [503, true]);
});

test('the code is kept in config.json, and the settings page is not given it', (t) => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'apccmma-musician-config-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  assert.deepEqual(readConfig(userData).musician_view, { enabled: false, port: 8789, token: null });
  writeConfig(userData, { musician_view: { enabled: true, port: 8790, token: CODE } });
  assert.deepEqual(readConfig(userData).musician_view, { enabled: true, port: 8790, token: CODE });
  setActiveAssetRoot(path.join(userData, 'apccmma_assets'));
  const shown = createSettingsService({ userData, getDb: () => null, getStatus: () => ({}), appVersion: '1.0.0', showOpenDirectory: async () => ({ canceled: true }) }).get();
  assert.doesNotMatch(JSON.stringify(shown), new RegExp(CODE));
});

test('the library reads the real database, notices a saved song, and never writes', async () => {
  const lyricsModule = await import('./lyrics.js');
  const { PW_MIGRATIONS } = await import('./pw-sessions.js');
  const plans = await import('./mass-plans.js');
  const categories = await import('./song-categories.js');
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
  const L = lyricsModule;
  for (const sql of [...L.LYRICS_MIGRATIONS, ...L.LYRICS_STYLE_MIGRATIONS, ...L.HYMN_DELETE_MIGRATIONS, ...L.HYMN_FILING_MIGRATIONS, ...L.HYMN_FONT_SCALE_MIGRATIONS, ...L.HYMN_DEFAULT_SLIDES_MIGRATIONS, ...L.HYMN_CODE_MIGRATIONS,
    ...plans.MASS_PLAN_MIGRATIONS, ...PW_MIGRATIONS, ...categories.SONG_CATEGORY_MIGRATIONS, ...categories.SONG_SCOPE_MIGRATIONS, ...categories.SONG_CATEGORY_MODE_MIGRATIONS]) db.exec(sql);
  categories.createSongCategoryService(db).createSongCategory({ name: 'General' });
  let changed = () => undefined;
  const lyrics = L.createLyricsService(db, { onLyricsChanged: () => changed() });
  const raw = '[Intro]\nG  C\n\n[Verse 1]\n[G]Amazing [C]grace';
  const { id } = lyrics.importHymn({ title: 'Amazing Grace', composer: '', songCategory: 'General', language: 'EN', musicalKey: 'G', raw });
  const noon = new Date(2027, 0, 2, 12).getTime();
  const today = lyrics.createSetlist({ name: 'Practice', date: '2027-01-02' });
  const old = lyrics.createSetlist({ name: 'Last month', date: '2026-12-01' });
  for (const setlist of [today, old]) lyrics.saveSetlist(setlist.id ?? setlist, [id]);
  const reader = createMusicianLibrary({ lyrics, plans: { getPlan: () => { throw new Error('closed'); } }, praise: { getSession: () => null }, now: () => noon });
  changed = reader.changed;

  assert.equal(reader.song(id).title, 'Amazing Grace');
  assert.equal(reader.song(12345), null);
  assert.equal(reader.plan(1), null, 'a read that fails is no song list, not an error');
  assert.deepEqual(reader.setlists().map((s) => [s.name, s.entries.map((e) => e.hymnId)]), [['Practice', [id]]]);
  assert.deepEqual(reader.setlists(old.id ?? old).map((s) => s.name), ['Last month', 'Practice'], 'the one on air is offered whatever its date');

  const before = reader.rev();
  assert.equal(reader.song(id), reader.song(id), 'kept while nothing is saved');
  lyrics.editLyrics(id, '[Verse 1]\n[D]Amazing [G]grace');
  assert.match(reader.song(id).stanzas.at(-1).lyricsText, /\[D\]Amazing/, 'a save in Song Lyrics is read at once');
  assert.ok(reader.rev() > before);
});

test('the Musicians View has no way to change anything: no control handler, no database, no cloud', () => {
  const server = fs.readFileSync(path.join(ROOT, 'electron/musician-server.js'), 'utf8');
  assert.doesNotMatch(server, /onControl|controlAction|dispatch|\.prepare\(|Set-Cookie/);
  const reader = fs.readFileSync(path.join(ROOT, 'electron/musician-library.js'), 'utf8');
  assert.doesNotMatch(reader, /\.(save|edit|update|delete|create|import|set)[A-Z]\w*\(|prepare\(|fetch\(/);
  for (const file of ['song-sync.js', 'plan-sync.js', 'theme-sync.js']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'electron', file), 'utf8'), /musician/i, file);
});
