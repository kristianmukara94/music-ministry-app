// Runs inside the app's main process, loaded before the app itself (electron -r), and drives the real console through its pages at every window
// size. Started by scripts/layout-audit.mjs, which gives it a throwaway profile; it is never part of a release.
//
// It keeps to itself: the window is drawn outside the desktop and never takes the focus, pictures come from capturePage (never the screen), the
// clipboard is replaced, no page reaches the internet (Find Lyrics is given a page made here), and nothing is opened in another program.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, clipboard, dialog, nativeImage, session, shell, WebContentsView } = require('electron');

const job = JSON.parse(process.env.LAYOUT_AUDIT_JOB);
const profile = process.argv.find((a) => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
if (!profile || !path.resolve(profile).startsWith(path.resolve(job.workDir))) {
  console.error('[layout-audit] refused: not a throwaway profile.');
  process.exit(3);
}
app.setPath('userData', path.resolve(profile));

const PAGE = fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8');
const CONTROLS = fs.readFileSync(path.join(__dirname, 'controls.js'), 'utf8');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const report = { name: job.name, checks: [], notes: [], clipboardWrites: 0 };
const finish = (code) => {
  fs.writeFileSync(job.out, JSON.stringify(report, null, 1));
  app.exit(code);
};
setTimeout(() => {
  report.notes.push(`Stopped: not finished after ${job.limitMs / 1000}s.`);
  report.failed = true;
  finish(2);
}, job.limitMs);
process.on('uncaughtException', (err) => {
  report.notes.push(`Uncaught: ${err.stack}`);
  report.failed = true;
  finish(2);
});

// ---- Kept away from the computer it runs on ----
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
for (const name of ['writeText', 'write', 'writeHTML', 'writeImage', 'writeRTF', 'writeBookmark', 'writeBuffer', 'clear']) {
  clipboard[name] = () => { report.clipboardWrites += 1; };
}
shell.openExternal = async () => undefined;
shell.openPath = async () => '';
for (const name of ['showOpenDialog', 'showSaveDialog']) dialog[name] = async () => ({ canceled: true, filePaths: [] });
dialog.showMessageBox = async () => ({ response: 0 });
dialog.showErrorBox = (title, body) => report.notes.push(`Error box: ${title}: ${body}`);
// The console is the only window ever drawn. A projector, preview or lower-third window the app may open stays hidden, so nothing can reach a screen.
const showInactive = BrowserWindow.prototype.showInactive;
BrowserWindow.prototype.showInactive = function show() { if (!win || this === win) showInactive.call(this); };
for (const name of ['setFullScreen', 'setKiosk', 'setSimpleFullScreen']) {
  const original = BrowserWindow.prototype[name];
  BrowserWindow.prototype[name] = function only(on) { if (!on || this === win) original.call(this, on); };
}
BrowserWindow.prototype.show = function show() { this.showInactive(); };
BrowserWindow.prototype.focus = function focus() {};
BrowserWindow.prototype.moveTop = function moveTop() {};
// Electron 33 can set a view's visibility but not say what it is.
const showView = WebContentsView.prototype.setVisible;
const hiddenViews = new WeakSet();
WebContentsView.prototype.setVisible = function setVisible(on) {
  if (on) hiddenViews.delete(this);
  else hiddenViews.add(this);
  return showView.call(this, on);
};

const SONG_PAGE = `<!doctype html><title>Umaga ng Pasasalamat chords by Test Choir</title><style>body{font:18px sans-serif;margin:0;padding:24px;background:#fff}header{background:#ffe08a;padding:14px}</style>
<header>LEFT TOP <span style="float:right">RIGHT TOP</span></header><h1>Umaga ng Pasasalamat sa Panginoong Diyos (#195)</h1><p>Key: G</p><pre>
[Intro]
G  D/F#  Em7  C

[Verse 1]
G            D/F#
Sa umaga ang awit ko
Em7          Cadd9
Pasasalamat sa Iyo
G            D/F#
Bawat araw ay biyaya
Em7          Cadd9
Mula sa Iyong kaharian

[Chorus]
C       D       G    Em
Purihin Ka, O Diyos ko
C       D       G
Ngayon at kailanman

[Instrumental]
Am7  D7sus4  D7  Gmaj7
</pre>`;

app.whenReady().then(() => {
  session.fromPartition('find-lyrics').protocol.handle('https', () => new Response(SONG_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
});

// ---- The console ----
let win = null;
const js = (code) => win.webContents.executeJavaScript(code, true);
const until = async (code, what, ms = 8000) => {
  for (let spent = 0; spent < ms; spent += 60) {
    if (await js(`Boolean(${code})`)) return true;
    await wait(60);
  }
  throw new Error(`Waited for ${what}`);
};
const press = (query, what = query) => until(`document.querySelector(${JSON.stringify(query)})`, what).then(() => js(`document.querySelector(${JSON.stringify(query)}).click()`));
const type = (query, value) =>
  js(`(() => { const el = document.querySelector(${JSON.stringify(query)}); const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set; el.focus(); set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const key = (k, init = {}) => js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true, ...${JSON.stringify(init)} })) && undefined`);
const go = async (view) => {
  if (view === 'settings') await until(`document.querySelector('aside svg.lucide-settings')`, 'the gear');
  if (view === 'settings') await js(`document.querySelector('aside svg.lucide-settings').closest('button').click()`);
  else await press(`[data-nav-key="${view}"]`);
  await wait(350);
};
const resize = async ([w, h]) => {
  if (win.isMaximized()) win.unmaximize();
  win.setContentSize(w, h);
  for (let n = 0; n < 40; n += 1) {
    await wait(25);
    const [iw, ih] = await js('[innerWidth, innerHeight]');
    if (Math.abs(iw - w) <= 1 && Math.abs(ih - h) <= 1) break;
    if (n === 39) report.notes.push(`Asked for ${w}x${h}, got ${iw}x${ih}`);
  }
  await wait(job.settleMs);
};
const isShown = (view) => Boolean(view) && !hiddenViews.has(view);
const webView = () => win.contentView.children.find((v) => v.webContents && v.webContents !== win.webContents);

/** A picture of the console, with the Find Lyrics page put where it is on screen (it is a view of its own, so capturePage leaves it out). */
const picture = async (name) => {
  await wait(60);
  let image = await win.webContents.capturePage();
  const view = webView();
  if (isShown(view) && view.getBounds().width > 0) {
    const part = await view.webContents.capturePage();
    const { width, height } = image.getSize();
    const scale = width / win.getContentSize()[0];
    const size = part.getSize();
    const at = view.getBounds();
    const [x0, y0] = [Math.round(at.x * scale), Math.round(at.y * scale)];
    const whole = image.toBitmap();
    const patch = part.toBitmap();
    const cols = Math.min(size.width, width - x0);
    for (let y = 0; y < size.height && y + y0 < height; y += 1) patch.copy(whole, ((y + y0) * width + x0) * 4, y * size.width * 4, (y * size.width + cols) * 4);
    image = nativeImage.createFromBitmap(whole, { width, height });
  }
  fs.writeFileSync(path.join(job.shots, `${name}.png`), image.toPNG());
};

/** The Find Lyrics page lies exactly on its place in the console. */
const checkView = (at, when) => {
  const view = webView();
  const problems = [];
  if (!view) return [{ kind: 'web-view', what: 'no web view', detail: when }];
  const got = view.getBounds();
  const zoom = win.webContents.getZoomFactor();
  const want = Object.fromEntries(Object.entries(at).map(([k, v]) => [k, Math.round(v * zoom)]));
  if (!isShown(view)) problems.push({ kind: 'web-view', what: 'the page is hidden', detail: when });
  for (const side of ['x', 'y', 'width', 'height']) if (Math.abs(got[side] - want[side]) > 1) problems.push({ kind: 'web-view', what: `${side} is off`, detail: `${when}: ${JSON.stringify(got)} for ${JSON.stringify(want)}` });
  return problems;
};
const measure = async (screen, size, { web = false } = {}) => {
  const look = async () => {
    const found = await js(PAGE);
    return { found, problems: [...found.problems, ...(web ? checkView(found.web, 'resize') : [])] };
  };
  let { found, problems } = await look();
  // With three copies running, a page can be measured before it has finished drawing itself at the new size. A real problem is still there later.
  if (problems.length) {
    await wait(500);
    ({ found, problems } = await look());
  }
  report.checks.push({ screen, size: size.join('x'), caption: found.caption, problems });
};
const wantShot = (screen, size) => job.shots && (job.shotSizes === 'all' || job.shotSizes.includes(size.join('x'))) && (!job.shotScreens || job.shotScreens.includes(screen));
const sweep = async (screen, options = {}) => {
  for (const size of options.sizes ?? job.sizes) {
    await resize(size);
    if (options.before) await options.before(size);
    await measure(screen, size, options);
    if (wantShot(screen, size)) await picture(`${job.name}-${screen}-${size.join('x')}`);
    // Focus rings and button sizes change with the layout, not with every few pixels: a narrow, a laptop and a desktop window.
    if (job.controlSizes?.includes(size.join('x'))) {
      const found = await js(CONTROLS);
      report.checks.push({ screen, size: size.join('x'), controls: found.controls, small: found.small, problems: found.problems });
    }
  }
};
const closeDialogs = async () => {
  for (let n = 0; n < 3 && (await js(`Boolean(document.querySelector('[role="dialog"], [aria-modal="true"]'))`)); n += 1) {
    await key('Escape');
    await wait(150);
  }
};

const openLibrarySong = async () => {
  await go('lyrics');
  await until(`document.querySelector('[data-go-live-now]')`, 'the song list');
  await js(`[...document.querySelectorAll('li[draggable="true"]')].find((li) => li.textContent.includes('Symbolum'))?.click()`);
  await wait(250);
};
const openFind = async () => {
  await go('lyrics');
  await js(`(() => { const b = document.querySelector('main [aria-haspopup="menu"]'); b.click(); })()`);
  await until(`document.querySelectorAll('main [role="menuitem"]').length > 1`, 'the Add song menu');
  await js(`document.querySelectorAll('main [role="menuitem"]')[1].click()`);
  await until(`document.querySelector('[data-find-lyrics]')`, 'Find Lyrics');
  await wait(200);
};
const openWebPage = async () => {
  await type('[data-find-lyrics] form input', 'https://songs.example.org/umaga');
  await js(`document.querySelector('[data-find-lyrics] form').requestSubmit()`);
  for (let n = 0; n < 60 && !isShown(webView()); n += 1) await wait(80);
  await wait(300);
};
const importPage = async () => {
  await js(`document.querySelector('[data-find-lyrics] svg.lucide-music').closest('button').click()`);
  await until(`document.querySelector('[data-import-drawer]')`, 'the import drawer', 15000);
  await wait(400);
};
const chordEditor = async (id = job.songId) => {
  await go('lyrics');
  await js(`[...document.querySelectorAll('li[draggable="true"]')].find((li) => li.textContent.includes('Symbolum')).querySelector('svg.lucide-guitar').closest('button').click()`);
  await until(`document.querySelector('[data-lead-sheet]')`, 'the Chord Editor');
  await wait(200);
};

const SCREENS = {
  dashboard: async () => { await go('dashboard'); await sweep('dashboard'); },
  library: async () => { await openLibrarySong(); await sweep('library'); },
  addsong: async () => {
    await go('lyrics');
    await js(`document.querySelector('main [aria-haspopup="menu"]').previousElementSibling.click()`);
    await until(`document.querySelector('[role="dialog"]')`, 'the song form');
    await wait(200);
    await sweep('addsong');
    await closeDialogs();
  },
  planner: async () => {
    await go('planner');
    await until(`document.querySelector('.planner-cal')`, 'the calendar');
    await sweep('planner');
  },
  massplan: async () => {
    await go('planner');
    await js(`document.querySelector('.planner-cal') || [...document.querySelectorAll('main [role="group"] button')][0].click()`);
    // A plan on the calendar has two buttons named after it: open it, then take it to Go Live.
    const plan = `[...document.querySelectorAll('.planner-cal button')].find((b) => b.getAttribute('aria-label')?.endsWith(${JSON.stringify(`: ${job.planName}`)}))`;
    await until(plan, 'the plan on the calendar');
    await js(`${plan}.click()`);
    await until(`!document.querySelector('.planner-cal')`, 'the plan editor');
    await wait(600);
    await sweep('massplan');
  },
  pwplan: async () => {
    await go('planner');
    await js(`[...document.querySelectorAll('main [role="group"] button')].find((b) => b.querySelector('svg.lucide-guitar'))?.click()`);
    await until(`[...document.querySelectorAll('.planner-cal button')].some((b) => b.getAttribute('aria-label')?.includes(${JSON.stringify(job.pwName ?? '')}))`, 'the session on the calendar');
    await sweep('pwcalendar', { sizes: job.sizes.slice(0, 2) });
    await js(`[...document.querySelectorAll('.planner-cal button')].find((b) => b.getAttribute('aria-label')?.includes(${JSON.stringify(job.pwName ?? '')})).click()`);
    await until(`!document.querySelector('.planner-cal')`, 'the lineup editor');
    await wait(600);
    await sweep('pwplan');
  },
  golive: async () => { await go('goLive'); await wait(400); await sweep('golive'); },
  // Both consoles with something on air, in the app alone: "Skip, test without projector".
  live: async () => {
    const press = (root, words) => js(`(() => { const b = [...document.querySelectorAll('${root} button')].find((x) => x.checkVisibility() && !x.disabled && ${words}.test(x.textContent.trim())); b?.click(); return Boolean(b); })()`);
    const skip = async () => { await wait(400); if (await press('[role="dialog"], [role="alertdialog"]', '/^Skip/')) await wait(400); };
    await go('goLive');
    await wait(400);
    await press('main', '/^Go live$/');
    await skip();
    await sweep('live-pw');
    await press('main', '/^Holy Mass$/i');
    await wait(400);
    await press('main', '/^Go Live$/i');
    await skip();
    if (!(await js(`Boolean(document.querySelector('[data-text-case]')) && !/Open the Holy Mass planner/.test(document.querySelector('main').textContent)`))) throw new Error('the Holy Mass console did not go live');
    await sweep('live-mass');
  },
  find: async () => {
    await openFind();
    await sweep('find-empty', { sizes: job.sizes.slice(0, 2) });
    await openWebPage();
    await sweep('find', { web: true });
    await importPage();
    await sweep('import', { web: true });
    // The drawer's foot, and a long page behind it, at the shortest window.
    const toEnd = () => js(`(() => { const s = document.querySelector('[data-import-drawer] .overflow-y-auto'); s.scrollTop = s.scrollHeight; })()`);
    await sweep('import-scrolled', { web: true, before: toEnd, sizes: job.sizes.slice(0, 4) });
    if (job.windowStates) await windowStates();
    await js(`(() => { const s = document.querySelector('#import-song-language'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; if (!s.value) { set.call(s, 'TL'); s.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
    await js(`(() => { const s = document.querySelector('#import-song-category'); if (s?.tagName === 'SELECT' && !s.value) { const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, [...s.options].find((o) => o.value && !o.disabled).value); s.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
    await wait(100);
    await js(`document.querySelector('[data-import-drawer] footer button').click()`);
    const saved = await until(`document.querySelector('[data-import-drawer] [role="status"]')`, 'the saved song', 3000).catch(() => false);
    if (saved) await sweep('import-saved', { web: true });
    else report.notes.push('The import could not be saved, so its saved state was not measured.');
    await js(`document.querySelector('[data-find-lyrics] > div svg.lucide-x:last-of-type') && [...document.querySelectorAll('[data-find-lyrics] > div:first-child button')].at(-1).click()`);
    await wait(250);
  },
  chords: async () => {
    await chordEditor();
    await sweep('chords');
    await js(`document.querySelector('[data-chord-pane="preview"]')?.click()`);
    await wait(100);
    if (await js(`Boolean(document.querySelector('[data-chord-pane="preview"]'))`)) await sweep('chords-preview', { sizes: job.sizes.filter(([w]) => w < 1100) });
    await closeDialogs();
  },
  palette: async () => { await go('dashboard'); await key('k', { ctrlKey: true }); await until(`document.querySelector('[role="listbox"]')`, 'Quick Jump'); await sweep('palette'); await closeDialogs(); await js(`document.querySelector('[role="listbox"]') && document.querySelector('[role="dialog"]').parentElement.click()`); },
  settings: async () => {
    await go('settings');
    await until(`document.querySelectorAll('nav[aria-label="Settings categories"] button').length > 1`, 'the Settings categories');
    const groups = await js(`document.querySelectorAll('nav[aria-label="Settings categories"] button').length`);
    for (let g = 0; g < groups; g += 1) {
      await js(`document.querySelectorAll('nav[aria-label="Settings categories"] button')[${g}].click()`);
      // The group's tabs arrive with the group: counted once their names have stayed the same for a moment.
      const names = () => js(`[...document.querySelectorAll('main [role="tablist"] [role="tab"]')].map((b) => b.textContent).join()`);
      let shown = null;
      for (let same = 0, n = 0; same < 4 && n < 60; n += 1) {
        await wait(60);
        const now = await names();
        same = now === shown ? same + 1 : 0;
        shown = now;
      }
      const tabs = await js(`document.querySelectorAll('main [role="tablist"] [role="tab"]').length`);
      for (let s = 0; s < Math.max(1, tabs); s += 1) {
        await js(`document.querySelectorAll('main [role="tablist"] [role="tab"]')[${s}]?.click()`);
        await wait(120);
        const name = await js(`(document.querySelector('main [role="tab"][aria-selected="true"]')?.textContent ?? '${g}').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')`);
        await sweep(`settings-${name}`, { sizes: job.settingsSizes ?? job.sizes });
      }
    }
  },
  others: async () => {
    for (const view of ['announcements', 'lectionary', 'bible', 'rosary', 'media', 'notes']) {
      await go(view);
      await wait(300);
      await sweep(view);
    }
  },
};

/** The window's own changes: maximised, restored, minimised and back, and the drawer opened and closed. */
async function windowStates() {
  const check = async (when) => {
    await wait(350);
    const at = await js(`(() => { const r = document.querySelector('[data-web-page]').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
    report.checks.push({ screen: 'find-window', size: when, problems: checkView(at, when) });
  };
  await resize([1280, 720]);
  win.maximize();
  await check('maximised');
  win.unmaximize();
  await check('unmaximised');
  win.minimize();
  await wait(400);
  const small = webView().getBounds();
  if (small.width <= 0 || small.height <= 0) report.checks.push({ screen: 'find-window', size: 'minimised', problems: [{ kind: 'web-view', what: 'no size while minimised', detail: JSON.stringify(small) }] });
  win.restore();
  await check('restored after minimise');
  win.webContents.setZoomFactor(1.25);
  await check('zoomed to 125%');
  win.webContents.setZoomFactor(1);
  await check('zoomed back');
  require('electron').screen.emit('display-metrics-changed', {}, {}, ['scaleFactor']);
  await check('display metrics changed');
}

/** Puts the test library in: long titles, two songs of one number, an untitled song, a song with chords, a plan, a lineup and a setlist. */
async function seed() {
  const cats = await js(`window.apcc.lyrics.listSongCategories()`);
  const pick = (scope) => (cats.find((c) => (c.scope ?? c.primaryCategory ?? '').includes(scope)) ?? cats[0]).name;
  const [mass, praise] = [pick('MASS'), pick('PRAISE')];
  const words = (n) => `[Verse 1]\nUnang taludtod ng awit na ito, linya ${n}\nPangalawang linya ng pagsubok\n\n[Chorus]\nAwitin natin nang sama-sama\nAng papuri sa Maykapal`;
  const chorded = `[Intro]\nG  D/F#  Em7  Cadd9\n\n[Verse 1]\n[G]First line of a [D/F#]made-up song for [Em7]testing the [Cadd9]screen\n[G]Second line with an [Am7]extraordinarily [Dsus4]long run of words to [D]wrap around\n\n[Chorus]\n[C]Sing this [D]test line [G]loud and [Em]clear\n[C]Every chord must [D7sus4]stand above its [G]word\n\n[Instrumental]\nAm7  D7sus4  D7  Gmaj7`;
  const songs = [
    ["Tu Sei La Mia Vita (Symbolum '77)", '221', 'MASS', mass, 'EN', chorded, 'P. Sequeri', 'G'],
    ['Oh I Love You with the Love of the Lord', '9', 'PRAISE_AND_WORSHIP', praise, 'EN', words(2), 'Jim Gilbert', 'D'],
    ['Oh I Love You with the Love of the Lord', '195', 'PRAISE_AND_WORSHIP', praise, 'EN', words(3), 'Jim Gilbert', 'D'],
    ['Untitled song', '', 'MASS', mass, 'TL', words(4), '', ''],
    ['Pagbubunyi at Pasasalamat sa Kabanal-banalang Pangalan ng Panginoong Hesukristo (Pang-Alaala)', 'Hymnal 142-B', 'MASS', mass, 'TL', words(5), 'Koro ng Parokya ng Nuestra Señora de la Asuncion', 'F#m'],
    ['Pagdayeg ug Pagpasalamat sa Atong Ginoo sa Tanang Panahon', '88', 'MASS', mass, 'CEB', words(6), '', 'C'],
  ];
  for (let n = 1; n <= 14; n += 1) songs.push([`Test Song Number ${n}`, String(300 + n), n % 2 ? 'MASS' : 'PRAISE_AND_WORSHIP', n % 2 ? mass : praise, 'EN', words(n), '', 'C']);
  const ids = [];
  for (const [title, hymnalCode, primaryCategory, songCategory, language, raw, composer, musicalKey] of songs) {
    const input = { title, hymnalCode, primaryCategory, songCategory, categories: [songCategory], language, raw, composer, musicalKey };
    ids.push((await js(`window.apcc.lyrics.createHymn(${JSON.stringify(input)})`)).id);
  }
  const today = await js(`(() => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), '15'].join('-'); })()`);
  await js(`window.apcc.lyrics.createSetlist({ name: 'Sunday Evening Praise Team Setlist', date: '${today}' }).then((s) => window.apcc.lyrics.saveSetlist(s.id, ${JSON.stringify(ids.slice(0, 8))}))`);
  // The Mass plan is made by the Planner itself, so it has the whole order of service.
  await go('planner');
  await until(`document.querySelector('.planner-cal')`, 'the calendar');
  await wait(400);
  await js(`(() => { const day = [...document.querySelectorAll('.planner-cal button[aria-label]')].find((b) => /\\b15\\b/.test(b.getAttribute('aria-label')) && /create|plan/i.test(b.getAttribute('aria-label')) && b.querySelector('svg')); day.click(); })()`);
  await until(`document.querySelector('[role="dialog"] form')`, 'the Create a plan dialog');
  await js(`document.querySelector('[role="dialog"] form').requestSubmit()`);
  await until(`!document.querySelector('[role="dialog"]')`, 'the plan to be made');
  await wait(1200);
  const plan = (await js(`window.apcc.plans.list()`))[0];
  const session = await js(`window.apcc.pw.createSession({ name: 'Youth Encounter Friday Night Worship', liturgicalDate: '${today}', sessionTime: '19:00', sessionLanguage: 'EN' })`);
  const lineup = await js(`window.apcc.pw.getSession(${session.id})`);
  report.seeded = { planName: plan?.name, planItems: plan && (await js(`window.apcc.plans.get(${plan.id})`)).items?.length, pwName: lineup.name, segments: lineup.segments.length, songId: ids[0] };
}

app.on('browser-window-created', (_event, made) => {
  if (win) return;
  win = made;
  report.created = { size: made.getSize(), minimum: made.getMinimumSize() };
  made.webContents.on('console-message', (...args) => {
    const text = String(args[0]?.message ?? args[2] ?? '');
    const level = args[0]?.level ?? args[1];
    if ((level === 'error' || level === 3) && !/Autofill|favicon/.test(text)) report.notes.push(`Console: ${text.slice(0, 200)}`);
  });
  made.once('ready-to-show', () => setTimeout(() => void run().catch((err) => {
    report.failed = true;
    report.notes.push(err.stack);
    const done = () => finish(1);
    if (job.shots) picture(`${job.name}-FAILED`).then(done, done);
    else done();
  }), 50));
});

async function run() {
  report.minimum = win.getMinimumSize();
  // Out of sight, and allowed to be any size this display cannot show.
  win.setMinimumSize(400, 300);
  win.setPosition(job.at ?? 6000, 40);
  win.webContents.setBackgroundThrottling(false);
  await until(`document.querySelector('[data-nav-key="dashboard"]')`, 'the console', 20000);
  await js(`document.head.insertAdjacentHTML('beforeend', '<style>*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}</style>')`);
  if (job.uiLang) await js(`[...document.querySelectorAll('aside [role="radio"]')].find((b) => b.textContent.trim() === ${JSON.stringify(job.uiLang)})?.click()`);
  report.scale = await js('devicePixelRatio');
  // The window is never in front, and a page without the focus draws no focus ring: this tells the page that it has it.
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  await resize([1366, 768]);
  if (job.seed) await seed();
  for (const name of job.screens ?? []) {
    const start = Date.now();
    const before = report.checks.length;
    try {
      await SCREENS[name]();
      // A screen that was not there to measure is a failure, never a pass.
      if (report.checks.length === before) throw new Error('nothing was measured');
    } catch (err) {
      report.failed = true;
      report.notes.push(`${name}: ${err.stack}`);
      if (job.shots) await picture(`${job.name}-FAILED-${name}`).catch(() => undefined);
      await closeDialogs().catch(() => undefined);
    }
    (report.seconds ??= {})[name] = (Date.now() - start) / 1000;
  }
  finish(0);
}
