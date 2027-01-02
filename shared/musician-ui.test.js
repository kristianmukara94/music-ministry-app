// The Musicians View's tab in the Remote Control drawer, and the page itself. The repo has no DOM test environment, so these read the sources, like
// the other UI suites here. Run with: node --test shared/musician-ui.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LAN_LANGS, lanT } from './remote-lan.js';

const read = (file) => readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8').split('\r').join('');
const DRAWER = read('src/remote/RemoteDrawer.tsx');
const PANEL = DRAWER.slice(DRAWER.indexOf('export function MusicianPanel'), DRAWER.indexOf('export function badgeState'));
const PAGE_FILES = readdirSync(fileURLToPath(new URL('../src/musician', import.meta.url)));
const PAGE = PAGE_FILES.filter((f) => /\.tsx?$/.test(f)).map((f) => read(`src/musician/${f}`)).join('\n');
const CSS = read('src/musician/musician.css').replace(/\/\*[\s\S]*?\*\//g, '');

test('the drawer names the tab as read-only, beside the two operator viewers', () => {
  for (const lang of LAN_LANGS) assert.equal(lanT(lang, 'musTab'), 'Musicians View (Read-Only)', lang);
  assert.match(DRAWER, /data-musicians-tab/);
  assert.match(DRAWER, /label: 'Primary'/);
  assert.match(DRAWER, /label: 'Secondary'/);
});

test('its panel has the QR code, the link to copy, the code to type, and a new code only after a second click', () => {
  assert.match(PANEL, /qrDataUrl\(url, 8\)/);
  assert.match(PANEL, /<AddressRow id="remote-musician-link"/);
  assert.match(PANEL, /inHalves\(code\)/);
  assert.match(PANEL, /onClick=\{\(\) => setAsking\(true\)\}/);
  assert.match(PANEL, /\{asking \? \([\s\S]*onClick=\{onNewCode\}/);
  assert.match(PANEL, /openPrimary &&/, 'it says when the Primary viewer is open to everyone');
  assert.match(DRAWER, /openPrimary=\{status\.primary\.running && !status\.primary\.pinSet\}/);
});

test('the page only reads: no method but GET, no operator address, and no cookie', () => {
  assert.doesNotMatch(PAGE, /method:|\/api\/remote|document\.cookie|sendBeacon|WebSocket/);
  const asked = [...PAGE.matchAll(/['"`](\/api\/[^'"`$?]*)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(asked)].sort(), ['/api/musician/song/', '/api/musician/state', '/api/musician/stream']);
});

test('key, capo, size and theme stay in the device storage', () => {
  const device = read('src/musician/device.ts');
  assert.match(device, /localStorage\.setItem/);
  assert.doesNotMatch(device, /fetch\(/);
  assert.match(device, /theme: 'dark'/, 'dark by default');
  assert.match(device, /'wakeLock' in navigator/, 'a browser without the wake lock is not asked for one');
});

test('chords are one unbreakable piece each, and words only break when they are wider than the screen', () => {
  const rule = (selector) => CSS.match(new RegExp(`(?:^|\\})\\s*${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  assert.match(rule('.chord'), /white-space:\s*nowrap/);
  assert.match(rule('.chord'), /monospace/);
  assert.match(rule('.lyric-line'), /flex-wrap:\s*wrap/);
  assert.match(rule('.syllable'), /overflow-wrap:\s*anywhere/);
  assert.match(rule('.main'), /overflow-x:\s*hidden/);
});

test('the page is its own build entry, with nothing its security policy refuses', () => {
  const html = read('musician.html');
  assert.doesNotMatch(html, /\sstyle\s*=|<style|<script(?![^>]*src=)/);
  assert.match(read('vite.config.ts'), /musician: fileURLToPath\(new URL\('\.\/musician\.html'/);
  assert.match(read('.vercelignore'), /^\/musician\.html$/m, 'the website never gets it');
  assert.doesNotMatch(PAGE, /styles\.css|dangerouslySetInnerHTML|innerHTML/);
  assert.doesNotMatch(CSS, /https?:|@import/, 'nothing is fetched from the internet');
});

test('nothing newer than Safari 14 in the chord code the page shares with the booth', () => {
  for (const file of ['shared/chordpro.js', 'shared/chords.js', 'shared/setlist-tools.js', 'shared/lyrics-parser.js', 'shared/musician-page.js']) {
    const code = read(file).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
    assert.doesNotMatch(code, /\(\?<[=!]/, `${file}: a lookbehind stops the whole page on Safari before 16.4`);
    assert.doesNotMatch(code, /\.replaceAll\(|\.findLast|structuredClone|Object\.groupBy|\.toSorted\(|\.toReversed\(/, file);
  }
});
