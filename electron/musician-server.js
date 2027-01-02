// The Musicians View's web server: /musician on a port of its own, for the choir and the band on the church WiFi. It is read-only by what it is
// made of: there is no control handler here to reach, only the page, the live feed and the songs of the plan. Anything that is not a plain read,
// and every address of the operator's remote, is refused with 403. Nothing leaves the local network.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { CODE_LENGTH, MUSICIAN_DEVICE_LIMIT, musicianCode, musicianSong, songsOpenTo } from '../shared/musician-view.js';
import { hostAllowed, isPrivateAddress, musicianKeyOf, sendStream } from './lan-guard.js';
import { deviceLabel } from './remote-view-server.js';

const MAX_PAGES_PER_DEVICE = 8;
/** Keeps idle connections alive, drops the ones phones left without closing, and tells a page that the WiFi is still there (src/musician/feed.ts). */
const HEARTBEAT_MS = 15_000;
const MAX_USER_AGENT = 200;
const READ_ONLY = 'The Musicians View is read-only.';

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Everything comes from this laptop. No outside scripts, styles, fonts, or connections.
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:",
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

/**
 * `song(id)` gives a song as the library holds it. A phone may read only the songs named by the last snapshot pushed. The access code is asked for
 * on the feed and on every song; the page itself holds nothing, so it opens without one and asks.
 */
export function createMusicianServer({ distDir, song = () => null, isExpired = () => false }) {
  let server = null;
  let bound = null;
  let token = null;
  let heartbeat = null;
  let latest = null;
  let lastSent = null;
  const streams = new Set();
  // Devices the operator disconnected. They are refused until the page restarts.
  const blocked = new Set();

  const clientIp = (req) => (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');

  function sendJson(res, status, body, headers = {}) {
    res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  }

  /** Whether the request carries this page's access code. A code has 31^8 forms, too many to try over WiFi, so wrong ones need no lock-out. */
  function allowed(req) {
    const given = musicianCode(musicianKeyOf(req));
    return token !== null && given !== null && given.length === CODE_LENGTH && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token));
  }

  function sendFile(req, res, file) {
    const root = path.resolve(distDir);
    const resolved = path.resolve(file);
    if (!resolved.startsWith(root + path.sep) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) return sendJson(res, 404, { ok: false, error: 'Not found' });
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(resolved).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else sendStream(fs.createReadStream(resolved), res, 'musicians view');
  }

  function stream(req, res) {
    const ip = clientIp(req);
    const here = [...streams].filter((s) => s.ip === ip).length;
    if (here >= MAX_PAGES_PER_DEVICE) return sendJson(res, 503, { ok: false, error: 'This device has too many pages open. Close some and try again.' });
    if (here === 0 && devices() >= MUSICIAN_DEVICE_LIMIT) return sendJson(res, 503, { ok: false, error: 'The Musicians View is full. Close it on another device and try again.' });
    res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.flushHeaders();
    const entry = { res, ip, userAgent: String(req.headers['user-agent'] ?? '').slice(0, MAX_USER_AGENT), since: Date.now() };
    streams.add(entry);
    if (latest) res.write(`data: ${JSON.stringify(latest)}\n\n`);
    req.on('close', () => streams.delete(entry));
  }

  function route(req, res) {
    // Only the local network, and only by this laptop's own address or name: a web site that points its domain here is refused.
    if (!isPrivateAddress(req.socket.remoteAddress) || !hostAllowed(req.headers.host)) return sendJson(res, 403, { ok: false, error: "Open this page with the laptop's address." });
    if (isExpired()) return res.writeHead(403, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Church License Expired');
    const { pathname, search } = new URL(req.url ?? '/', 'http://localhost');
    if (blocked.has(clientIp(req))) return sendJson(res, 403, { ok: false, error: 'This device was disconnected by the operator.' });
    // Read-only, before anything else is looked at: no method that could change something, and none of the operator's addresses.
    if ((req.method !== 'GET' && req.method !== 'HEAD') || pathname.startsWith('/api/remote/')) return sendJson(res, 403, { ok: false, error: READ_ONLY });

    // One address for the page, because its files are named relative to it. The code in the link comes along.
    if (pathname === '/' || pathname === '/musician/') return res.writeHead(302, { ...HEADERS, Location: `/musician${search}` }).end();
    if (pathname === '/musician') {
      const page = path.join(distDir, 'musician.html');
      if (fs.existsSync(page)) return sendFile(req, res, page);
      return res.writeHead(503, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }).end('The Musicians View is not in this build of the app. Run npm run build first.');
    }
    if (pathname.startsWith('/assets/')) {
      const name = pathname.slice('/assets/'.length);
      return /^[\w.-]+$/.test(name) ? sendFile(req, res, path.join(distDir, 'assets', name)) : sendJson(res, 404, { ok: false, error: 'Not found' });
    }
    if (!pathname.startsWith('/api/musician/')) return sendJson(res, 404, { ok: false, error: 'Not found' });
    if (!allowed(req)) return sendJson(res, 401, { ok: false, error: 'Enter the code shown on the laptop.' });
    if (pathname === '/api/musician/state') return sendJson(res, 200, latest ?? { status: 'idle' });
    if (pathname === '/api/musician/stream') return stream(req, res);
    const id = /^\/api\/musician\/song\/(\d{1,12})$/.exec(pathname)?.[1];
    const found = id && songsOpenTo(latest).has(Number(id)) ? musicianSong(song(Number(id))) : null;
    return found ? sendJson(res, 200, found) : sendJson(res, 404, { ok: false, error: 'That song is not in the plan.' });
  }

  /** One request. A failure ends that request only: an uncaught error here would put an error box in front of the operator. */
  function handle(req, res) {
    try {
      route(req, res);
    } catch (err) {
      console.warn(`[musicians view] A request failed: ${err.message}`);
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { ok: false, error: 'The request could not be completed.' });
    }
  }

  const devices = () => new Set([...streams].map((s) => s.ip)).size;

  return {
    running: () => bound !== null,
    address: () => bound?.address ?? null,
    port: () => bound?.port ?? null,
    devices,

    /** The devices with the page open, one row per address, oldest first. */
    clients() {
      const byIp = new Map();
      for (const s of streams) {
        const row = byIp.get(s.ip);
        if (row) {
          row.tabs += 1;
          row.since = Math.min(row.since, s.since);
        } else byIp.set(s.ip, { ip: s.ip, label: deviceLabel(s.userAgent), userAgent: s.userAgent, since: s.since, tabs: 1, tv: false });
      }
      return [...byIp.values()].sort((a, b) => a.since - b.since);
    },

    /** Drops the device at `ip` and refuses it until the page restarts. */
    disconnect(ip) {
      if (typeof ip !== 'string' || !ip) return;
      blocked.add(ip);
      for (const s of [...streams]) {
        if (s.ip !== ip) continue;
        streams.delete(s);
        s.res.end();
      }
    },

    disconnectAll() {
      for (const ip of new Set([...streams].map((s) => s.ip))) this.disconnect(ip);
    },

    /** Starts the page on `host`, the laptop's network address. A taken port is reported, never swapped for another. Without a code it does not start. */
    async start({ host, port, token: code }) {
      if (bound) return { ok: true, port: bound.port };
      const valid = musicianCode(code);
      if (!valid) return { ok: false, error: 'The Musicians View has no access code yet.' };
      const made = http.createServer(handle);
      const error = await new Promise((resolve) => {
        made.once('error', resolve);
        made.listen(port, host, () => resolve(null));
      });
      if (error) return { ok: false, error: error.code === 'EADDRINUSE' ? 'Port in use, pick another' : `The Musicians View could not start: ${error.message}` };
      made.removeAllListeners('error');
      made.on('error', (err) => console.warn(`[musicians view] ${err.message}`));
      server = made;
      token = valid;
      bound = { address: host, port: made.address().port };
      heartbeat = setInterval(() => {
        for (const s of streams) s.res.write('event: ping\ndata: 1\n\n');
      }, HEARTBEAT_MS);
      heartbeat.unref();
      return { ok: true, port: bound.port };
    },

    /** Stops the page: every device loses the connection, and the port is free again. */
    async stop() {
      if (!server) return;
      clearInterval(heartbeat);
      for (const s of streams) s.res.end();
      streams.clear();
      blocked.clear();
      const closing = server;
      server = null;
      bound = null;
      token = null;
      await new Promise((resolve) => {
        closing.close(() => resolve());
        closing.closeAllConnections?.();
      });
    },

    /** Sends the snapshot to every device, and keeps it for one that connects later. The same snapshot twice sends nothing. */
    push(snapshot) {
      const data = JSON.stringify(snapshot);
      if (data === lastSent) return;
      lastSent = data;
      latest = snapshot;
      for (const s of streams) s.res.write(`data: ${data}\n\n`);
    },
  };
}
