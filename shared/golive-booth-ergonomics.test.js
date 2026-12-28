import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GOLIVE_LANGS, goLiveT } from './golive-i18n.js';

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('the new console labels exist in every language', () => {
  for (const lang of GOLIVE_LANGS) {
    for (const key of ['consoleCurrentSlide', 'consoleNextSlide', 'consoleMiniDockLeft', 'consoleMiniDockRight', 'consoleWhiteboard', 'consoleWhiteboardTip']) {
      const text = goLiveT(lang, key);
      assert.ok(text && text !== key, `${lang}.${key}`);
    }
  }
});

test('monitor headers keep a short title and a counter pill, so the title never truncates', () => {
  const src = read('golive/console/StageMonitors.tsx');
  assert.match(src, /consoleCurrentSlide/);
  assert.match(src, /consoleNextSlide/);
  assert.match(src, /data-slide-counter/);
  assert.doesNotMatch(src, /min-w-0 truncate text-(accent|muted)`\}>\{t\('console(Program|Preview)'\)/);
});

test('the transport bar has a Whiteboard pill that opens and scrolls to the Whiteboard card', () => {
  assert.match(read('golive/console/TransportBar.tsx'), /onClick=\{revealWhiteboard\}/);
  const card = read('golive/WhiteboardCard.tsx');
  assert.match(card, /onRevealWhiteboard/);
  assert.match(card, /setDrawerOpen\(true\)/);
  assert.match(card, /scrollIntoView/);
});

test('the mini screen flips corners, remembers the side, and publishes its height as bottom clearance for the console', () => {
  const src = read('golive/console/FloatingProgram.tsx');
  assert.match(src, /data-dock-toggle/);
  assert.match(src, /localStorage\.setItem\(SIDE_KEY/);
  assert.match(src, /--floating-program-h/);
  assert.match(src, /data-\[dock-side=left\]:left-/);
  assert.match(read('golive/GoLiveConsole.tsx'), /var\(--floating-program-h,0px\)/);
});

test('a short screen tightens the console bar, the badges strip and the header timer', () => {
  assert.match(read('golive/GoLiveConsole.tsx'), /short:p-3/);
  assert.match(read('golive/console/BroadcastHeader.tsx'), /short:flex-row/);
  assert.match(read('golive/GoLiveConsole.tsx'), /short:py-0\.5/);
  assert.match(read('golive/EdidLockBadge.tsx'), /short:h-7/);
});

test('Force Failover and Project Stanza are 36px at every window size, and Force Failover stands apart from the pill beside it', () => {
  const force = read('golive/WatchdogBadge.tsx').match(/aria-keyshortcuts="Control\+Shift\+B"\s+className=\{`([^`$]*)/)?.[1];
  assert.match(force ?? '', /\bh-9\b.*\bxl:ml-3\b/);
  assert.doesNotMatch(force ?? '', /short:h-/);
  const project = read('lyrics/SongLyrics.tsx').match(/aria-label=\{`\$\{t\('projectStanza'\)\}[^\n]*\s+className="([^"]*)"/)?.[1];
  assert.match(project ?? '', /\bh-9\b/);
  assert.doesNotMatch(project ?? '', /short:h-/);
});

test('the live buttons of the floating panels are 36px, and only their window buttons are smaller', () => {
  for (const [file, labels] of [['golive/console/FloatingProgram.tsx', ['Back', 'Next', 'Edit', 'Blackout']], ['operator/LiveDock.tsx', ['Back', 'Next', 'Blackout']]]) {
    const src = read(file);
    assert.doesNotMatch(src.match(/const LIVE = '([^']*)'/)?.[1] ?? '!h-', /!h-/, file);
    for (const label of labels) assert.match(src, new RegExp(`\\$\\{LIVE\\}\`\\}\\s*>\\s*\\{t\\('consoleMini${label}'\\)\\}`), `${file}: ${label}`);
  }
  const panel = read('operator/PreviewPanel.tsx');
  assert.match(panel, /const STEP = 'inline-flex h-9 /);
  assert.match(panel, /<footer className="flex h-12 /);
  // The Staged / Live switch clips what overflows it, so its two buttons draw their focus ring inside.
  const views = panel.slice(panel.indexOf('aria-label="Preview view"'), panel.indexOf('{blackout && !staging'));
  assert.equal(views.match(/className=\{`focus-inset /g)?.length, 2);
});

test('taking a song out of the setlist has no undo, so its button stays small and clear of the row and the move arrows', () => {
  const remove = read('lyrics/SongLyrics.tsx').match(/onClick=\{\(\) => removeFromSetlist\(i\)\}[^\n]*className="([^"]*)"/)?.[1];
  assert.match(remove ?? '', /\bml-2\b/);
  assert.match(remove ?? '', /\bsize-[78]\b/);
});
