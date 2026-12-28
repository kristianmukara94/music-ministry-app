// Find Lyrics' browser: a web page is shut off from the app, opens only public web pages, and is read only when the operator asks.
// Run with: node --test electron/web-lyrics.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PAGE_READER, PLACE_EVENTS, WEB_LYRICS_PARTITION, WEB_LYRICS_PREFERENCES, createWebLyrics, guardWebPage, mayRequest, newWindowTarget, plainUserAgent, restrictWebSession, viewBounds, webPageKey,
} from './web-lyrics.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise((resolve) => setImmediate(resolve));

class FakeContents extends EventEmitter {
  constructor(session) {
    super();
    Object.assign(this, { session, url: '', loads: [], sent: [], focused: 0, dead: false, muted: false, input: [], scripts: [], answer: null });
    this.navigationHistory = { canGoBack: () => this.loads.length > 1, canGoForward: () => false, goBack: () => this.loads.pop(), goForward() {} };
  }
  setWindowOpenHandler(fn) { this.openWindow = fn; }
  setAudioMuted(on) { this.muted = on; }
  getURL() { return this.url; }
  getTitle() { return 'A page'; }
  isLoadingMainFrame() { return false; }
  isDestroyed() { return this.dead; }
  close() { this.dead = true; }
  focus() { this.focused += 1; this.emit('focus'); }
  send(channel, value) { this.sent.push([channel, value]); }
  sendInputEvent(event) { this.input.push(event); }
  getZoomFactor() { return 1.25; }
  reload() { this.reloaded = (this.reloaded ?? 0) + 1; }
  loadURL(url) { this.loads.push(url); this.url = url; this.emit('did-navigate'); return Promise.resolve(); }
  /** The page over the DevTools protocol: its frame, a world of its own in it, and a script run there. */
  debugger = {
    on: false,
    isAttached: () => this.debugger.on,
    attach: () => { this.debugger.on = true; },
    detach: () => { this.debugger.on = false; },
    sendCommand: async (method, params) => {
      assert.ok(this.debugger.on);
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'top', url: this.url } } };
      if (method === 'Page.createIsolatedWorld') { assert.equal(params.frameId, 'top'); return { executionContextId: 7 }; }
      assert.equal(method, 'Runtime.evaluate');
      this.scripts.push(params);
      if (this.answer instanceof Error) return { result: {}, exceptionDetails: { text: this.answer.message } };
      return { result: { value: this.answer } };
    },
  };
}

function fakeSession() {
  const s = new EventEmitter();
  Object.assign(s, {
    cleared: 0,
    webRequest: { onBeforeRequest: (fn) => { s.filter = fn; } },
    setPermissionRequestHandler: (fn) => { s.ask = fn; },
    setPermissionCheckHandler: (fn) => { s.check = fn; },
    setDevicePermissionHandler: (fn) => { s.device = fn; },
    getUserAgent: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) apccmma/1.0.118 Chrome/130.0.0.0 Electron/33.4.11 Safari/537.36',
    setUserAgent: (ua) => { s.ua = ua; },
    clearStorageData: () => { s.cleared += 1; return Promise.resolve(); },
    clearCache: () => Promise.resolve(),
  });
  return s;
}

function browser() {
  const handlers = {};
  const webSession = fakeSession();
  const partitions = [];
  const clock = { time: 0, pauses: 0 };
  const views = [];
  const win = Object.assign(new EventEmitter(), {
    webContents: new FakeContents({}),
    children: [],
    isDestroyed: () => false,
    minimized: false,
    isMinimized: () => win.minimized,
    // As Windows reports it: a minimised window has no size.
    getContentSize: () => (win.minimized ? [0, 0] : [1000, 800]),
  });
  win.contentView = { addChildView: (v) => win.children.push(v), removeChildView: (v) => win.children.splice(win.children.indexOf(v), 1) };
  class View {
    constructor(options) {
      this.options = options;
      this.webContents = new FakeContents(webSession);
      views.push(this);
    }
    setBackgroundColor() {}
    setBounds(b) { this.bounds = b; }
    setVisible(on) { this.visible = on; }
  }
  const clipboard = { writeText: (text) => { clipboard.text = text; } };
  const keys = [];
  const lyrics = createWebLyrics({
    WebContentsView: View,
    session: { fromPartition: (name) => { partitions.push(name); return webSession; } },
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    clipboard,
    operator: () => win,
    attachKeys: (contents) => keys.push(contents),
    // The clock moves only when the browser waits.
    pause: async (ms) => { clock.time += ms; clock.pauses += 1; views.at(-1)?.webContents.onPause?.(clock.pauses); },
    log: { warn() {} },
  });
  const call = (name, ...args) => handlers[`weblyrics:${name}`]({ sender: win.webContents, senderFrame: { parent: null } }, ...args);
  return { lyrics, handlers, call, win, views, partitions, webSession, clipboard, keys, clock, page: () => views.at(-1)?.webContents };
}

const event = (extra = {}) => ({ prevented: false, preventDefault() { this.prevented = true; }, ...extra });

test('the page has no Node, no bridge, a sandbox and a session of its own that is never written to disk', () => {
  assert.equal(WEB_LYRICS_PREFERENCES.nodeIntegration, false);
  assert.equal(WEB_LYRICS_PREFERENCES.nodeIntegrationInSubFrames, false);
  assert.equal(WEB_LYRICS_PREFERENCES.contextIsolation, true);
  assert.equal(WEB_LYRICS_PREFERENCES.sandbox, true);
  assert.equal(WEB_LYRICS_PREFERENCES.webSecurity, true);
  assert.equal(WEB_LYRICS_PREFERENCES.webviewTag, false);
  assert.equal('preload' in WEB_LYRICS_PREFERENCES, false);
  assert.doesNotMatch(WEB_LYRICS_PARTITION, /^persist:/);
  assert.ok(Object.isFrozen(WEB_LYRICS_PREFERENCES));
  const { call, views, partitions } = browser();
  call('open');
  assert.deepEqual(partitions, [WEB_LYRICS_PARTITION]);
  assert.deepEqual(views[0].options.webPreferences, { ...WEB_LYRICS_PREFERENCES });
});

test('its session refuses every permission and download, and keeps the app out of its name', () => {
  const s = fakeSession();
  restrictWebSession(s);
  for (const permission of ['media', 'geolocation', 'notifications', 'fullscreen', 'openExternal', 'clipboard-read']) {
    let answer;
    s.ask(null, permission, (ok) => { answer = ok; });
    assert.equal(answer, false, permission);
    assert.equal(s.check(null, permission), false);
  }
  assert.equal(s.device({}), false);
  const download = event();
  s.emit('will-download', download);
  assert.equal(download.prevented, true);
  assert.equal(s.ua, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36');
  assert.equal(plainUserAgent(undefined), '');
  const asked = (url, resourceType) => { let out; s.filter({ url, resourceType }, (r) => { out = !r.cancel; }); return out; };
  assert.equal(asked('https://genius.com/x', 'mainFrame'), true);
  assert.equal(asked('file:///C:/Windows/win.ini', 'mainFrame'), false);
});

test('only public web addresses are fetched: no file, no app protocol, nothing on this computer or the church network', () => {
  for (const url of ['file:///C:/Users/x', 'apccmma://media/1', 'chrome-extension://x/a', 'http://localhost:5173/', 'http://127.0.0.1:47800/api/remote', 'http://192.168.1.1/', 'ws://127.0.0.1:1/', 'nonsense']) {
    for (const type of ['mainFrame', 'subFrame', 'image', 'xhr']) assert.equal(mayRequest(url, type), false, `${type} ${url}`);
  }
  assert.equal(mayRequest('https://images.genius.com/a.png', 'image'), true);
  assert.equal(mayRequest('data:image/png;base64,AA', 'image'), true);
  assert.equal(mayRequest('data:text/html,<h1>x', 'mainFrame'), false);
  assert.equal(mayRequest('wss://live.example.org/', 'webSocket'), true);
});

test('a page cannot leave the web or open a window', async () => {
  const contents = new FakeContents({});
  const blocked = [];
  guardWebPage(contents, { onBlocked: (url) => blocked.push(url) });
  assert.equal(contents.muted, true, 'no sound in the church from a web page');
  for (const name of ['will-navigate', 'will-frame-navigate', 'will-redirect']) {
    for (const url of ['file:///C:/x', 'javascript:alert(1)', 'data:text/html,x', 'spotify:track:1', 'http://localhost/', 'about:blank']) {
      const e = event({ url, isMainFrame: true });
      contents.emit(name, e);
      assert.equal(e.prevented, true, `${name} ${url}`);
    }
    const ok = event({ url: 'https://genius.com/x', isMainFrame: true });
    contents.emit(name, ok);
    assert.equal(ok.prevented, false);
  }
  assert.equal(blocked.length, 18);
  const frame = event({ url: 'about:blank', isMainFrame: false });
  contents.emit('will-frame-navigate', frame);
  assert.equal(frame.prevented, false, "a page's own empty frame");
  const inFrame = event({ url: 'file:///C:/x', isMainFrame: false });
  contents.emit('will-frame-navigate', inFrame);
  assert.equal(inFrame.prevented, true);

  contents.url = 'https://www.google.com/search?q=x';
  const open = (url, disposition) => contents.openWindow({ url, disposition });
  for (const [url, disposition] of [['https://genius.com/x', 'foreground-tab'], ['https://ads.example/x', 'new-window'], ['file:///C:/x', 'foreground-tab']]) assert.deepEqual(open(url, disposition), { action: 'deny' }, url);
  await tick();
  assert.deepEqual(contents.loads, ['https://genius.com/x'], 'a search result that asks for a new tab opens here instead');
  assert.equal(newWindowTarget({ url: 'https://ads.example/', disposition: 'foreground-tab' }, 'https://genius.com/x'), null, 'an advert does not take the page over');
  assert.equal(newWindowTarget({ url: 'https://tabs.ultimate-guitar.com/1', disposition: 'foreground-tab' }, 'https://www.ultimate-guitar.com/a'), 'https://tabs.ultimate-guitar.com/1');
});

test('only the console may use it: not a web page, a frame, or another window', () => {
  const { handlers, win, call, page } = browser();
  call('open');
  for (const sender of [new FakeContents({}), page()]) assert.throws(() => handlers['weblyrics:read']({ sender, senderFrame: { parent: null } }), /control window/);
  assert.throws(() => handlers['weblyrics:go']({ sender: win.webContents, senderFrame: { parent: {} } }, 'x'), /control window/);
  assert.deepEqual(Object.keys(handlers).sort(), ['close', 'copy', 'focus', 'go', 'open', 'place', 'read', 'run'].map((n) => `weblyrics:${n}`));
});

test('words are searched, addresses open, anything else is refused before a page is touched', () => {
  const { call, page, win } = browser();
  assert.deepEqual(call('go', 'file:///C:/Windows/win.ini', 'google'), { error: 'blocked' });
  assert.deepEqual(call('go', ' ', 'google'), { error: 'empty' });
  assert.equal(page(), undefined);
  assert.equal(call('go', 'Amazing Grace', 'genius').url, 'https://genius.com/search?q=Amazing%20Grace');
  assert.deepEqual(page().loads, ['https://genius.com/search?q=Amazing%20Grace']);
  const last = win.webContents.sent.at(-1);
  assert.equal(last[0], 'weblyrics:state');
  assert.deepEqual([last[1].open, last[1].site, last[1].search], [true, 'genius', true]);
});

const AMAZING = { headings: ['John Newton – Amazing Grace'], containers: ['<div>Amazing grace<br>How sweet the sound</div>'] };

test('Import waits for the text of a page that is still arriving, and never for its adverts', async () => {
  const { call, page, clock } = browser();
  call('go', 'https://genius.com/a');
  const contents = page();
  contents.isLoadingMainFrame = () => true;
  contents.answer = AMAZING;
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  contents.onPause = (n) => {
    assert.equal(contents.scripts.length, 0, 'half a page is not read');
    if (n === 3) contents.emit('dom-ready');
  };
  assert.equal((await call('read')).song.title, 'Amazing Grace');
  assert.equal(clock.time, 1200);
  // Its text is here, and it says it is loading still: read at once.
  await call('read');
  assert.equal(clock.time, 1200);
  // A frame inside the page, or a jump within it, is not another page.
  contents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  await call('read');
  assert.equal(clock.time, 1200);
});

test('Import gives up on a page whose text never comes, and looks again for words a page draws late', async () => {
  const { call, page, clock } = browser();
  call('go', 'https://genius.com/a');
  const contents = page();
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.deepEqual(await call('read'), { error: 'unread' });
  assert.ok(clock.time <= 15000);
  assert.equal(contents.scripts.length, 0);
  contents.emit('did-stop-loading');
  contents.onPause = () => { contents.answer = AMAZING; };
  assert.equal((await call('read')).song.title, 'Amazing Grace');
  assert.equal(contents.scripts.length, 2);
  assert.equal(contents.debugger.on, false, 'nothing stays attached to the page');
  // No song: said soon on a page that has loaded, and after a while on one that never finishes.
  contents.answer = null;
  contents.onPause = null;
  const looks = async () => { const from = contents.scripts.length; assert.deepEqual(await call('read'), { error: 'empty' }); return contents.scripts.length - from; };
  assert.equal(await looks(), 4);
  contents.isLoadingMainFrame = () => true;
  assert.equal(await looks(), 20);
});

test('a page that finishes loading while the window is minimised is in its place when the window comes back', () => {
  const { call, views, win } = browser();
  call('open');
  call('place', { x: 0, y: 100, width: 400, height: 300 }, true);
  win.minimized = true;
  call('go', 'https://genius.com/a', 'google');
  assert.notDeepEqual(views[0].bounds, { x: 0, y: 0, width: 0, height: 0 });
  win.minimized = false;
  win.emit('restore');
  assert.deepEqual(views[0].bounds, { x: 0, y: 125, width: 500, height: 375 });
  assert.equal(views[0].visible, true);
});

test('the view sits where the console puts it, inside the window, and hides when something covers it', () => {
  assert.deepEqual(viewBounds({ x: 10, y: 100, width: 400, height: 300 }, 1.25, [1000, 800]), { x: 13, y: 125, width: 500, height: 375 });
  assert.deepEqual(viewBounds({ x: -5, y: 700, width: 5000, height: NaN }, 1, [1000, 800]), { x: 0, y: 700, width: 1000, height: 0 });
  const { call, views } = browser();
  call('open');
  call('place', { x: 0, y: 100, width: 400, height: 300 }, true);
  assert.equal(views[0].visible, false, 'with no page open the console shows its own card');
  call('go', 'https://genius.com/x');
  assert.equal(views[0].visible, true);
  assert.deepEqual(views[0].bounds, { x: 0, y: 125, width: 500, height: 375 });
  call('place', { x: 0, y: 100, width: 400, height: 300 }, false);
  assert.equal(views[0].visible, false);
});

test("the page is read only on request, in a world its own scripts cannot reach, and by the browser's own address", async () => {
  const { call, page, clipboard } = browser();
  assert.deepEqual(await call('read'), { error: 'nopage' });
  call('go', 'https://genius.com/John-newton-amazing-grace-lyrics');
  assert.equal(page().scripts.length, 0, 'opening a page reads nothing');
  page().answer = { url: 'https://evil.test/', headings: ['John Newton – Amazing Grace'], containers: ['<div>[Verse 1]<br>Amazing grace<br>How sweet the sound</div>'] };
  const { song, url } = await call('read');
  assert.equal(url, 'https://genius.com/John-newton-amazing-grace-lyrics');
  assert.deepEqual([song.source, song.title, song.raw], ['genius', 'Amazing Grace', '[Verse 1]\nAmazing grace\nHow sweet the sound']);
  const [script] = page().scripts;
  assert.deepEqual([script.expression, script.contextId, script.returnByValue], [PAGE_READER, 7, true]);
  assert.ok(script.timeout > 0);
  assert.deepEqual(await call('copy'), { copied: 3 });
  assert.equal(clipboard.text, '[Verse 1]\nAmazing grace\nHow sweet the sound');

  page().answer = null;
  assert.deepEqual(await call('read'), { error: 'empty' });
  page().answer = new Error('gone');
  assert.deepEqual(await call('read'), { error: 'unread' });
  page().url = 'https://www.google.com/search?q=x';
  page().answer = { blocks: [{ text: 'a\nb\nc\nd\ne' }] };
  assert.deepEqual(await call('read'), { error: 'search' });
});

test('the reader is plain text that runs in a page, and copies only strings', () => {
  assert.equal(typeof PAGE_READER, 'string');
  const el = { textContent: 'Amazing Grace', innerText: 'a\nb\nc\nd', outerHTML: '<div>x</div>', closest: () => null, querySelectorAll: () => [], getAttribute: () => '{"x":1}', parentElement: null };
  const document = { title: 'Amazing Grace | Site', body: { innerText: 'Menu\nTuning: E A D G B EKey: G\nSpeed' }, querySelector: (q) => (q === 'h1' || q.includes('js-store') ? el : null), querySelectorAll: (q) => (q === 'pre' ? [el] : []) };
  const copied = vm.runInNewContext(PAGE_READER, { document, window: { getSelection: () => ({ toString: () => 'sel' }) } });
  assert.deepEqual(JSON.parse(JSON.stringify(copied)), { headings: ['Amazing Grace', 'Amazing Grace | Site'], artist: '', selection: 'sel', containers: [], store: '{"x":1}', pre: ['a\nb\nc\nd'], facts: 'Tuning: E A D G B EKey: G', blocks: [{ text: 'a\nb\nc\nd', links: 0, hint: true }] });
  // The release build compiles functions to bytecode, which cannot be sent to a page as text.
  const source = read('electron/web-lyrics.js');
  assert.match(source, /export const PAGE_READER = String\.raw`/);
  assert.doesNotMatch(source, /\.toString\(\)\s*\}\)\(/);
});

test('keys: the console keeps its F-keys while the page has the keyboard, and the browser its own', () => {
  const key = (key, extra = {}) => webPageKey({ type: 'keyDown', key, ...extra });
  assert.equal(key('F5'), 'reload');
  assert.equal(key('r', { control: true }), 'reload');
  assert.equal(key('ArrowLeft', { alt: true }), 'back');
  assert.equal(key('ArrowRight', { alt: true }), 'forward');
  assert.equal(key('L', { control: true }), 'address');
  assert.equal(key('F11'), 'app');
  assert.equal(key('a'), null);
  assert.equal(key('ArrowLeft'), null);
  assert.equal(webPageKey({ type: 'keyUp', key: 'F5' }), null);
  const { call, page, win, lyrics, keys } = browser();
  call('open');
  assert.deepEqual(keys, [page()], 'the Sanctuary Alert and Force Failover hotkeys are attached');
  const e = event();
  page().emit('before-input-event', e, { type: 'keyDown', key: 'F11' });
  assert.equal(e.prevented, true);
  assert.deepEqual(win.webContents.input, [{ type: 'keyDown', keyCode: 'F11', modifiers: [] }]);
  page().focus();
  assert.equal(lyrics.keyHolder(), page());
  win.webContents.focus();
  assert.equal(lyrics.keyHolder(), null);
});

test('closing it, or a reload of the console, destroys the page and forgets the session', () => {
  const { call, page, win, webSession, lyrics } = browser();
  call('go', 'https://genius.com/x');
  const first = page();
  assert.equal(lyrics.owns(first), true);
  assert.equal(lyrics.owns(new FakeContents({})), false);
  call('close');
  assert.equal(first.dead, true);
  assert.equal(win.children.length, 0);
  assert.equal(webSession.cleared, 1);
  assert.equal(lyrics.state().open, false);
  call('go', 'https://genius.com/y');
  const second = page();
  win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  assert.equal(second.dead, false, 'a route change inside the console is not a reload');
  win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(second.dead, true);
});

test('main.js gives this browser its own guard and every other page the app-only one', () => {
  const main = read('electron/main.js');
  assert.match(main, /if \(webLyrics\?\.owns\(contents\)\) \{\n\s+webLyrics\.guard\(contents\);\n\s+return;\n\s+\}\n\s+lockDownContents\(contents, \{ isAllowed: \(url\) => isOwnPage\(url,/);
  const bridge = read('electron/preload.cjs');
  assert.match(bridge, /webLyrics: \{/);
  assert.doesNotMatch(read('electron/web-lyrics.js'), /preload:|executeJavaScript\(/);
});

test('the page is placed again on every change of the window, and is never given a place without room', async () => {
  for (const name of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore', 'moved']) assert.ok(PLACE_EVENTS.includes(name), name);
  const { lyrics, call, win, views } = browser();
  await call('open');
  await call('go', 'https://example.org/song');
  call('place', { x: 0, y: 100, width: 800, height: 600 }, true);
  const view = views.at(-1);
  assert.equal(view.visible, true);
  const whole = view.bounds;

  for (const name of PLACE_EVENTS) {
    view.bounds = null;
    win.emit(name);
    assert.deepEqual(view.bounds, whole, name);
  }
  view.bounds = null;
  lyrics.refit();
  assert.deepEqual(view.bounds, whole, 'and when a display changes its scaling');

  // Minimised, the window reports no size: the page keeps the place it had.
  win.minimized = true;
  win.emit('resize');
  assert.deepEqual(view.bounds, whole);
  win.minimized = false;
  win.emit('restore');
  assert.equal(view.visible, true);
  call('place', { x: 0, y: 100, width: 0, height: 0 }, true);
  assert.deepEqual(view.bounds, whole);
  assert.equal(view.visible, false);
});
