// Tests for the desktop song list sync: what is built from the laptop's songs, the retry when the connection returns, and what the
// screen may see. Run with: node --test electron/song-sync.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYNC_INTERVAL_MS, SONG_ROWS_SQL, buildSongList, createSongSync } from './song-sync.js';
import { songsStatusText } from '../shared/cloud-device.js';

const TOKEN = 'device-token-value-that-must-never-leak-0123456789';
const LYRIC_WORDS = 'These lyric words must never be sent to the cloud';

const row = (over = {}) => ({
  uuid: '6f1c2b3a-0000-4000-8000-000000000001',
  title: '  Praise to the Lord  ',
  song_category: 'Entrance Procession',
  language: 'EN',
  musical_key: 'D',
  ...over,
});

/** A fake timer: scheduled callbacks wait until the test fires them. */
function fakeTimers() {
  let next = 1;
  const pending = new Map();
  return {
    setTimer: (fn, ms) => {
      const id = next;
      next += 1;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => pending.delete(id),
    pending: () => [...pending.values()].map((t) => t.ms),
    fireNext: () => {
      const [id, timer] = [...pending.entries()][0] ?? [];
      if (id === undefined) return false;
      pending.delete(id);
      timer.fn();
      return true;
    },
  };
}

const offlineError = () => Object.assign(new Error('Cannot reach the cloud. Check the internet connection and try again.'), { offline: true });

test('a song with no readable scope is sent as General', () => {
  const { songs } = buildSongList([row(), row({ uuid: 'b', primary_category: 'CHOIR' }), row({ uuid: 'c', primary_category: 'PRAISE_AND_WORSHIP' })]);
  assert.deepEqual(songs.map((x) => x.scope), ['GENERAL', 'GENERAL', 'PRAISE_AND_WORSHIP']);
});

test('the list holds only the fields the server takes: id, title, category, scope, language, key and code', () => {
  const { songs, skipped } = buildSongList([row({ primary_category: 'MASS', lyrics: LYRIC_WORDS, composer: 'A Composer', style: 'Slow', media_path: 'x.mp4' })]);
  assert.equal(skipped, 0);
  assert.deepEqual(songs, [{ id: '6f1c2b3a-0000-4000-8000-000000000001', title: 'Praise to the Lord', category: 'Entrance Procession', scope: 'MASS', language: 'English', key: 'D', code: '' }]);
  assert.equal(JSON.stringify(songs).includes(LYRIC_WORDS), false, 'lyrics are never sent');
});

test('the songbook number is sent as `code`, trimmed and within 40 characters, and empty when the song has none', () => {
  const { songs } = buildSongList([
    row({ hymnal_code: ' 195 ' }),
    row({ uuid: 'b', hymnal_code: 'x'.repeat(50) }),
    row({ uuid: 'c', hymnal_code: null }),
  ]);
  assert.deepEqual(songs.map((s) => s.code), ['195', 'x'.repeat(40), '']);
  assert.equal(songs.some((s) => Object.keys(s).some((k) => /hymn/i.test(k))), false, 'no field name the server refuses as lyrics');
  assert.match(SONG_ROWS_SQL, /hymnal_code/);
});

test('the laptop\'s language codes are sent as the names the server stores', () => {
  const { songs } = buildSongList([row({ language: 'EN' }), row({ uuid: 'b', language: 'TL' }), row({ uuid: 'c', language: 'CEB' })]);
  assert.deepEqual(songs.map((s) => s.language), ['English', 'Tagalog', 'Cebuano']);
});

test('a song with an unknown language or no id is left out and counted, not sent', () => {
  const { songs, skipped } = buildSongList([row({ language: 'FR' }), row({ uuid: null }), row({ uuid: 'c' })]);
  assert.equal(songs.length, 1);
  assert.equal(skipped, 2);
});

test('a song with a missing field gets a plain default, so one bad row cannot lose the whole list', () => {
  const { songs, skipped } = buildSongList([row({ title: '   ', song_category: null, musical_key: undefined })]);
  assert.equal(skipped, 0);
  assert.equal(songs[0].title, 'Untitled Song');
  assert.equal(songs[0].category, 'General');
  assert.equal(songs[0].key, '');
});

test('a song field is cut to what the server accepts, and NUL characters are removed', () => {
  const [song] = buildSongList([row({ title: `A\0B${'t'.repeat(300)}`, song_category: 'c'.repeat(50), musical_key: 'k'.repeat(20) })]).songs;
  assert.equal(song.title.length, 200);
  assert.equal(song.title.includes('\0'), false);
  assert.equal(song.category.length, 40);
  assert.equal(song.key.length, 10);
});

test('the song query reads only the columns it may send, and never the lyrics table', () => {
  assert.match(SONG_ROWS_SQL, /SELECT uuid, title, song_category, primary_category, language, musical_key/);
  assert.equal(/hymn_stanzas|lyrics_text|composer|style/.test(SONG_ROWS_SQL), false);
});

test('a successful run sends the whole list once and shows when it synced', async () => {
  const pushed = [];
  const sync = createSongSync({
    readRows: () => [row(), row({ uuid: 'b', title: 'Be Thou My Vision', musical_key: 'Eb' })],
    push: async (songs) => {
      pushed.push(songs);
      return { created: 2, updated: 0, unchanged: 0, removed: 0 };
    },
    now: () => Date.parse('2026-10-27T12:00:00Z'),
  });
  await sync.runOnce();
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].length, 2);
  assert.equal(sync.status().status, 'synced');
  assert.equal(sync.status().lastSyncedAt, '2026-10-27T12:00:00.000Z');
});

test('when the connection is down, the changes wait and are sent when it returns, with a growing wait', async () => {
  const timers = fakeTimers();
  let online = false;
  const pushes = [];
  const sync = createSongSync({
    readRows: () => [row()],
    push: async (songs) => {
      if (!online) throw offlineError();
      pushes.push(songs);
      return { created: 1, updated: 0, unchanged: 0, removed: 0 };
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  await sync.runOnce();
  assert.equal(sync.status().status, 'offline');
  assert.deepEqual(timers.pending(), [30000], 'the first retry waits 30 seconds');
  timers.fireNext();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(timers.pending(), [60000], 'the next wait is longer');
  online = true;
  timers.fireNext();
  await new Promise((r) => setImmediate(r));
  assert.equal(pushes.length, 1, 'the list is sent when the connection returns');
  assert.equal(sync.status().status, 'synced');
});

test('a revoked link stops the retries and shows the plain message', async () => {
  const timers = fakeTimers();
  const sync = createSongSync({
    readRows: () => [row()],
    push: async () => {
      throw Object.assign(new Error('This laptop was unlinked from the website. Link it again.'), { revoked: true });
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  await sync.runOnce();
  assert.equal(sync.status().status, 'error');
  assert.equal(sync.status().message, 'This laptop was unlinked from the website. Link it again.');
  assert.deepEqual(timers.pending(), [], 'no retry is scheduled for a revoked link');
});

test('start runs once and then on the interval; stop leaves nothing scheduled', async () => {
  const timers = fakeTimers();
  let runs = 0;
  const sync = createSongSync({
    readRows: () => [row()],
    push: async () => {
      runs += 1;
      return { created: 0, updated: 0, unchanged: 1, removed: 0 };
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  sync.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(runs, 1);
  assert.deepEqual(timers.pending(), [SYNC_INTERVAL_MS], 'the next run is one interval away');
  sync.stop();
  assert.deepEqual(timers.pending(), [], 'stop cancels the timer');
});

test('only one timer is ever pending, even when an offline retry and the interval are both due', async () => {
  const timers = fakeTimers();
  const sync = createSongSync({
    readRows: () => [row()],
    push: async () => {
      throw offlineError();
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  sync.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(timers.pending().length, 1);
  timers.fireNext();
  await new Promise((r) => setImmediate(r));
  assert.equal(timers.pending().length, 1, 'still one timer after the retry');
  sync.stop();
});

test('the status the screen gets has no token, and nothing is logged while the list is sent', async () => {
  const logged = [];
  const saved = ['log', 'info', 'warn', 'error'].map((m) => {
    const original = console[m];
    console[m] = (...args) => logged.push(args.join(' '));
    return [m, original];
  });
  let sync;
  try {
    sync = createSongSync({
      readRows: () => [row()],
      push: async () => {
        throw Object.assign(new Error('This laptop was unlinked from the website. Link it again.'), { revoked: true });
      },
      setTimer: () => 0,
      clearTimer: () => {},
    });
    await sync.runOnce();
  } finally {
    for (const [m, original] of saved) console[m] = original;
  }
  assert.equal(JSON.stringify(sync.status()).includes(TOKEN), false);
  assert.deepEqual(Object.keys(sync.status()).sort(), ['autoSync', 'counts', 'lastSyncedAt', 'message', 'skipped', 'status', 'unsent']);
  assert.equal(logged.join('\n').includes(TOKEN), false);
});

test('the screen\'s song line reads plainly in each state', () => {
  const now = Date.parse('2026-10-27T12:00:00Z');
  assert.equal(songsStatusText(null, now), 'Songs not synced yet');
  assert.equal(songsStatusText({ status: 'synced', lastSyncedAt: '2026-10-27T11:59:50Z' }, now), 'Songs synced just now');
  assert.equal(songsStatusText({ status: 'synced', lastSyncedAt: '2026-10-27T11:58:00Z' }, now), 'Songs synced 2 minutes ago');
  assert.equal(songsStatusText({ status: 'syncing' }, now), 'Syncing…');
  assert.equal(songsStatusText({ status: 'offline' }, now), "Offline. Changes will send when you're back online.");
  assert.equal(songsStatusText({ status: 'error', message: 'Too many song syncs from this laptop. Wait ten minutes and try again.' }, now), 'Too many song syncs from this laptop. Wait ten minutes and try again.');
});

test('the desktop song code never reads or mentions the browser storage', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const source = fs.readFileSync(path.join(here, 'song-sync.js'), 'utf8');
  const code = source.split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*\*)/.test(line)).join('\n');
  assert.equal(/localStorage|sessionStorage/.test(code), false);
});

// ---- A hymn saved triggers one send, and the timer keeps the send going (point 4) ----

/** A fake clock: timers are kept until the test runs them, and each run is let finish before the next. */
function fakeClock() {
  const timers = new Map();
  let next = 1;
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  return {
    setTimer: (fn, ms) => {
      const id = next;
      next += 1;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    pending: () => [...timers.values()].map((t) => t.ms),
    async fireAll() {
      for (const [id, t] of [...timers]) {
        if (!timers.has(id)) continue;
        timers.delete(id);
        t.fn();
        await flush();
        await flush();
      }
    },
  };
}

test('five quick saves send the list once, about two seconds after the last save', async () => {
  const clock = fakeClock();
  const sent = [];
  const sync = createSongSync({ readRows: () => [row({ uuid: 'a'.repeat(8) + '-0000-4000-8000-000000000001', title: 'Edited' })], push: async (songs) => { sent.push(songs); return { created: 0, updated: 1, unchanged: 0, removed: 0 }; }, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  for (let i = 0; i < 5; i += 1) sync.notify();
  assert.deepEqual(clock.pending(), [2000], 'one wait is pending, not five');
  assert.equal(sync.status().unsent, true, 'the list is marked unsent while the wait runs');
  await clock.fireAll();
  assert.equal(sent.length, 1, 'one send for five saves');
  assert.equal(sync.status().unsent, false, 'the send cleared the unsent mark');
});

test('a failed send, with no connection problem, is retried on the timer, and stays unsent until it succeeds', async () => {
  const clock = fakeClock();
  let calls = 0;
  const sync = createSongSync({
    readRows: () => [row()],
    push: async () => {
      calls += 1;
      if (calls === 1) throw new Error('The server could not save the song list.');
      return { created: 1, updated: 0, unchanged: 0, removed: 0 };
    },
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  sync.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sync.status().status, 'error');
  assert.equal(sync.status().unsent, true, 'the failed list is still unsent');
  assert.ok(clock.pending().includes(SYNC_INTERVAL_MS), 'the timer is set for the next try');
  await clock.fireAll();
  assert.equal(calls, 2, 'the timer sent it again');
  assert.equal(sync.status().status, 'synced');
  assert.equal(sync.status().unsent, false);
  sync.stop();
});

test('a list saved while offline is sent when the connection returns, on the backoff timer', async () => {
  const clock = fakeClock();
  let online = false;
  const sent = [];
  const sync = createSongSync({
    readRows: () => [row({ uuid: 'b'.repeat(8) + '-0000-4000-8000-000000000002', title: 'Saved offline' })],
    push: async (songs) => {
      if (!online) throw offlineError();
      sent.push(songs);
      return { created: 1, updated: 0, unchanged: 0, removed: 0 };
    },
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  sync.notify();
  await clock.fireAll();
  assert.equal(sync.status().status, 'offline');
  assert.equal(sync.status().unsent, true, 'still unsent while offline');
  assert.ok(clock.pending().includes(30 * 1000), 'the first retry is 30 seconds away');
  online = true;
  await clock.fireAll();
  assert.equal(sent.length, 1, 'sent when the connection returned');
  assert.equal(sent[0][0].title, 'Saved offline');
  assert.equal(sync.status().unsent, false);
});

test('a save made while a send is running is sent again afterwards, not lost', async () => {
  const clock = fakeClock();
  const sent = [];
  let release;
  const sync = createSongSync({
    readRows: () => [row()],
    push: (songs) => new Promise((resolve) => {
      sent.push(songs);
      release = () => resolve({ created: 0, updated: 0, unchanged: 1, removed: 0 });
    }),
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const running = sync.runOnce();
  sync.notify();
  release();
  await running;
  await clock.fireAll();
  assert.equal(sent.length, 2, 'the second save is sent once the first send is done');
});

test('Auto-Sync paused: no timer and no send after a save, Re-sync Songs still sends, and resuming sends what is waiting', async () => {
  const timers = fakeTimers();
  const pushed = [];
  const runs = [];
  const sync = createSongSync({
    readRows: () => [row({ title: 'Sample Song Title' })],
    push: async (songs) => {
      pushed.push(songs.length);
      return { created: songs.length, updated: 0, unchanged: 0, removed: 0 };
    },
    autoSync: false,
    onRun: (run) => runs.push(run),
    ...timers,
  });
  sync.start();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(timers.pending(), [], 'nothing on the timer while paused');
  sync.notify();
  assert.deepEqual(timers.pending(), [], 'a save does not schedule a send while paused');
  assert.equal(sync.status().unsent, true);
  const manual = await sync.runOnce('manual');
  assert.equal(manual.status, 'synced');
  assert.deepEqual(manual.counts, { created: 1, updated: 0, unchanged: 0, removed: 0 });
  assert.equal(runs.at(-1).trigger, 'manual');
  sync.notify();
  sync.setAutoSync(true);
  assert.equal(sync.status().autoSync, true);
  assert.ok(timers.pending().includes(SYNC_INTERVAL_MS), 'the interval is back');
  assert.ok(timers.pending().length >= 2, 'and the waiting save is asked for');
  sync.stop();
});
