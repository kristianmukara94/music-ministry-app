// Checks that every screen of the desktop console fits every window size, in the real app: npm run test:layout
//
//   --dist <folder>      a renderer build to test (default: a fresh build in the temp folder; the project's dist/ is never written)
//   --shots <folder>     save pictures here (add --shot-sizes 1280x720,1920x1080 or "all", and --shot-screens library,chords)
//   --only <a,b>         only these screens        --passes <a,b>  only these passes        --jobs <n>  how many copies run at once
//   --sizes <a,b>        only these window sizes, like 1366x768,1920x1080
//   --targets             also list every button under 36px
//   --json <file>        write the full report
//
// Each copy of the app gets a throwaway profile and database in the temp folder. The real database, dist/, the clipboard, the desktop and the
// internet are not touched (scripts/layout-audit/hook.cjs). It opens windows, so it needs Windows with a desktop, and is not part of npm test.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback = null) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const list = (name) => option(name)?.split(',').filter(Boolean) ?? null;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'apcc-layout-'));
const electron = createRequire(path.join(root, 'package.json'))('electron');

// 1093x614 is a 1366x768 laptop at 125% scaling.
const SMALL = [[960, 640], [1093, 614], [1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 1080]];
// 2560x1440 is drawn at 75% scale, so it is a real 2560-pixel-wide page on a Full HD screen.
const LARGE = [[2560, 1440], [3440, 1440]];
const MAIN = ['library', 'planner', 'massplan', 'pwplan'];
const SONGS = ['find', 'chords', 'palette', 'addsong'];
const REST = ['dashboard', 'golive', 'others', 'live'];
const themes = ['obsidian', 'light'];
const PASSES = [
  ...themes.flatMap((theme) => [
    { name: `${theme}-plan`, theme, scale: 1, sizes: SMALL, screens: MAIN },
    { name: `${theme}-songs`, theme, scale: 1, sizes: SMALL, screens: SONGS, windowStates: true },
    { name: `${theme}-settings`, theme, scale: 1, sizes: SMALL, screens: ['settings'] },
    { name: `${theme}-wide`, theme, scale: 0.75, sizes: LARGE, screens: [...MAIN, ...SONGS, 'dashboard', 'settings'], settingsSizes: [[2560, 1440]] },
  ]),
  { name: 'rest', theme: 'obsidian', scale: 1, sizes: SMALL, screens: REST },
  // Windows at 125% and 150%, and the longer Tagalog and Cebuano labels.
  { name: 'tl-125', theme: 'obsidian', scale: 1.25, lang: 'tl', uiLang: 'TL', sizes: [[960, 640], [1093, 614], [1280, 720], [1366, 768]], screens: [...MAIN, ...SONGS], windowStates: true },
  { name: 'ceb-150', theme: 'light', scale: 1.5, lang: 'ceb', uiLang: 'CEB', sizes: [[960, 640], [1093, 614], [1280, 720], [1366, 768]], screens: [...MAIN, ...SONGS], windowStates: true },
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
function serve(folder) {
  const server = http.createServer((req, res) => {
    const file = path.join(folder, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!path.resolve(file).startsWith(path.resolve(folder)) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    return fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function config(pass) {
  return {
    eula_accepted: true, onboarded: true, registered_church: 'Layout Test Parish', registered_location: 'Davao City', registered_at: '2026-01-01T00:00:00.000Z',
    church_name: 'Our Lady of the Assumption Parish', ministry_name: 'Charismatic Music Ministry', theme: pass.theme, default_language: pass.lang ?? 'en', cloud_auto_sync: false, cloud_url: '',
  };
}

function launch(pass, url, limitMs) {
  const profile = path.join(work, `profile-${pass.name}`);
  if (!pass.seed) fs.cpSync(path.join(work, 'profile-seed'), profile, { recursive: true, filter: (f) => !/Cache|GPUCache|backups|lockfile|Local Storage|Session Storage/i.test(path.basename(f)) });
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify(config(pass)));
  const out = path.join(work, `${pass.name}.json`);
  const env = { ...process.env, VITE_DEV_SERVER_URL: url, APCCMMA_CLOUD_URL: '', LAYOUT_AUDIT_JOB: JSON.stringify({ settleMs: 130, ...pass, out, workDir: work, limitMs }) };
  // Set by VS Code's terminal, and it would start Electron as plain Node.
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve) => {
    const log = fs.createWriteStream(path.join(work, `${pass.name}.log`));
    const child = spawn(electron, ['-r', path.join(root, 'scripts/layout-audit/hook.cjs'), root, `--user-data-dir=${profile}`, `--force-device-scale-factor=${pass.scale ?? 1}`], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    const guard = setTimeout(() => child.kill(), limitMs + 10_000);
    child.on('exit', (code) => {
      clearTimeout(guard);
      resolve(fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { name: pass.name, failed: true, checks: [], notes: [`The app closed (${code}) with no report. See ${path.join(work, `${pass.name}.log`)}`] });
    });
  });
}

const started = Date.now();
let dist = option('dist');
if (!dist) {
  dist = path.join(work, 'dist');
  console.log('Building the renderer into the temp folder...');
  execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, stdio: 'inherit' });
}
const shots = option('shots') && path.resolve(option('shots'));
if (shots) fs.mkdirSync(shots, { recursive: true });
const server = await serve(path.resolve(dist));
const url = `http://127.0.0.1:${server.address().port}/`;

// Usually done in 8 seconds. Chromium's network process can crash as it starts, and that copy then never gets its page, so it is tried twice.
const seedPass = { name: 'seed', theme: 'obsidian', seed: true, sizes: [], shots };
let seeded = await launch(seedPass, url, 30_000);
if (seeded.failed || !seeded.seeded) {
  console.log('The test library was not made, trying once more.', seeded.notes);
  fs.rmSync(path.join(work, 'profile-seed'), { recursive: true, force: true });
  fs.rmSync(path.join(work, 'seed.json'), { force: true });
  seeded = await launch(seedPass, url, 45_000);
}
if (seeded.failed || !seeded.seeded) {
  console.error('The test library could not be made.', seeded.notes);
  process.exit(1);
}
console.log('Test library:', JSON.stringify(seeded.seeded), `(window minimum ${seeded.minimum.join('x')})`);

const only = list('only');
const wanted = list('passes');
const shotSizes = option('shot-sizes', 'all');
// --targets lists every button under 36px. Without it they are only counted: some dense lists keep smaller ones on purpose.
const targets = args.includes('--targets');
const queue = PASSES.filter((p) => !wanted || wanted.includes(p.name))
  .map((p) => ({ ...p, controlSizes: ['960x640', '1366x768', '1920x1080'], sizes: list('sizes') ? p.sizes.filter((s) => list('sizes').includes(s.join('x'))) : p.sizes, ...seeded.seeded, screens: only ? p.screens.filter((s) => only.includes(s)) : p.screens, shots, shotSizes: shotSizes === 'all' ? 'all' : shotSizes.split(','), shotScreens: list('shot-screens') }))
  .filter((p) => p.screens.length && p.sizes.length);
// The longest passes go first, so the copies finish together.
const weight = (p) => (/settings|wide/.test(p.name) ? 3 : /songs|-1[25]/.test(p.name) ? 2 : 1);
queue.sort((a, b2) => weight(b2) - weight(a));
// About 700 MB each: as many as the free memory takes, three at most.
const jobs = Number(option('jobs')) || Math.max(1, Math.min(3, Math.floor(os.freemem() / 2 ** 30 / 0.8)));
const reports = [];
await Promise.all(Array.from({ length: jobs }, async (_, lane) => {
  await new Promise((r) => setTimeout(r, lane * 700));
  for (let pass = queue.shift(); pass; pass = queue.shift()) reports.push(await launch(pass, url, 240_000));
}));
server.close();

let bad = 0;
const [minW, minH] = seeded.minimum;
if (minW > 960 || minH > 640) {
  bad += 1;
  console.log(`\nThe window cannot be made 960x640: its minimum is ${minW}x${minH}.`);
}
const grouped = new Map();
for (const r of reports) {
  if (r.failed) bad += 1;
  if (r.clipboardWrites) { bad += 1; r.notes.push(`Wrote to the clipboard ${r.clipboardWrites} times.`); }
  for (const c of r.checks) {
    for (const p of c.problems) {
      bad += 1;
      const id = `${c.screen} · ${p.kind} · ${p.what}`;
      if (!grouped.has(id)) grouped.set(id, { detail: p.detail, at: new Map() });
      const at = grouped.get(id).at;
      at.set(r.name, [...(at.get(r.name) ?? []), c.size]);
    }
  }
}
for (const [id, { detail, at }] of [...grouped].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`\n${id}\n    ${[...at].map(([n, s]) => `${n}: ${s.join(' ')}`).join(' | ')}\n    ${detail}`);
for (const r of reports) for (const n of new Set(r.notes)) console.log(`\n[${r.name}] ${n}`);
const small = new Set(reports.flatMap((r) => r.checks.flatMap((c) => (c.small ?? []).map((p) => p.detail))));
const rings = reports.reduce((n, r) => n + r.checks.reduce((m, c) => m + (c.controls ?? 0), 0), 0);
console.log(`\n${rings} focus rings looked at. ${small.size} kinds of button are under 36px.`);
if (targets) for (const d of [...small].sort()) console.log(`    ${d}`);
const checks = reports.reduce((n, r) => n + r.checks.length, 0);
console.log(`\n${checks} screens measured in ${reports.length} passes, ${grouped.size} different problems, ${Math.round((Date.now() - started) / 1000)}s (${jobs} at a time). ${reports.map((r) => `${r.name} ${Object.values(r.seconds ?? {}).reduce((a, b) => a + b, 0).toFixed(0)}s`).join(', ')}`);
if (option('json')) fs.writeFileSync(path.resolve(option('json')), JSON.stringify(reports, null, 1));
if (bad) console.log(`Logs: ${work}`);
else fs.rmSync(work, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
