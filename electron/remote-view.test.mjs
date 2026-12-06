// Tests for Remote view. Run with: node --test electron/remote-view.test.mjs
// Uses only Node's built-ins, so no Electron is needed. The server tests run on 127.0.0.1 with a free port.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { adapterFor, createRemoteViewServer, deviceLabel, networkInfo, parseAirportNetwork, parseNetshInterfaces, pickLocalAddress, wifiName } from './remote-view-server.js';
import {
  REMOTE_VIEW_DEFAULTS,
  controlAction,
  remoteViewSnapshot,
  secondaryViewSnapshot,
  sanitizeRemoteView,
  snapshotForRole,
  validateRemoteViewPatch,
} from '../shared/remote-view.js';
import { initialLiveState, liveReducer } from '../shared/live.js';

const queued = (labels) => labels.map((label, i) => ({ id: `${i}`, label, block: 'word', module: 'lyrics', sourceId: `${i}` }));

test('a phone sees the live text, the item title, and the next item', () => {
  let state = { ...initialLiveState(), queue: queued(['Amazing Grace', 'How Great Thou Art']), queueCursor: 0 };
  state = liveReducer(state, { type: 'output/set', output: 'projector', on: true });
  state = liveReducer(state, {
    type: 'projector/show',
    source: 'MASS_QUEUE',
    frame: { kind: 'lyrics', title: 'Amazing Grace', label: 'Verse 1', text: 'Amazing grace\nhow sweet the sound  ' },
  });
  assert.deepEqual(remoteViewSnapshot(state, 5), {
    screen: 'live',
    title: 'Amazing Grace',
    next: 'How Great Thou Art',
    position: 'Verse 1',
    lines: ['Amazing grace', 'how sweet the sound'],
    nextLines: [],
    sections: { index: 0, count: 1, steps: true },
    image: null,
    lineup: null,
    paused: false,
    updatedAt: 5,
    blackoutActive: false,
    welcomeActive: false,
    projectorPaused: false,
    projectorLive: true,
  });
});

test('a psalm keeps its response on screen with the verse', () => {
  const base = initialLiveState();
  const state = {
    ...base,
    outputs: { projector: true, lowerThird: false, preview: false },
    projector: {
      ...base.projector,
      live: { kind: 'psalm', title: 'Psalm 23', response: 'The Lord is my shepherd.', pages: ['Verse one.', 'Verse two.'], index: 1 },
    },
  };
  const snapshot = remoteViewSnapshot(state);
  assert.equal(snapshot.position, '2 of 2');
  assert.deepEqual(snapshot.lines, ['The Lord is my shepherd.', '', 'Verse two.']);
});

test('the screen state says when the projector is off, idle, or blacked out', () => {
  const base = initialLiveState();
  assert.equal(remoteViewSnapshot({ ...base, queue: queued(['Opening Song']), queueCursor: 0 }).screen, 'off');
  assert.equal(remoteViewSnapshot({ ...base, outputs: { ...base.outputs, projector: true } }).screen, 'idle');
  const dark = { ...base, outputs: { ...base.outputs, projector: true }, projector: { ...base.projector, live: { kind: 'blackout' } } };
  assert.equal(remoteViewSnapshot(dark).screen, 'blackout');
});

test('with no item selected, the next item is the first in the queue', () => {
  const state = { ...initialLiveState(), queue: queued(['Gloria', 'Alleluia']), queueCursor: -1 };
  const snapshot = remoteViewSnapshot(state);
  assert.equal(snapshot.title, '');
  assert.equal(snapshot.next, 'Gloria');
});

test('the welcome screen shows its message only when it is text', () => {
  const base = initialLiveState();
  const welcome = { welcomeType: 'TEXT', message: 'Welcome to Church' };
  const state = {
    ...base,
    welcome,
    outputs: { projector: true, lowerThird: false, preview: false },
    projector: { ...base.projector, live: { kind: 'welcome', lang: 'en' } },
  };
  assert.deepEqual(remoteViewSnapshot(state).lines, ['Welcome to Church']);
  assert.deepEqual(remoteViewSnapshot({ ...state, welcome: { ...welcome, welcomeType: 'IMAGE' } }).lines, []);
});

test('settings fall back to the defaults when a value is wrong', () => {
  assert.deepEqual(sanitizeRemoteView(null), REMOTE_VIEW_DEFAULTS);
  assert.deepEqual(REMOTE_VIEW_DEFAULTS.primary, { enabled: false, port: 8787, pin: null });
  assert.deepEqual(REMOTE_VIEW_DEFAULTS.secondary, { enabled: false, port: 8788, pin: null });
  const wrong = sanitizeRemoteView({ primary: { enabled: 'yes', port: 80, pin: '12a4' }, secondary: { port: 'x' } });
  assert.deepEqual(wrong, { primary: { enabled: false, port: 8787, pin: null }, secondary: { enabled: false, port: 8788, pin: null } });
  assert.deepEqual(sanitizeRemoteView({ primary: { enabled: true, port: 4000, pin: '2468' } }).primary, { enabled: true, port: 4000, pin: '2468' });
});

test('a config saved before the two viewers keeps its port and PIN as the Primary viewer', () => {
  const saved = sanitizeRemoteView({ enabled: true, port: 3003, pin: '4821' });
  assert.deepEqual(saved.primary, { enabled: true, port: 3003, pin: '4821' });
  assert.deepEqual(saved.secondary, REMOTE_VIEW_DEFAULTS.secondary);
});

test('a bad port or PIN is refused with a message; no PIN is allowed', () => {
  assert.throws(() => validateRemoteViewPatch({ role: 'primary', port: 80 }), /port/);
  assert.throws(() => validateRemoteViewPatch({ role: 'primary', pin: '123' }), /4 to 8 digits/);
  assert.throws(() => validateRemoteViewPatch({ role: 'primary', pin: '123456789' }), /4 to 8 digits/);
  assert.doesNotThrow(() => validateRemoteViewPatch({ role: 'primary', pin: null }));
  assert.doesNotThrow(() => validateRemoteViewPatch({ role: 'secondary', pin: '' }));
  assert.doesNotThrow(() => validateRemoteViewPatch({ role: 'secondary', pin: '123456' }));
  assert.throws(() => validateRemoteViewPatch({ pin: null }), /Primary or the Secondary/);
});

test('the two viewers cannot share a port', () => {
  assert.throws(() => validateRemoteViewPatch({ role: 'secondary', port: 8787 }), /different ports/);
  assert.throws(() => validateRemoteViewPatch({ role: 'primary', port: 8788 }), /different ports/);
  assert.doesNotThrow(() => validateRemoteViewPatch({ role: 'primary', port: 9000 }));
});

test('the phone address is a private Wi-Fi or wired address, never a virtual adapter or a public one', () => {
  const entries = [
    { name: 'vEthernet (Default Switch)', family: 'IPv4', internal: false, address: '192.168.56.1' },
    { name: 'Wi-Fi', family: 'IPv4', internal: false, address: '192.168.1.20' },
    { name: 'Loopback', family: 'IPv4', internal: true, address: '127.0.0.1' },
    { name: 'Ethernet', family: 'IPv6', internal: false, address: 'fe80::1' },
  ];
  assert.equal(pickLocalAddress(entries), '192.168.1.20');
  assert.equal(pickLocalAddress([{ name: 'Ethernet', family: 'IPv4', internal: false, address: '172.20.4.9' }]), '172.20.4.9');
  assert.equal(pickLocalAddress([{ name: 'Ethernet', family: 'IPv4', internal: false, address: '8.8.8.8' }]), null);
  assert.equal(pickLocalAddress([]), null);
});

// ---- The server, over real HTTP on 127.0.0.1 ----

function makeDist() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-view-test-'));
  fs.mkdirSync(path.join(dir, 'remote'));
  fs.writeFileSync(path.join(dir, 'remote', 'index.html'), '<!doctype html>phone page');
  fs.writeFileSync(path.join(dir, 'remote', 'remote.js'), 'void 0;');
  fs.writeFileSync(path.join(dir, 'remote', 'viewer.html'), '<!doctype html>viewer page');
  fs.writeFileSync(path.join(dir, 'remote', 'viewer.js'), 'void 0;');
  fs.writeFileSync(path.join(dir, 'remote', 'common.js'), 'void 0;');
  fs.writeFileSync(path.join(dir, 'index.html'), 'the laptop app');
  return dir;
}

function request(port, { method = 'GET', path: target = '/', body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const req = http.request({ host: '127.0.0.1', port, method, path: target, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

/** Opens the live stream. Resolves with the status, and the response and request when it opened. */
function openStream(port, cookie) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/remote/stream', headers: cookie ? { Cookie: cookie } : {} }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return resolve({ status: res.statusCode, req });
      }
      res.setEncoding('utf8');
      resolve({ status: 200, req, res });
    });
    req.on('error', reject);
  });
}

/**
 * The next message the stream sends. It fails after `limitMs` instead of waiting for ever, so a message that never comes is a failed test
 * and the test's `finally` still stops the server (an open server would keep the test run from exiting).
 */
const nextMessage = (res, limitMs = 5000) =>
  new Promise((resolve, reject) => {
    const onData = (chunk) => {
      clearTimeout(timer);
      resolve(chunk);
    };
    const timer = setTimeout(() => {
      res.off('data', onData);
      reject(new Error(`no message from the stream within ${limitMs} ms`));
    }, limitMs);
    res.once('data', onData);
  });

/** Waits until `check()` is true, looking every 10 ms; a fixed pause is not enough when the whole suite keeps the machine busy. */
async function waitFor(check, what, limitMs = 5000) {
  const until = Date.now() + limitMs;
  while (!check()) {
    if (Date.now() > until) assert.fail(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function startOn(server, pin = null) {
  const result = await server.start({ host: '127.0.0.1', port: 0, pin });
  assert.equal(result.ok, true);
  return result.port;
}

/** A request with its own Host header, as a browser sends one for the address it was given. */
function requestAs(port, hostHeader, target = '/api/remote/status') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, headers: { Host: hostHeader } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

test('a web site that points its own domain at this laptop gets nothing', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server);
  try {
    for (const target of ['/', '/api/remote/status', '/api/remote/stream', '/api/remote/control']) {
      assert.equal(await requestAs(port, 'evil.example', target), 403, target);
    }
    assert.equal(await requestAs(port, `127.0.0.1:${port}`), 200, 'by address');
    assert.equal(await requestAs(port, `192.168.1.5:${port}`), 200, 'by the address on the WiFi');
    assert.equal(await requestAs(port, `${os.hostname()}:${port}`), 200, "by the laptop's name");
  } finally {
    await server.stop();
  }
});

test('an expired license refuses the page, the stream and control, on both viewers', async () => {
  for (const role of ['primary', 'secondary']) {
    let expired = true;
    const server = createRemoteViewServer({ distDir: makeDist(), role, isExpired: () => expired, onControl: () => assert.fail('control must not run') });
    const port = await startOn(server);
    try {
      for (const target of ['/', '/remote', '/api/remote/status', '/api/remote/stream']) {
        assert.equal(await requestAs(port, `127.0.0.1:${port}`, target), 403, `${role} ${target}`);
      }
      assert.equal((await request(port, { method: 'POST', path: '/api/remote/control', body: { action: 'next' } })).status, 403);
      expired = false;
      assert.equal(await requestAs(port, `127.0.0.1:${port}`, '/api/remote/status'), 200, 'a renewal opens it again');
    } finally {
      await server.stop();
    }
  }
});

test('one phone cannot hold open any number of live pages', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server);
  const open = [];
  try {
    for (let i = 0; i < 8; i += 1) {
      const stream = await openStream(port);
      assert.equal(stream.status, 200, `page ${i + 1}`);
      open.push(stream);
    }
    const refused = await openStream(port);
    assert.equal(refused.status, 503);
  } finally {
    for (const { req } of open) req.destroy();
    await server.stop();
  }
});

test('a phone that goes away mid-file does not leave the file open', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-view-leak-'));
  const file = path.join(dir, 'large.mp4');
  fs.writeFileSync(file, Buffer.alloc(32 * 1024 * 1024));
  const server = createRemoteViewServer({ distDir: makeDist(), role: 'secondary', mediaFile: () => file });
  const port = await startOn(server);
  const opened = [];
  const real = fs.createReadStream;
  fs.createReadStream = (...args) => {
    const stream = real(...args);
    opened.push(stream);
    return stream;
  };
  try {
    for (const headers of [{}, { Range: 'bytes=0-' }]) {
      await new Promise((resolve, reject) => {
        const req = http.get({ host: '127.0.0.1', port, path: '/api/remote/media/7', headers, agent: false }, (res) => {
          res.once('data', () => {
            req.destroy();
            resolve();
          });
        });
        req.on('error', (err) => (err.code === 'ECONNRESET' ? resolve() : reject(err)));
      });
    }
    await waitFor(() => opened.length === 2 && opened.every((s) => s.destroyed), 'both file reads to close');
    assert.equal(opened.length, 2);
    assert.deepEqual(opened.map((s) => s.destroyed), [true, true], 'both reads are closed');
  } finally {
    fs.createReadStream = real;
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a file that cannot be read ends that one request, and the server carries on', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-view-readfail-'));
  const file = path.join(dir, 'clip.mp4');
  fs.writeFileSync(file, 'abc');
  const server = createRemoteViewServer({ distDir: makeDist(), role: 'secondary', mediaFile: () => file });
  const port = await startOn(server);
  const real = fs.createReadStream;
  fs.createReadStream = () => real(path.join(dir, 'gone-before-it-was-read.mp4'));
  try {
    await new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/remote/media/7', agent: false }, (res) => {
        res.resume();
        res.on('close', resolve);
        res.on('error', resolve);
      });
      req.on('error', resolve);
    });
    fs.createReadStream = real;
    assert.equal((await request(port, { path: '/api/remote/status' })).status, 200, 'the server still answers');
  } finally {
    fs.createReadStream = real;
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the page and live screen are served on the local network with no outside links', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server);
  try {
    const page = await request(port, { path: '/' });
    assert.equal(page.status, 200);
    assert.match(page.text, /phone page/);
    assert.match(page.headers['content-security-policy'], /default-src 'self'/);

    assert.equal((await request(port, { path: '/remote/remote.js' })).status, 200);
    assert.equal((await request(port, { path: '/remote/%2e%2e/index.html' })).status, 404, 'the page cannot read outside its folder');
    assert.equal((await request(port, { path: '/index.html' })).status, 404, 'the laptop app is not served');
    assert.equal((await request(port, { path: '/lower-third' })).status, 404);

    const status = JSON.parse((await request(port, { path: '/api/remote/status' })).text);
    assert.deepEqual(status, { role: 'primary', pinRequired: false, unlocked: true });
  } finally {
    await server.stop();
  }
});

test('the page is read-only: it accepts no change except the PIN', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server);
  try {
    assert.equal((await request(port, { method: 'POST', path: '/api/remote/stream', body: {} })).status, 405);
    assert.equal((await request(port, { method: 'POST', path: '/remote/remote.js', body: {} })).status, 405);
    assert.equal((await request(port, { method: 'POST', path: '/api/remote/status', body: {} })).status, 405);
  } finally {
    await server.stop();
  }
});

test('phones receive the latest live screen, then each update, and a closed phone is no longer counted', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server);
  try {
    server.push({ screen: 'live', title: 'First' });
    const opened = await openStream(port);
    assert.equal(opened.status, 200);
    assert.match(await nextMessage(opened.res), /"title":"First"/);
    assert.equal(server.devices(), 1);

    const update = nextMessage(opened.res);
    server.push({ screen: 'live', title: 'Second' });
    assert.match(await update, /"title":"Second"/);

    opened.req.destroy();
    await waitFor(() => server.devices() === 0, 'the closed phone to be dropped');
    assert.equal(server.devices(), 0);
  } finally {
    await server.stop();
  }
});

test('with a PIN, nothing is sent until the right PIN is given', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server, '4821');
  try {
    server.push({ screen: 'live', title: 'Secret lyrics' });
    assert.deepEqual(JSON.parse((await request(port, { path: '/api/remote/status' })).text), { role: 'primary', pinRequired: true, unlocked: false });

    const locked = await openStream(port);
    assert.equal(locked.status, 401);
    assert.equal(locked.res, undefined);
    locked.req.destroy();

    const wrong = await request(port, { method: 'POST', path: '/api/remote/unlock', body: { pin: '0000' } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers['set-cookie'], undefined);

    const right = await request(port, { method: 'POST', path: '/api/remote/unlock', body: { pin: '4821' } });
    assert.equal(right.status, 200);
    assert.match(right.headers['set-cookie'][0], /^apccmma_remote_primary=[0-9a-f]{48}; Path=\/; HttpOnly; SameSite=Strict$/);
    const cookie = right.headers['set-cookie'][0].split(';')[0];

    const unlocked = await openStream(port, cookie);
    assert.equal(unlocked.status, 200);
    assert.match(await nextMessage(unlocked.res), /Secret lyrics/);
    unlocked.req.destroy();
  } finally {
    await server.stop();
  }
});

test('wrong PINs pause the unlock after five tries', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server, '4821');
  try {
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await request(port, { method: 'POST', path: '/api/remote/unlock', body: { pin: '0000' } })).status, 401);
    }
    const paused = await request(port, { method: 'POST', path: '/api/remote/unlock', body: { pin: '4821' } });
    assert.equal(paused.status, 429, 'the right PIN is refused while the pause lasts');
  } finally {
    await server.stop();
  }
});

test('stopping the page ends the connections and frees the port', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server);
  const opened = await openStream(port);
  assert.equal(opened.status, 200);
  await server.stop();
  assert.equal(server.running(), false);
  await assert.rejects(request(port, { path: '/' }), { code: 'ECONNREFUSED' });
});

test('a taken port is refused with a message, and the page does not start', async () => {
  const first = createRemoteViewServer({ distDir: makeDist() });
  const taken = await startOn(first);
  const second = createRemoteViewServer({ distDir: makeDist() });
  try {
    const result = await second.start({ host: '127.0.0.1', port: taken, pin: null });
    assert.deepEqual(result, { ok: false, error: 'Port in use, pick another' });
    assert.equal(second.running(), false);
    assert.equal(second.port(), null);
  } finally {
    await second.stop();
    await first.stop();
  }
});

test('the page does not start on an address the laptop does not have', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const result = await server.start({ host: '203.0.113.1', port: 0, pin: null });
  assert.equal(result.ok, false);
  assert.equal(server.running(), false);
});

// ---- The Primary and Secondary viewers ----

const sheet = (lines) => ({ kind: 'deck', title: 'Gloria', slides: lines.map((text) => [{ text }]), index: 0, style: null });

/** A projector showing the first slide of a three-slide deck, with a queue of two items. */
function deckOn(index = 0) {
  const base = initialLiveState();
  const frame = { ...sheet(['Slide one', 'Slide two', 'Slide three']), index };
  return {
    ...base,
    outputs: { ...base.outputs, projector: true },
    queue: queued(['Gloria', 'Alleluia']),
    queueCursor: 0,
    projector: { ...base.projector, live: frame, staged: frame },
  };
}

test('Next and Previous step the slide the way the arrow keys do, through the same action', () => {
  const state = deckOn(0);
  const next = controlAction(state, { action: 'next' });
  assert.deepEqual(next, { ok: true, action: { type: 'projector/step', delta: 1 } });
  const after = liveReducer(state, next.action);
  assert.equal(after.projector.live.index, 1);
  assert.equal(remoteViewSnapshot(after).lines[0], 'Slide two');
  assert.equal(controlAction(after, { action: 'previous' }).action.delta, -1);
});

test('jump goes to a slide by its number, and to the same slide changes nothing', () => {
  const state = deckOn(0);
  const jump = controlAction(state, { action: 'jump', index: 2 });
  assert.deepEqual(jump, { ok: true, action: { type: 'projector/step', delta: 2 } });
  assert.equal(liveReducer(state, jump.action).projector.live.index, 2);
  assert.deepEqual(controlAction(state, { action: 'jump', index: 0 }), { ok: true, action: null });
  assert.equal(controlAction(state, { action: 'jump', index: 9 }).ok, false, 'a slide past the end is refused');
});

test('a paused projector refuses every control, and the page says why', () => {
  const base = deckOn(0);
  const paused = { ...base, projector: { ...base.projector, paused: true } };
  assert.deepEqual(controlAction(paused, { action: 'next' }), { ok: false, status: 409, error: 'Paused by operator' });
  assert.equal(remoteViewSnapshot(paused).paused, true);
});

test('a control with no slides to step through is refused, and so is an unknown one', () => {
  const base = initialLiveState();
  const idle = { ...base, outputs: { ...base.outputs, projector: true } };
  assert.equal(controlAction(idle, { action: 'next' }).ok, false);
  assert.equal(controlAction(deckOn(0), { action: 'stop' }).status, 400);
  assert.equal(controlAction(deckOn(0), null).status, 400);
});

test('the Primary sees the next slide and the section list; the Secondary sees neither', () => {
  const snapshot = remoteViewSnapshot(deckOn(0), 1);
  assert.deepEqual(snapshot.nextLines, ['Slide two']);
  assert.deepEqual(snapshot.sections, { index: 0, count: 3 });
  assert.equal(remoteViewSnapshot(deckOn(2)).nextLines.length, 0, 'the last slide has nothing after it');

  const viewer = snapshotForRole(snapshot, 'secondary');
  assert.deepEqual(Object.keys(viewer).sort(), ['image', 'lines', 'next', 'position', 'screen', 'title', 'updatedAt']);
  assert.deepEqual(viewer.lines, ['Slide one']);
  assert.equal(viewer.next, 'Alleluia');
  assert.equal(snapshotForRole(snapshot, 'primary'), snapshot);
});

test('the Secondary viewer gets no next slide and no section list over the wire', async () => {
  const server = createRemoteViewServer({ distDir: makeDist(), role: 'secondary' });
  const port = await startOn(server);
  try {
    server.push(remoteViewSnapshot(deckOn(0), 1));
    const opened = await openStream(port);
    const message = JSON.parse((await nextMessage(opened.res)).replace(/^data: /, ''));
    assert.equal(message.lines[0], 'Slide one');
    assert.equal('nextLines' in message, false);
    assert.equal('sections' in message, false);
    assert.equal('paused' in message, false);
    opened.req.destroy();
  } finally {
    await server.stop();
  }
});

test('the Secondary port refuses control requests, even with a valid session and a crafted body', async () => {
  let calls = 0;
  const server = createRemoteViewServer({
    distDir: makeDist(),
    role: 'secondary',
    onControl: () => {
      calls += 1;
      return { ok: true };
    },
  });
  const port = await startOn(server, '4821');
  try {
    const right = await request(port, { method: 'POST', path: '/api/remote/unlock', body: { pin: '4821' } });
    assert.match(right.headers['set-cookie'][0], /^apccmma_remote_secondary=/, 'the Secondary keeps its own session cookie');
    const cookie = right.headers['set-cookie'][0].split(';')[0];

    const withSession = await request(port, { method: 'POST', path: '/api/remote/control', body: { action: 'next' }, cookie });
    assert.equal(withSession.status, 403);
    const withoutSession = await request(port, { method: 'POST', path: '/api/remote/control', body: { action: 'next' } });
    assert.equal(withoutSession.status, 403);
    assert.equal(calls, 0);
  } finally {
    await server.stop();
  }
});

test('the Secondary port serves only its own page and scripts, not the controls', async () => {
  const server = createRemoteViewServer({ distDir: makeDist(), role: 'secondary' });
  const port = await startOn(server);
  try {
    assert.match((await request(port, { path: '/' })).text, /viewer page/);
    assert.equal((await request(port, { path: '/remote/viewer.js' })).status, 200);
    assert.equal((await request(port, { path: '/remote/index.html' })).status, 404);
    assert.equal((await request(port, { path: '/remote/remote.js' })).status, 404, 'the controls script is not served');
  } finally {
    await server.stop();
  }
});

test('the Primary port serves the controls page, and not the viewer page', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server);
  try {
    assert.match((await request(port, { path: '/' })).text, /phone page/);
    assert.equal((await request(port, { path: '/remote/viewer.js' })).status, 404);
  } finally {
    await server.stop();
  }
});

test('the Primary accepts a JSON control request and passes it on with the device; other bodies are refused', async () => {
  const calls = [];
  const server = createRemoteViewServer({
    distDir: makeDist(),
    role: 'primary',
    onControl: (req, device) => {
      calls.push({ req, device });
      return { ok: true };
    },
  });
  const port = await startOn(server);
  try {
    const ok = await request(port, { method: 'POST', path: '/api/remote/control', body: { action: 'next' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(calls[0].req, { action: 'next' });
    assert.equal(calls[0].device.ip, '127.0.0.1');
    assert.equal(calls[0].device.label, 'Browser');

    const form = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/remote/control', headers: { 'Content-Type': 'text/plain' } }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject);
      req.end('{"action":"next"}');
    });
    assert.equal(form, 415, 'a body that is not JSON is refused before it is read');
    assert.equal(calls.length, 1);
  } finally {
    await server.stop();
  }
});

test('a control request needs the PIN on the Primary, and the refusal reaches the phone with its message', async () => {
  const server = createRemoteViewServer({
    distDir: makeDist(),
    role: 'primary',
    onControl: () => ({ ok: false, status: 409, error: 'Paused by operator' }),
  });
  const port = await startOn(server, '4821');
  try {
    assert.equal((await request(port, { method: 'POST', path: '/api/remote/control', body: { action: 'next' } })).status, 401);
    const right = await request(port, { method: 'POST', path: '/api/remote/unlock', body: { pin: '4821' } });
    const cookie = right.headers['set-cookie'][0].split(';')[0];
    const paused = await request(port, { method: 'POST', path: '/api/remote/control', body: { action: 'next' }, cookie });
    assert.equal(paused.status, 409);
    assert.equal(JSON.parse(paused.text).error, 'Paused by operator');
  } finally {
    await server.stop();
  }
});

test('phones past the device cap are turned away with a message', async () => {
  const server = createRemoteViewServer({ distDir: makeDist(), canConnect: () => false });
  const port = await startOn(server);
  try {
    const turned = await openStream(port);
    assert.equal(turned.status, 503);
  } finally {
    await server.stop();
  }
});

test('a phone is named from its browser', () => {
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'iPhone');
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'Android');
  assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows');
  assert.equal(deviceLabel(''), 'Browser');
});

test('the phone list shows each connected phone once, and a disconnected phone is dropped and refused until the page restarts', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server);
  try {
    const first = await openStream(port);
    const second = await openStream(port);
    assert.equal(first.status, 200);
    const clients = server.clients();
    assert.equal(clients.length, 1, 'two tabs on one address are one phone');
    assert.equal(clients[0].ip, '127.0.0.1');
    assert.equal(clients[0].tabs, 2);
    assert.equal(typeof clients[0].since, 'number');

    const ended = new Promise((resolve) => first.res.once('end', resolve));
    first.res.resume();
    assert.equal(server.disconnect('127.0.0.1'), 2);
    await ended;
    assert.equal(server.devices(), 0);
    assert.deepEqual(server.clients(), []);

    const again = await openStream(port);
    assert.equal(again.status, 403, 'the phone cannot reconnect');
    again.req.destroy();
    assert.equal((await request(port, { path: '/api/remote/status' })).status, 403);
    second.req.destroy();
  } finally {
    await server.stop();
  }
  // A restart forgives the phone.
  const restarted = await startOn(server);
  try {
    assert.equal((await request(restarted, { path: '/api/remote/status' })).status, 200);
  } finally {
    await server.stop();
  }
});

test('a disconnected phone that had unlocked with the PIN is refused, even with its old session cookie', async () => {
  const server = createRemoteViewServer({ distDir: makeDist() });
  const port = await startOn(server, '4821');
  try {
    const right = await request(port, { method: 'POST', path: '/api/remote/unlock', body: { pin: '4821' } });
    const cookie = right.headers['set-cookie'][0].split(';')[0];
    assert.equal(server.disconnect(''), 0, 'an empty address does nothing');
    assert.equal((await request(port, { path: '/api/remote/status', cookie })).status, 200);

    assert.equal(server.disconnect('127.0.0.1'), 0, 'no page was open');
    const refused = await openStream(port, cookie);
    assert.equal(refused.status, 403);
    refused.req.destroy();
    assert.equal((await request(port, { method: 'POST', path: '/api/remote/unlock', body: { pin: '4821' } })).status, 403, 'it cannot unlock again');
  } finally {
    await server.stop();
  }
});

const NETSH = `
There is 1 interface on the system:

    Name                   : Wi-Fi
    Description            : Intel(R) Wi-Fi 6 AX201 160MHz
    GUID                   : 0b2c4d1e-0000-0000-0000-000000000000
    Physical address       : aa:bb:cc:dd:ee:ff
    State                  : connected
    SSID                   : Parish Guest: 5G
    BSSID                  : 11:22:33:44:55:66
    Network type           : Infrastructure
`;

test('the WiFi name is read from netsh and networksetup output', () => {
  assert.deepEqual(parseNetshInterfaces(NETSH), [{ name: 'Wi-Fi', ssid: 'Parish Guest: 5G' }], 'BSSID is not the name, and a colon in the name is kept');
  assert.deepEqual(parseNetshInterfaces('    Name : Wi-Fi\n    State : disconnected\n'), [{ name: 'Wi-Fi', ssid: null }]);
  assert.deepEqual(parseNetshInterfaces(null), []);
  assert.equal(parseAirportNetwork('Current Wi-Fi Network: Choir Loft\n'), 'Choir Loft');
  assert.equal(parseAirportNetwork('You are not associated with an AirPort network.\n'), null);
});

test('the network line names the WiFi, the hotspot, or a plain local network', async () => {
  const entries = [
    { name: 'Wi-Fi', family: 'IPv4', address: '192.168.1.20', internal: false },
    { name: 'Ethernet', family: 'IPv4', address: '10.0.0.5', internal: false },
  ];
  const calls = [];
  const exec = async (command, args) => {
    calls.push([command, ...args].join(' '));
    return NETSH;
  };
  assert.equal(adapterFor(entries, '10.0.0.5'), 'Ethernet');
  assert.deepEqual(await networkInfo('192.168.1.20', { entries, platform: 'win32', exec }), { kind: 'wifi', ssid: 'Parish Guest: 5G', ip: '192.168.1.20' });
  assert.deepEqual(calls, ['netsh wlan show interfaces']);
  assert.deepEqual(await networkInfo('10.0.0.5', { entries, platform: 'win32', exec }), { kind: 'wired', ssid: null, ip: '10.0.0.5' });
  assert.equal(calls.length, 1, 'a cable adapter is not looked up');
  assert.deepEqual(await networkInfo('192.168.137.1', { entries, platform: 'win32', exec }), { kind: 'hotspot', ssid: null, ip: '192.168.137.1' });
  assert.deepEqual(await networkInfo(null), { kind: 'none', ssid: null, ip: null });
  // A failed command (null output) leaves the network unnamed.
  assert.equal(await wifiName('Wi-Fi', 'win32', async () => null), null);
  assert.equal(await wifiName('en0', 'darwin', async () => 'Current Wi-Fi Network: Choir Loft'), 'Choir Loft');
  assert.equal(await wifiName('wlan0', 'linux', async () => 'Choir Loft\n'), 'Choir Loft');
});

test('Go Live reaches Remote Primary and the TV with the projector off, when Remote is on or a TV is casting', () => {
  const frame = { kind: 'lyrics', title: 'Sample Slide Title', label: 'Verse 1', text: 'Sample Verse Line' };
  const show = (state) => liveReducer(state, { type: 'projector/show', source: 'MASS_QUEUE', frame });
  const off = show(initialLiveState());
  assert.equal(off.outputs.projector, false, 'the projector is off');
  assert.equal(remoteViewSnapshot(off).screen, 'off', 'with no output at all, the phones show nothing');

  // Remote on: the Primary viewer and the Secondary (/tv) both show the slide.
  const remote = show(liveReducer(initialLiveState(), { type: 'display/live', value: true }));
  assert.equal(remote.outputs.projector, false);
  assert.equal(remoteViewSnapshot(remote).screen, 'live');
  assert.deepEqual(remoteViewSnapshot(remote).lines, ['Sample Verse Line']);
  assert.equal(secondaryViewSnapshot(remote).frame.lines[0], 'Sample Verse Line');

  // A TV casting (Nearby TV Cast): the Primary viewer is driven too, and the shared flag follows the cast.
  let cast = liveReducer(initialLiveState(), { type: 'display/cast', value: true });
  cast = show(cast);
  assert.equal(cast.outputs.projector, false);
  assert.equal(remoteViewSnapshot(cast).screen, 'live');
  assert.deepEqual(remoteViewSnapshot(cast).lines, ['Sample Verse Line']);
  assert.equal(remoteViewSnapshot(liveReducer(cast, { type: 'display/cast', value: false })).screen, 'off', 'cast stopped, nothing shows');
});
