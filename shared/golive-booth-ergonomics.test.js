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
  assert.match(read('golive/WatchdogBadge.tsx'), /short:h-7/);
});
