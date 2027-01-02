import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REMOTE_VIEW_PORTS, snapshotForRole } from '../shared/remote-view.js';
import { MIME_BY_EXT, rangeResponse } from './media-range.js';
import { hostAllowed, isPrivateAddress, musicianKeyOf, sendStream } from './lan-guard.js';

/** Live pages one address may hold open. The device limit counts addresses, so without this one phone could open any number of connections. */
const MAX_PAGES_PER_DEVICE = 8;
/** Wrong PIN entries allowed before the unlock pauses. A PIN has few digits, so this stops guessing. */
const PIN_TRIES = 5;
const PIN_PAUSE_MS = 60_000;
/** Keeps idle connections alive and drops the ones phones left without closing. */
const HEARTBEAT_MS = 15_000;
/** A PIN or a control request is a few bytes. Anything bigger is dropped without reading the rest. */
const MAX_BODY = 1024;
/** A user agent is kept for the operator's device list only, and cut to this length. */
const MAX_USER_AGENT = 200;
/** The WiFi name lookup runs a system command. It is given this long, then the network is shown without a name. */
const SSID_TIMEOUT_MS = 2000;

// Private network ranges only. A public address must never be served, so the page cannot leave the local network.
const PRIVATE_IPV4 = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./];
// Adapters that are not the WiFi or wired network a phone can reach: virtual switches, VPNs, and containers.
const VIRTUAL_ADAPTER = /virtual|vethernet|vmware|virtualbox|hyper-v|docker|wsl|loopback|bluetooth/i;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Everything comes from this laptop. No outside scripts, styles, fonts, or connections.
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'",
};

/** The file types the built TV page and its assets are served as. */
const TV_TYPE_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
};

/**
 * The helper page for a TV address typed on the control port. Plain HTML, styled from the laptop's own stylesheet, with no outside assets, so
 * it loads with no internet. The address and port are escaped as they are written in.
 */
export function guidancePage(url, port) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TV Display</title>
<link rel="stylesheet" href="/remote/guide.css">
</head>
<body>
<main>
<h1>Looking for the TV Display?</h1>
<p>Please open the TV View on Port ${esc(port)}:</p>
<p class="address"><code>${esc(url)}</code></p>
<a class="button" href="${esc(url)}">Open the TV View</a>
</main>
</body>
</html>
`;
}

/** The page each viewer opens at its address, and the only files each viewer's folder may serve. */
const ROLE_PAGE = { primary: 'index.html', secondary: 'viewer.html' };
const ROLE_FILES = {
  primary: ['index.html', 'common.js', 'remote.js', 'remote.css', 'guide.css'],
  secondary: ['viewer.html', 'common.js', 'viewer.js', 'remote.css'],
};

// Names a WiFi adapter goes by on Windows (Wi-Fi, WLAN), Linux (wlan0, wlp3s0) and macOS (en0 is WiFi on a laptop, so macOS falls to "other").
const WIFI_ADAPTER = /wi-?fi|wlan|wireless|airport|^wl[a-z0-9]/i;
const ADAPTER_RANK = { wifi: 0, wired: 1, other: 2, virtual: 3 };

/** What kind of adapter `name` is: `wifi`, `wired`, `virtual` (switches, VPNs, containers) or `other`. */
export function adapterKind(name) {
  const n = String(name ?? '');
  if (VIRTUAL_ADAPTER.test(n)) return 'virtual';
  if (WIFI_ADAPTER.test(n)) return 'wifi';
  if (WIRED_ADAPTER.test(n)) return 'wired';
  return 'other';
}

/**
 * Every active private IPv4 adapter, best first: WiFi, then cable, then the rest, with virtual adapters (Hyper-V, WSL, VirtualBox, VPNs) last.
 * Within a kind a 192.168 address goes first. Public addresses are never listed, so a viewer is never served outside the local network.
 */
export function listAdapters(entries) {
  return entries
    .filter((e) => e.family === 'IPv4' && !e.internal && PRIVATE_IPV4.some((range) => range.test(e.address)))
    .map((e) => ({ name: String(e.name ?? ''), address: e.address, kind: adapterKind(e.name) }))
    .sort((a, b) => ADAPTER_RANK[a.kind] - ADAPTER_RANK[b.kind] || Number(b.address.startsWith('192.168.')) - Number(a.address.startsWith('192.168.')));
}

/**
 * The address phones on this network use. `entries` are the interfaces as Node lists them. `preferred` is the adapter name the operator chose:
 * it wins while that adapter is up (even a virtual one, since the operator chose it), else the best adapter that is not virtual.
 * Null when there is none, which means no WiFi or local network.
 */
export function pickLocalAddress(entries, preferred = null) {
  const all = listAdapters(entries);
  const chosen = preferred ? all.find((a) => a.name === preferred) : null;
  return (chosen ?? all.find((a) => a.kind !== 'virtual'))?.address ?? null;
}

const interfaceEntries = () => Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (list ?? []).map((info) => ({ name, ...info })));

export function localNetworkAddress(preferred = null) {
  return pickLocalAddress(interfaceEntries(), preferred);
}

/** The adapters up right now, for the settings dropdown. */
export function networkAdapters() {
  return listAdapters(interfaceEntries());
}

/** The name of the adapter that has `address`, for example "Wi-Fi", "Ethernet" or "en0". Null when no adapter has it. */
export function adapterFor(entries, address) {
  return entries.find((e) => e.address === address)?.name ?? null;
}

// Adapter names a cable connection goes by. Such an adapter has no WiFi name.
const WIRED_ADAPTER = /ethernet|^eth\d|^enp|^eno|^ens|local area connection/i;

/**
 * The WiFi adapters in the output of `netsh wlan show interfaces` (Windows), as `{ name, ssid }`. The SSID is null when an adapter is not
 * connected. The "BSSID" line is a different value and is skipped.
 */
export function parseNetshInterfaces(text) {
  const adapters = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = /^\s*([^:]+?)\s*:\s?(.*)$/.exec(line);
    if (!match) continue;
    const [, key, value] = match;
    if (/^name$/i.test(key)) adapters.push({ name: value.trim(), ssid: null });
    else if (/^ssid$/i.test(key) && adapters.length) adapters[adapters.length - 1].ssid = value.trim() || null;
  }
  return adapters;
}

/** The WiFi name in the output of `networksetup -getairportnetwork <device>` (macOS). Null when not on WiFi. */
export function parseAirportNetwork(text) {
  const match = /^Current Wi-Fi Network:[ \t]*(.+)$/m.exec(String(text ?? ''));
  return match ? match[1].trim() || null : null;
}

/** Runs a system command and resolves with what it printed, or null when it failed or took too long. */
function run(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: SSID_TIMEOUT_MS, windowsHide: true }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}

/** The WiFi name `adapter` is connected to, read from the system. Null when it is not WiFi or the name cannot be read. */
export async function wifiName(adapter, platform = process.platform, exec = run) {
  if (!adapter || WIRED_ADAPTER.test(adapter)) return null;
  if (platform === 'win32') {
    const adapters = parseNetshInterfaces(await exec('netsh', ['wlan', 'show', 'interfaces']));
    return adapters.find((a) => a.name === adapter)?.ssid ?? null;
  }
  if (platform === 'darwin') return parseAirportNetwork(await exec('networksetup', ['-getairportnetwork', adapter]));
  if (platform === 'linux') return (await exec('iwgetid', ['-r', adapter]))?.trim() || null;
  return null;
}

/**
 * The network phones join to reach `address`: `wifi` with its name, the Windows laptop `hotspot` (its 192.168.137.x range), a `wired` or
 * unnamed local network, or `none` when there is no address.
 */
export async function networkInfo(address, { entries = interfaceEntries(), platform = process.platform, exec = run } = {}) {
  if (!address) return { kind: 'none', ssid: null, ip: null };
  if (address.startsWith('192.168.137.')) return { kind: 'hotspot', ssid: null, ip: address };
  const ssid = await wifiName(adapterFor(entries, address), platform, exec);
  return { kind: ssid ? 'wifi' : 'wired', ssid, ip: address };
}

/** True for the browsers a Smart TV or casting stick reports: Tizen, webOS, Android TV, Fire TV, Chromecast and the like. */
export function isSmartTvAgent(userAgent = '') {
  return /smart-?tv|tizen|web0s|webos|hbbtv|netcast|crkey|googletv|android tv|bravia|viera|roku|appletv/i.test(userAgent) || /\bAFT[A-Z0-9]+\b/.test(userAgent);
}

/** A short name for the phone, from its browser's user agent. It is shown in the activity list only. */
export function deviceLabel(userAgent = '') {
  if (isSmartTvAgent(userAgent)) return 'Smart TV';
  if (/iPad/.test(userAgent)) return 'iPad';
  if (/iPhone/.test(userAgent)) return 'iPhone';
  if (/Android/.test(userAgent)) return 'Android';
  if (/Windows/.test(userAgent)) return 'Windows';
  if (/Macintosh/.test(userAgent)) return 'Mac';
  if (/Linux/.test(userAgent)) return 'Linux';
  return 'Browser';
}

/**
 * Serves one phone page for Remote view, on one port. `role` is fixed when the server is made: `primary` also accepts
 * control requests, and `secondary` never does. The role is checked here on the server, so a crafted request to the
 * Secondary port is refused whatever the page sends. `/api/remote/stream` sends the live screen as the laptop changes it.
 * When a PIN is set, every route needs an unlocked session, and each viewer has its own session cookie. `isMusicianCode` knows the access code of
 * the read-only Musicians View: a request that carries it is refused here, whatever it asks for.
 */
export function createRemoteViewServer({ distDir, role = 'primary', isExpired = () => false, canConnect = () => true, onControl = () => ({ ok: false, status: 409, error: 'Control is not set up.' }), mediaFile = () => null, slideFile = () => null, tvPort = () => REMOTE_VIEW_PORTS.secondary, isMusicianCode = () => false }) {
  let server = null;
  let bound = null;
  let starting = null;
  let pin = null;
  let latest = null;
  let lastScreen = null;
  let heartbeat = null;
  const streams = new Set();
  // Unlocked sessions: the cookie token, and the address it was given to, so a disconnected phone's session can be ended.
  const sessions = new Map();
  // Addresses the operator disconnected. They are refused until the page restarts.
  const blocked = new Set();
  const cookieName = `apccmma_remote_${role}`;
  let misses = 0;
  let pausedUntil = 0;

  const pinRequired = () => pin !== null;
  const clientIp = (req) => (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');

  function sessionToken(req) {
    const match = new RegExp(`(?:^|;\\s*)${cookieName}=([0-9a-f]{48})`).exec(req.headers.cookie ?? '');
    return match ? match[1] : null;
  }

  const unlocked = (req) => !pinRequired() || sessions.has(sessionToken(req));

  function pinMatches(given) {
    const a = Buffer.from(given);
    const b = Buffer.from(pin);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function sendJson(res, status, body, headers = {}) {
    res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  }

  /** Reads a small JSON body. Calls `done` with the parsed value, or with null when it is not valid JSON. */
  function readJson(req, res, done) {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', () => {
      let parsed = null;
      try {
        parsed = JSON.parse(body);
      } catch {
        // Not JSON: `done` is told so with null.
      }
      done(parsed);
    });
  }

  function unlock(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false }, { Allow: 'POST' });
    readJson(req, res, (parsed) => {
      if (parsed === null) return sendJson(res, 400, { ok: false, error: 'The request was not understood.' });
      if (!pinRequired()) return sendJson(res, 200, { ok: true });
      if (Date.now() < pausedUntil) {
        const seconds = Math.ceil((pausedUntil - Date.now()) / 1000);
        return sendJson(res, 429, { ok: false, error: `Too many wrong PINs. Wait ${seconds} seconds and try again.` });
      }
      if (typeof parsed.pin === 'string' && pinMatches(parsed.pin)) {
        misses = 0;
        const token = crypto.randomBytes(24).toString('hex');
        sessions.set(token, clientIp(req));
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict` });
      }
      misses += 1;
      if (misses >= PIN_TRIES) {
        misses = 0;
        pausedUntil = Date.now() + PIN_PAUSE_MS;
      }
      return sendJson(res, 401, { ok: false, error: 'That PIN is not right.' });
    });
  }

  function stream(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false }, { Allow: 'GET' });
    if (!unlocked(req)) return sendJson(res, 401, { ok: false, error: 'Enter the PIN first.' });
    if (!canConnect()) return sendJson(res, 503, { ok: false, error: 'This page is full. Close some phones and try again.' });
    const openHere = [...streams].filter((s) => s.ip === clientIp(req)).length;
    if (openHere >= MAX_PAGES_PER_DEVICE) return sendJson(res, 503, { ok: false, error: 'This phone has too many pages open. Close some and try again.' });
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    // The headers go out now, so the phone is connected at once even while the screen has nothing new to send.
    res.flushHeaders();
    const userAgent = String(req.headers['user-agent'] ?? '').slice(0, MAX_USER_AGENT);
    const entry = { res, ip: clientIp(req), userAgent, since: Date.now() };
    streams.add(entry);
    if (latest) res.write(`data: ${JSON.stringify(snapshotForRole(latest, role))}\n\n`);
    req.on('close', () => streams.delete(entry));
  }

  /** A control request from the Primary viewer. The Secondary viewer's port never reaches the handler. */
  function control(req, res) {
    if (role !== 'primary') return sendJson(res, 403, { ok: false, error: 'This page is read-only.' });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false }, { Allow: 'POST' });
    if (!unlocked(req)) return sendJson(res, 401, { ok: false, error: 'Enter the PIN first.' });
    // Only a JSON body is accepted. A plain web form from another site cannot send one, so it cannot reach this.
    if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
      return sendJson(res, 415, { ok: false, error: 'The request was not understood.' });
    }
    readJson(req, res, async (parsed) => {
      if (parsed === null) return sendJson(res, 400, { ok: false, error: 'The request was not understood.' });
      const device = { ip: clientIp(req), label: deviceLabel(req.headers['user-agent']) };
      let result;
      try {
        result = await onControl(parsed, device);
      } catch (err) {
        console.warn(`[remote view] control failed: ${err.message}`);
        return sendJson(res, 500, { ok: false, error: 'The change could not be made.' });
      }
      if (!result.ok) return sendJson(res, result.status ?? 409, { ok: false, error: result.error });
      return sendJson(res, 200, { ok: true });
    });
  }

  /**
   * A library picture or video for the TV screen, on the Secondary port only, behind the PIN. Only a library id is accepted, never a path, so
   * the request cannot reach any file except the ones in the Media Library. Byte ranges are answered, so a video can seek and loop.
   */
  function media(req, res, pathname, { prefix = '/api/remote/media/', lookup = mediaFile, secondaryOnly = true } = {}) {
    if (secondaryOnly && role !== 'secondary') return sendJson(res, 404, { ok: false, error: 'Not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false }, { Allow: 'GET, HEAD' });
    if (!unlocked(req)) return sendJson(res, 401, { ok: false, error: 'Enter the PIN first.' });
    let id;
    try {
      id = decodeURIComponent(pathname.slice(prefix.length));
    } catch {
      return sendJson(res, 400, { ok: false, error: 'The request was not understood.' });
    }
    if (!/^\d{1,12}$/.test(id)) return sendJson(res, 404, { ok: false, error: 'Not found' });
    const file = lookup(id);
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return sendJson(res, 404, { ok: false, error: 'Not found' });
    const type = MIME_BY_EXT[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    const headers = { ...SECURITY_HEADERS, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
    if (req.headers.range) {
      const part = rangeResponse(file, req.headers.range);
      part.headers.delete('Access-Control-Allow-Origin');
      res.writeHead(part.status, { ...headers, ...Object.fromEntries(part.headers) });
      if (!part.body || req.method === 'HEAD') return res.end();
      return sendStream(Readable.fromWeb(part.body), res, 'remote view');
    }
    const size = fs.statSync(file).size;
    res.writeHead(200, { ...headers, 'Content-Length': String(size) });
    if (req.method === 'HEAD') return res.end();
    sendStream(fs.createReadStream(file), res, 'remote view');
  }

  /**
   * The TV page and its built files: `/tv`, and `/assets/<file>` from the app's build. Served on the Secondary port only, read-only. A request
   * is answered only for a file inside the build folder, so no other file can be reached.
   */
  function serveTv(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false }, { Allow: 'GET, HEAD' });
    let file;
    if (pathname === '/tv') {
      file = path.join(distDir, 'tv.html');
    } else {
      let name;
      try {
        name = decodeURIComponent(pathname.slice('/assets/'.length));
      } catch {
        return res.writeHead(400).end();
      }
      if (!/^[\w.-]+$/.test(name)) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      file = path.join(distDir, 'assets', name);
    }
    const root = path.resolve(distDir);
    const resolved = path.resolve(file);
    if (!resolved.startsWith(root + path.sep) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
    const type = TV_TYPE_BY_EXT[path.extname(resolved).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else sendStream(fs.createReadStream(resolved), res, 'remote view');
  }

  function servePage(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false }, { Allow: 'GET, HEAD' });
    if (!fs.existsSync(distDir)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }).end('The app has not been built. Run npm run build first.');
      return;
    }
    let relative;
    if (pathname === '/' || pathname === '/remote' || pathname === '/remote/') {
      relative = ROLE_PAGE[role];
    } else if (pathname.startsWith('/remote/')) {
      try {
        relative = decodeURIComponent(pathname.slice('/remote/'.length));
      } catch {
        return res.writeHead(400).end();
      }
    } else {
      return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
    // Only this viewer's own files are served. The other viewer's page and scripts are not reachable from this port.
    if (!ROLE_FILES[role].includes(relative)) {
      return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
    const root = path.resolve(distDir, 'remote');
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }[path.extname(file)];
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else sendStream(fs.createReadStream(file), res, 'remote view');
  }

  /**
   * The guidance page for the TV address typed on the control port. It is plain HTML with no outside assets, and its only link is to the TV
   * page on the Secondary port, on the same laptop address the phone used. The host is checked before it is written into the page.
   */
  function tvGuidance(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false }, { Allow: 'GET, HEAD' });
    const rawHost = String(req.headers.host ?? '').replace(/:\d+$/, '');
    const host = /^[A-Za-z0-9.\-[\]:]+$/.test(rawHost) && rawHost ? rawHost : '127.0.0.1';
    const port = Number(tvPort());
    const url = `http://${host}:${Number.isInteger(port) ? port : REMOTE_VIEW_PORTS.secondary}/tv`;
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : guidancePage(url, port));
  }

  /** One request. A failure ends that request only: an uncaught error here would put an error box in front of the operator. */
  function handle(req, res) {
    try {
      route(req, res);
    } catch (err) {
      console.warn(`[remote view] A request failed: ${err.message}`);
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { ok: false, error: 'The request could not be completed.' });
    }
  }

  function route(req, res) {
    // Only the local network, and only by this laptop's own address or name: a web site that points its domain here is refused.
    if (!isPrivateAddress(req.socket.remoteAddress) || !hostAllowed(req.headers.host)) {
      return sendJson(res, 403, { ok: false, error: "Open this page with the laptop's address." });
    }
    // Every route, so a phone gets neither the page, the stream, nor control. The text is what shows when a phone opens the page.
    if (isExpired()) {
      res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Church License Expired');
      return;
    }
    let pathname;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      res.writeHead(400).end();
      return;
    }
    // A phone the operator disconnected gets nothing more from this page until it restarts.
    if (blocked.has(clientIp(req))) return sendJson(res, 403, { ok: false, error: 'This phone was disconnected by the operator.' });
    if (pathname.startsWith('/api/remote/') && isMusicianCode(musicianKeyOf(req))) return sendJson(res, 403, { ok: false, error: 'This code is for the Musicians View, which is read-only.' });
    if (pathname.startsWith('/api/remote/media/')) return media(req, res, pathname);
    // A picture slide (a PowerPoint's slide) for either viewer. Only an Announcements slide id is accepted, never a path.
    if (pathname.startsWith('/api/remote/slide/')) return media(req, res, pathname, { prefix: '/api/remote/slide/', lookup: slideFile, secondaryOnly: false });
    // The TV screen is read-only, so its page and files are served only on the Secondary port.
    if (role === 'secondary' && (pathname === '/tv' || pathname.startsWith('/assets/'))) return serveTv(req, res, pathname);
    // The TV screen's address on the control port: a helper page points to the Secondary port, so a wrong address is not a blank 404.
    if (role === 'primary' && (pathname === '/tv' || pathname === '/remote-view')) return tvGuidance(req, res);
    if (pathname === '/api/remote/status') {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false }, { Allow: 'GET' });
      return sendJson(res, 200, { role, pinRequired: pinRequired(), unlocked: unlocked(req) });
    }
    if (pathname === '/api/remote/unlock') return unlock(req, res);
    if (pathname === '/api/remote/stream') return stream(req, res);
    if (pathname === '/api/remote/control') return control(req, res);
    return servePage(req, res, pathname);
  }

  /** Binds to the one port. Resolves with the port, or with the error code when it cannot. */
  function listenOn(host, port) {
    return new Promise((resolve) => {
      const candidate = http.createServer(handle);
      candidate.once('error', (err) => resolve({ ok: false, code: err.code, message: err.message }));
      candidate.listen(port, host, () => {
        candidate.removeAllListeners('error');
        candidate.on('error', (err) => console.warn(`[remote view] ${err.message}`));
        server = candidate;
        resolve({ ok: true, port: candidate.address().port });
      });
    });
  }

  return {
    role,
    running: () => bound !== null,
    address: () => bound?.address ?? null,
    port: () => bound?.port ?? null,

    /** Phones with the page open, counted once per address. Two tabs on one phone count as one device. */
    devices: () => new Set([...streams].map((s) => s.ip)).size,

    /**
     * The phones with the page open, one row per address, oldest first: the address, a short device name, the browser's user agent, when
     * it connected, and how many pages it has open.
     */
    clients() {
      const byIp = new Map();
      for (const s of streams) {
        const row = byIp.get(s.ip);
        if (row) {
          row.tabs += 1;
          if (isSmartTvAgent(s.userAgent)) Object.assign(row, { tv: true, label: 'Smart TV' });
          row.since = Math.min(row.since, s.since);
        } else {
          byIp.set(s.ip, { ip: s.ip, label: deviceLabel(s.userAgent), userAgent: s.userAgent, since: s.since, tabs: 1, tv: isSmartTvAgent(s.userAgent) });
        }
      }
      return [...byIp.values()].sort((a, b) => a.since - b.since);
    },

    /**
     * Drops the phone at `ip`: its pages close, its PIN session ends, and it is refused until this page restarts (turned off and on, or a
     * setting saved). Returns how many pages were closed.
     */
    disconnect(ip) {
      if (typeof ip !== 'string' || !ip) return 0;
      blocked.add(ip);
      for (const [token, owner] of sessions) if (owner === ip) sessions.delete(token);
      let closed = 0;
      for (const s of [...streams]) {
        if (s.ip !== ip) continue;
        streams.delete(s);
        s.res.end();
        closed += 1;
      }
      return closed;
    },

    /** Drops every phone: the same as `disconnect` for each address. Returns how many addresses were dropped. */
    disconnectAll() {
      const ips = [...new Set([...streams].map((s) => s.ip))];
      for (const ip of ips) this.disconnect(ip);
      return ips.length;
    },

    /**
     * Starts the page on `host` (the laptop's network address) and the chosen port. A port that is taken is not moved
     * to another one: the result says so, and the page does not start. Resolves with `{ ok, port }` or
     * `{ ok: false, error }`. Starting again while it runs does nothing.
     */
    start({ host, port, pin: nextPin }) {
      if (bound) return Promise.resolve({ ok: true, port: bound.port });
      if (starting) return starting;
      pin = nextPin ?? null;
      starting = (async () => {
        try {
          const result = await listenOn(host, port);
          if (!result.ok) {
            pin = null;
            if (result.code === 'EADDRINUSE') return { ok: false, error: 'Port in use, pick another' };
            return { ok: false, error: `The Remote view page could not start: ${result.message}` };
          }
          bound = { address: host, port: result.port };
          heartbeat = setInterval(() => {
            for (const s of streams) s.res.write(': ping\n\n');
          }, HEARTBEAT_MS);
          heartbeat.unref();
          return { ok: true, port: result.port };
        } finally {
          starting = null;
        }
      })();
      return starting;
    },

    /** Stops the page: phones lose the connection, the sessions end, and the port is free again. */
    async stop() {
      if (starting) await starting;
      if (!server) return;
      clearInterval(heartbeat);
      heartbeat = null;
      for (const s of streams) s.res.end();
      streams.clear();
      sessions.clear();
      blocked.clear();
      const closing = server;
      server = null;
      bound = null;
      pin = null;
      await new Promise((resolve) => {
        closing.close(() => resolve());
        closing.closeAllConnections?.();
      });
    },

    /**
     * Sends the live screen to every connected phone, shaped for this viewer. The latest is sent to a phone that connects later.
     * A state change that leaves this screen as it was sends nothing. The timestamp is left out of the comparison, since it changes on every change.
     */
    push(payload) {
      latest = payload;
      const { updatedAt, ...screen } = payload;
      const key = JSON.stringify(screen);
      if (key === lastScreen) return;
      lastScreen = key;
      const data = `data: ${JSON.stringify(snapshotForRole(payload, role))}\n\n`;
      for (const s of streams) s.res.write(data);
    },
  };
}

/**
 * Tries to open a TCP connection to `host:port`, as a phone would. Resolves `{ ok, code }`. This runs on the laptop itself, so it proves the
 * viewer is listening on that adapter but cannot prove another device gets past Windows Firewall.
 */
export function probePort(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done({ ok: false, code: 'ETIMEDOUT' }));
    socket.once('connect', () => done({ ok: true, code: null }));
    socket.once('error', (err) => done({ ok: false, code: err.code ?? 'ERROR' }));
  });
}

/** The Windows Firewall state of the active network profile: `{ profile, enabled }`, or null when it cannot be read (not Windows, or no access). */
export async function firewallState(platform = process.platform, exec = run) {
  if (platform !== 'win32') return null;
  const out = await exec('netsh', ['advfirewall', 'show', 'currentprofile']);
  if (!out) return null;
  const profile = /^\s*(\w+)\s+Profile Settings/im.exec(out)?.[1] ?? null;
  const state = /^\s*State\s+(\w+)/im.exec(out)?.[1] ?? '';
  if (!state) return null;
  return { profile, enabled: /^on$/i.test(state) };
}
