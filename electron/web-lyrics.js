// Find Lyrics: the web browser inside the app, for finding a song's words and chords. A web page is untrusted, so it lives in a place of its
// own: a WebContentsView with a sandboxed renderer, no preload and no bridge, in a session that is kept in memory only and shares nothing with
// the app. It can open public http and https pages and nothing else: no file, no custom protocol, no address on this computer or the church's
// network, no pop-up window, no download, no permission, no sound.
//
// The page never calls the app. When the operator presses Import, the main process runs PAGE_READER in the page, in a JavaScript world the
// page's own scripts cannot reach, and gets back plain text, which shared/lyrics-extract.js reads as a song. The words are saved only on this
// computer, by the song library's own save, when the operator presses Save.
//
// No Electron import here: main.js passes in what it needs, so the rules are tested under plain Node (electron/web-lyrics.test.mjs).
import { songFromPage } from '../shared/lyrics-extract.js';
import { stripChords } from '../shared/chords.js';
import { sectionHeader } from '../shared/lyrics-parser.js';
import { addressToUrl, isLocalHost, isSearchPage, isWebUrl, siteOf } from '../shared/web-address.js';

/** No `persist:` in front: the session is in memory, and gone when the app closes. */
export const WEB_LYRICS_PARTITION = 'find-lyrics';
export const WEB_LYRICS_STATE_CHANNEL = 'weblyrics:state';

export const WEB_LYRICS_PREFERENCES = Object.freeze({
  partition: WEB_LYRICS_PARTITION,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  experimentalFeatures: false,
  webviewTag: false,
  navigateOnDragDrop: false,
  // A page's alert() would be a native box over the console, in the middle of a Mass.
  disableDialogs: true,
  spellcheck: false,
  autoplayPolicy: 'document-user-activation-required',
});

/** The name of the JavaScript world PAGE_READER runs in: apart from the page's own, whose scripts cannot reach into it. */
const READER_WORLD = 'find-lyrics-reader';
const READ_TIMEOUT_MS = 8000;
/** How long Import waits for the text of a page that is still arriving. */
const ARRIVE_WAIT_MS = 12000;
/**
 * How often it checks, and how many times it looks for a song. Ultimate Guitar draws its chart with a script after its page has arrived, so
 * a page that is still loading is looked at for longer than one that has finished.
 */
const CHECK_MS = 400;
const LOOKS = 4;
const LOOKS_LOADING = 20;

/**
 * Copies the text of the page: its headings, the operator's selection, and the blocks that may hold the lyrics. It changes nothing on the
 * page and decides nothing. A string, not a function: the release build compiles functions to bytecode, which has no source to send.
 */
export const PAGE_READER = String.raw`(() => {
  const CAP = 60000;
  const cut = (value, max) => String(value == null ? '' : value).slice(0, max || CAP);
  const all = (query, max) => Array.from(document.querySelectorAll(query)).slice(0, max);
  const meta = (name) => {
    const el = document.querySelector('meta[property="' + name + '"], meta[name="' + name + '"]');
    return el ? cut(el.getAttribute('content'), 300) : '';
  };
  const h1 = document.querySelector('h1');
  const headings = [h1 ? cut(h1.textContent, 300) : '', meta('og:title'), cut(document.title, 300)];
  const genius = all('[data-lyrics-container="true"]', 40);
  if (genius.length) headings.unshift(meta('og:title'));
  const artist = genius.length ? document.querySelector('a[href*="genius.com/artists/"]') : null;
  const store = document.querySelector('.js-store[data-content]');
  const facts = ((document.body && document.body.innerText) || '').split('\n').find((line) => /(?:Key|Capo):/.test(line));
  const selection = window.getSelection();
  const blocks = [];
  const seen = new Set();
  const add = (el, hint) => {
    if (blocks.length >= 60 || seen.has(el) || el.closest('nav, header, footer, aside, form, [role="navigation"]')) return;
    seen.add(el);
    const text = cut(el.innerText);
    if (text.split('\n').length < 4) return;
    blocks.push({ text, links: el.querySelectorAll('a').length, hint });
  };
  all('[class*="lyric" i], [id*="lyric" i], [class*="letra" i], [class*="chord" i], [id*="chord" i], [itemprop="text"]', 40).forEach((el) => add(el, true));
  all('pre', 10).forEach((el) => add(el, true));
  all('br', 3000).forEach((br) => br.parentElement && br.parentElement.querySelectorAll(':scope > br').length >= 3 && add(br.parentElement, false));
  all('article, main, [role="main"]', 6).forEach((el) => add(el, false));
  all('p', 2000).forEach((p) => p.parentElement && p.parentElement.querySelectorAll(':scope > p').length >= 2 && add(p.parentElement, false));
  return {
    headings: headings.filter(Boolean),
    artist: artist ? cut(artist.textContent, 200) : '',
    selection: selection ? cut(selection.toString()) : '',
    containers: genius.map((el) => cut(el.outerHTML, 300000)),
    store: store ? cut(store.getAttribute('data-content'), 3000000) : '',
    pre: all('pre', 10).map((el) => cut(el.innerText)),
    facts: cut(facts, 200),
    blocks,
  };
})()`;

/** The browser's name without the app's and Electron's own parts, so a web site is not told what program this is. */
export const plainUserAgent = (userAgent) =>
  String(userAgent ?? '')
    .replace(/\s(?!Mozilla\/|AppleWebKit\/|Chrome\/|Safari\/|Version\/)[A-Za-z][\w.-]*\/[\w.-]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

/**
 * Whether the session may fetch `url`. A page of its own must be a public http or https address. What a page loads into itself may also be
 * data and blobs it made; nothing may reach a file, the app's own protocols, or this computer's and the church network's addresses.
 */
export function mayRequest(url, resourceType) {
  let target;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  if (resourceType !== 'mainFrame' && (target.protocol === 'data:' || target.protocol === 'blob:')) return true;
  if (target.protocol === 'ws:' || target.protocol === 'wss:') return !isLocalHost(target.hostname);
  return isWebUrl(url);
}

/** Closes every door of the browser's session. Called once, when Find Lyrics is first opened. */
export function restrictWebSession(session) {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler?.(() => false);
  session.on('will-download', (event) => event.preventDefault());
  session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !mayRequest(details.url, details.resourceType) }));
  session.setUserAgent(plainUserAgent(session.getUserAgent()));
}

const siteName = (url) => {
  try {
    return new URL(url).hostname.split('.').slice(-2).join('.');
  } catch {
    return '';
  }
};

/** What a page may do with a link that asks for a new window: open it here (a result, or a page of the same site), or nothing. */
export function newWindowTarget({ url, disposition }, currentUrl) {
  if (!isWebUrl(url) || (disposition !== 'foreground-tab' && disposition !== 'background-tab')) return null;
  return isSearchPage(currentUrl) || siteName(url) === siteName(currentUrl) ? url : null;
}

/** Holds one web page to the rules. `onBlocked(url)` is told of a page it was not allowed to open. */
export function guardWebPage(contents, { onBlocked = () => {} } = {}) {
  contents.setWindowOpenHandler((details) => {
    const url = newWindowTarget(details, contents.getURL());
    // After this handler returns: a page is not loaded from inside its own request for a window.
    if (url) setImmediate(() => !contents.isDestroyed() && contents.loadURL(url).catch(() => undefined));
    return { action: 'deny' };
  });
  const check = (event, url) => {
    const target = event.url ?? url;
    if (isWebUrl(target)) return;
    // A frame inside the page may be empty or made by the page itself.
    if (event.isMainFrame === false && /^(?:about:(?:blank|srcdoc)|data:|blob:)/i.test(target)) return;
    event.preventDefault();
    if (event.isMainFrame !== false) onBlocked(String(target));
  };
  contents.on('will-navigate', check);
  contents.on('will-frame-navigate', check);
  contents.on('will-redirect', check);
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setAudioMuted(true);
}

/** The view's place in the window, from the page's own measure of it (CSS pixels), kept inside the window. */
export function viewBounds(rect, zoom, [width, height]) {
  const n = (value) => (Number.isFinite(Number(value)) ? Math.round(Number(value) * zoom) : 0);
  const x = Math.max(0, Math.min(n(rect?.x), width));
  const y = Math.max(0, Math.min(n(rect?.y), height));
  return { x, y, width: Math.max(0, Math.min(n(rect?.width), width - x)), height: Math.max(0, Math.min(n(rect?.height), height - y)) };
}

/** What one key pressed in the web page does instead of going to the page: 'reload', 'back', 'forward', 'address', 'app' (the console), or null. */
export function webPageKey(input) {
  if (!input || input.type !== 'keyDown') return null;
  const key = String(input.key ?? '');
  const ctrl = input.control || input.meta;
  if (key === 'F5' || (ctrl && !input.shift && !input.alt && key.toLowerCase() === 'r')) return 'reload';
  if (input.alt && !ctrl && key === 'ArrowLeft') return 'back';
  if (input.alt && !ctrl && key === 'ArrowRight') return 'forward';
  if ((ctrl && !input.shift && !input.alt && key.toLowerCase() === 'l') || key === 'F6') return 'address';
  // The console's own keys (F-keys, such as the projector's) work while the web page has the keyboard.
  return /^F(?:[1-4]|[7-9]|1[0-2])$/.test(key) ? 'app' : null;
}

/** What can change the size or scale of the console's window. The page is put in its place again after each. */
export const PLACE_EVENTS = Object.freeze(['restore', 'resize', 'show', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'moved']);

const CLOSED = Object.freeze({ open: false, url: '', title: '', site: 'page', search: false, loading: false, canGoBack: false, canGoForward: false, error: null });

/**
 * The browser itself: one view, over the console's window, made when Find Lyrics opens and destroyed when it closes. `operator()` is the
 * console's window. `attachKeys(contents)` adds the app-wide hotkeys (Sanctuary Alert, Force Failover) to the page.
 */
export function createWebLyrics({ WebContentsView, session, ipcMain, clipboard, operator, attachKeys = () => {}, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), log = console }) {
  let view = null;
  let webSession = null;
  let watched = null;
  let error = null;
  let reading = false;
  let shown = true;
  let rect = null;
  /** True from the moment another page is asked for until all of its text is here. */
  let arriving = false;
  /** True while the web page, not the console, is what the operator last clicked in. */
  let pageHasKeys = false;
  const guarded = new WeakSet();

  const contentsOf = () => (view && !view.webContents.isDestroyed() ? view.webContents : null);
  const history = (contents) => contents.navigationHistory ?? contents;

  const state = () => {
    const contents = contentsOf();
    if (!contents) return CLOSED;
    const url = isWebUrl(contents.getURL()) ? contents.getURL() : '';
    return {
      open: true,
      url,
      title: url ? contents.getTitle() : '',
      site: siteOf(url),
      search: url !== '' && isSearchPage(url),
      loading: contents.isLoadingMainFrame(),
      canGoBack: history(contents).canGoBack(),
      canGoForward: history(contents).canGoForward(),
      error,
    };
  };
  const tell = (extra = {}) => {
    const win = operator();
    if (win && !win.isDestroyed()) win.webContents.send(WEB_LYRICS_STATE_CHANNEL, { ...state(), ...extra });
  };

  const place = () => {
    const win = operator();
    // A minimised window has no size. The page is placed when the window comes back, or it would come back with no size of its own.
    if (!view || !win || win.isDestroyed() || win.isMinimized()) return;
    // Nothing to show until a page is open: the console draws its own empty card there.
    const bounds = rect && viewBounds(rect, win.webContents.getZoomFactor(), win.getContentSize());
    // A place with no room in it (a window in the middle of being minimised or restored) is not one: the page would come back with no size.
    const visible = shown && bounds !== null && bounds.width > 0 && bounds.height > 0 && state().url !== '' && !error;
    if (visible) view.setBounds(bounds);
    view.setVisible(visible);
    if (!visible && pageHasKeys) focusApp();
  };

  const focusApp = () => {
    pageHasKeys = false;
    const win = operator();
    if (win && !win.isDestroyed()) win.webContents.focus();
  };

  const guard = (contents) => {
    if (guarded.has(contents)) return;
    guarded.add(contents);
    guardWebPage(contents, {
      onBlocked: (url) => {
        log.warn?.(`[find-lyrics] A page was not opened: ${url.slice(0, 80)}`);
        tell({ blocked: true });
      },
    });
  };

  const close = () => {
    const old = view;
    view = null;
    error = null;
    rect = null;
    shown = true;
    arriving = false;
    pageHasKeys = false;
    if (!old) return;
    const win = operator();
    if (win && !win.isDestroyed()) win.contentView.removeChildView(old);
    if (!old.webContents.isDestroyed()) old.webContents.close();
    // The next search starts clean: no cookies, no history, nothing cached.
    void Promise.all([webSession.clearStorageData(), webSession.clearCache()]).catch(() => undefined);
    tell();
  };

  const load = (url) => {
    const contents = contentsOf();
    if (!contents || !isWebUrl(url)) return;
    error = null;
    contents.loadURL(url).catch(() => undefined);
  };

  const run = (action) => {
    const contents = contentsOf();
    if (!contents) return;
    if (action === 'back' && history(contents).canGoBack()) history(contents).goBack();
    else if (action === 'forward' && history(contents).canGoForward()) history(contents).goForward();
    else if (action === 'stop') contents.stop();
    else if (action === 'reload' && state().url) {
      error = null;
      contents.reload();
    }
  };

  const open = () => {
    const win = operator();
    if (!win || win.isDestroyed()) return CLOSED;
    if (!webSession) {
      webSession = session.fromPartition(WEB_LYRICS_PARTITION);
      restrictWebSession(webSession);
    }
    if (watched !== win.webContents) {
      watched = win.webContents;
      // The console reloaded or crashed: the page that placed the view is gone, so the view goes too.
      watched.on('did-start-navigation', (event, _url, inPlace, mainFrame) => {
        if ((event.isMainFrame ?? mainFrame) && !(event.isSameDocument ?? inPlace)) close();
      });
      watched.on('render-process-gone', close);
      watched.on('focus', () => {
        pageHasKeys = false;
      });
      for (const name of PLACE_EVENTS) win.on(name, place);
      win.on('closed', () => {
        const contents = contentsOf();
        view = null;
        contents?.close();
      });
    }
    if (contentsOf()) return state();
    view = new WebContentsView({ webPreferences: { ...WEB_LYRICS_PREFERENCES } });
    const contents = view.webContents;
    guard(contents);
    view.setBackgroundColor('#ffffff');
    view.setVisible(false);
    win.contentView.addChildView(view);
    attachKeys(contents);
    contents.on('before-input-event', (event, input) => {
      const action = webPageKey(input);
      if (!action) return;
      event.preventDefault();
      if (action === 'app') win.webContents.sendInputEvent({ type: 'keyDown', keyCode: input.key, modifiers: [...(input.control ? ['control'] : []), ...(input.shift ? ['shift'] : []), ...(input.alt ? ['alt'] : [])] });
      else if (action === 'address') {
        focusApp();
        tell({ focusAddress: true });
      } else run(action);
    });
    contents.on('focus', () => {
      pageHasKeys = true;
    });
    const update = () => {
      if (contents !== contentsOf()) return;
      place();
      tell();
    };
    for (const name of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated']) contents.on(name, update);
    contents.on('did-start-navigation', (event) => {
      if (!event.isMainFrame || event.isSameDocument) return;
      error = null;
      arriving = true;
    });
    // The second is for an address that turned out not to be a page (a download): the page already here stays.
    for (const name of ['dom-ready', 'did-stop-loading']) {
      contents.on(name, () => {
        arriving = false;
      });
    }
    contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
      // -3 is a load the operator or the page itself replaced with another.
      if (!isMainFrame || code === -3) return;
      error = code === -106 || code === -105 ? 'offline' : code === -20 ? 'blocked' : 'failed';
      update();
    });
    contents.on('render-process-gone', (_event, details) => {
      if (details?.reason === 'clean-exit') return;
      error = 'crashed';
      update();
    });
    return state();
  };

  /** Waits for the text of a page that is still arriving. False when it does not come. Adverts and pictures are not waited for. */
  const arrive = async (contents) => {
    for (let waited = 0; arriving && contents === contentsOf(); waited += CHECK_MS) {
      if (waited >= ARRIVE_WAIT_MS) return false;
      await pause(CHECK_MS);
    }
    return contents === contentsOf();
  };

  /**
   * Runs PAGE_READER in the page and returns what it copied, with the page's address as the browser has it. Over the DevTools protocol, because
   * executeJavaScript waits until everything on the page has loaded, and a lyrics site with one stuck advert never gets there.
   */
  const copyText = async (contents) => {
    const tool = contents.debugger;
    const attached = tool.isAttached();
    if (!attached) tool.attach('1.3');
    try {
      const { frameTree } = await tool.sendCommand('Page.getFrameTree');
      const { executionContextId } = await tool.sendCommand('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: READER_WORLD });
      const { result, exceptionDetails } = await tool.sendCommand('Runtime.evaluate', { expression: PAGE_READER, contextId: executionContextId, returnByValue: true, timeout: READ_TIMEOUT_MS });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return { copied: result.value, url: frameTree.frame.url };
    } finally {
      if (!attached && !contents.isDestroyed() && tool.isAttached()) tool.detach();
    }
  };

  /** Reads the page as it is now. */
  const look = async (contents) => {
    let timer;
    try {
      const { copied, url } = await Promise.race([
        copyText(contents),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('The page took too long.')), READ_TIMEOUT_MS + 1000);
        }),
      ]);
      const selected = typeof copied?.selection === 'string' && copied.selection.trim().split('\n').length >= 2;
      if (isSearchPage(url) && !selected) return { error: 'search' };
      // The address is the browser's own, never what the page says it is.
      const song = songFromPage({ ...copied, url });
      return song ? { song, url } : { error: 'empty' };
    } catch (err) {
      log.warn?.(`[find-lyrics] The page could not be read: ${err?.message ?? err}`);
      return { error: 'unread' };
    } finally {
      clearTimeout(timer);
    }
  };

  /** The song on the page, or why there is none. Runs only when the operator asks, and waits for a page that is still loading. */
  const read = async () => {
    const contents = contentsOf();
    if (!contents || !state().url || error) return { error: 'nopage' };
    if (reading) return { error: 'busy' };
    reading = true;
    try {
      if (!(await arrive(contents))) return { error: 'unread' };
      for (let n = 1; ; n += 1) {
        const found = await look(contents);
        if (found.error !== 'empty' || n >= (contents.isLoadingMainFrame() ? LOOKS_LOADING : LOOKS)) return found;
        await pause(CHECK_MS);
        if (contents !== contentsOf() || error) return { error: 'nopage' };
      }
    } finally {
      reading = false;
    }
  };

  /** The words on the page, with their sections and without chords, on the clipboard. */
  const copy = async () => {
    const found = await read();
    if (!found.song) return found;
    const words = found.song.raw.split('\n').map((line) => (sectionHeader(line)?.kind ? line : stripChords(line))).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    clipboard.writeText(words);
    return { copied: words.split('\n').length };
  };

  /** Only the console's own page may use the browser: not a web page, not a frame, not another window of the app. */
  const fromOperator = (event) => {
    const win = operator();
    return Boolean(win && !win.isDestroyed() && event.sender === win.webContents && (!event.senderFrame || event.senderFrame.parent === null));
  };
  const handle = (name, fn) =>
    ipcMain.handle(`weblyrics:${name}`, (event, ...args) => {
      if (!fromOperator(event)) throw new Error('Find Lyrics is only used from the control window.');
      return fn(...args);
    });

  handle('open', () => open());
  handle('close', () => close());
  handle('go', (text, source) => {
    const target = addressToUrl(text, source);
    if (target.error) return { error: target.error };
    open();
    load(target.url);
    return { url: target.url };
  });
  handle('run', (action) => run(action));
  handle('place', (next, visible) => {
    rect = next && typeof next === 'object' ? next : null;
    shown = visible !== false;
    place();
  });
  handle('focus', (where) => {
    const contents = contentsOf();
    if (where === 'page' && contents && state().url) contents.focus();
    else focusApp();
  });
  handle('read', () => read());
  handle('copy', () => copy());

  return {
    close,
    guard,
    state,
    /** Puts the page in its place again: the screen it is on changed its size or scaling. */
    refit: place,
    /** Whether a page belongs to Find Lyrics, so the app's own lock-down (which allows only the app's page) is not the one put on it. */
    owns: (contents) => webSession !== null && contents.session === webSession,
    /** The web page, while it is the one with the keyboard; the console's window gives the keyboard back to it. */
    keyHolder: () => (pageHasKeys ? contentsOf() : null),
  };
}
