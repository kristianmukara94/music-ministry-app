// The 1366x768 laptop pass at 100% and 125% Windows scaling (about 1093x614): the icon-rail sidebar, the top bar below 1280px, the Rosary deck,
// the Lectionary editor, the live mini screen on the liturgy pages, and Quick Jump. Source-level checks; the pixel budget behind them was
// measured in the running app at 1366x768, 1093x614 and 1024x576.
// Run with: node --test shared/booth-laptop-ui.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

test('the sidebar folds between 220px and a 56px icon rail, and the rail drops what cannot fit it', () => {
  const side = read('src/operator/Sidebar.tsx');
  assert.match(side, /collapsed \? 'w-\[56px\]' : 'w-\[220px\]'/);
  assert.match(side, /title=\{`\$\{collapsed \? 'Expand sidebar' : 'Collapse sidebar'\} \(Ctrl\+B\)`\}/);
  // The emblem shrinks to the rail, the output chips stack, and the language switch (three buttons) is left out.
  assert.match(side, /collapsed \? 'size-9' :/);
  assert.match(side, /collapsed \? 'flex-col items-center gap-x-0!'/);
  assert.match(side, /\{!collapsed && \(\s+<div className="flex items-center gap-3 rounded-lg px-3 py-1 text-base font-medium text-fg\/85 short:py-0\.5 short:text-sm">\s+<Languages/);
  // The fold is saved, so the booth opens the way it was left.
  assert.match(read('src/state/ui.ts'), /partialize: \(\{ lang, region, collapsed,/);
});

test('the top bar gives its labels up for icons below 1280px, and keeps their names', () => {
  const bar = read('src/operator/TopBar.tsx');
  assert.match(bar, /trim\?: boolean;/);
  assert.match(bar, /const name = givenName \?\? \(trim && compact === undefined \? label : undefined\);/);
  assert.match(bar, /trim \? 'contents max-\[1279px\]:hidden' : 'contents'/);
  for (const control of ['icon={Megaphone} label={t(\'top.announcements\')} trim', "icon={Tag} label={t('top.lowerThird')} trim", "compact={t('top.welcomeShort')} trim"]) {
    assert.ok(bar.includes(control), control);
  }
  assert.match(bar, /<span className="max-\[1279px\]:hidden">\{t\('top\.lowerThird'\)\}<\/span>/);
  assert.match(bar, /max-\[1279px\]:px-1\.5/);
});

test('the Rosary keeps its controls and its stage buttons in view on a 768px (or 614px) window', () => {
  const deck = read('src/rosary/RosaryDeck.tsx');
  // Two columns from 1000px, not 1280px, so 125% scaling does not stack the four cards above the prayer.
  assert.match(deck, /min-\[1000px\]:grid-cols-\[15rem_minmax\(0,1fr\)\] xl:grid-cols-\[18rem_minmax\(0,1fr\)\]/);
  // The column is as tall as the window; Sections alone scrolls inside its card.
  assert.match(deck, /min-\[1000px\]:sticky min-\[1000px\]:top-2 min-\[1000px\]:max-h-\[calc\(100vh-11rem\)\]/);
  assert.match(deck, /data-testid="rosary-sections"/);
  assert.match(deck, /min-h-0 flex-col gap-0\.5 min-\[1000px\]:overflow-y-auto/);
  assert.match(deck, /const SIDE_CARD = `\$\{SIDE_CARD_BASE\} shrink-0`;/);
  assert.match(deck, /\$\{SIDE_CARD_BASE\} flex min-h-\[7\.5rem\] min-w-0 shrink flex-col/);
  // Previous, Next, Take Live, Reset and Style stay at the bottom of the window while the stage scrolls.
  assert.match(deck, /data-testid="rosary-actions"\s+className="sticky bottom-0 z-10/);
  // Style is a popover over the stage, not a drawer that pushes the buttons down.
  assert.ok(!deck.includes('<details'));
  assert.match(deck, /id="rosary-style-popover"[\s\S]*?absolute bottom-full/);
  assert.match(deck, /max-h-\[min\(60vh,26rem\)\]/);
});

test('the Rosary lights the button a key press lands on', () => {
  const deck = read('src/rosary/RosaryDeck.tsx');
  assert.match(deck, /const FLASH_MS = 220;/);
  const keys = deck.slice(deck.indexOf('const onKey = (e: KeyboardEvent) => {\n      if (useUi.getState().paletteOpen) return;'));
  assert.match(keys, /pulse\('next'\);\n\s+stepSlide\(1\);/);
  assert.match(keys, /pulse\('prev'\);\n\s+stepSlide\(-1\);/);
  assert.match(keys, /pulse\('take'\);\n\s+take\(\);/);
  assert.match(deck, /flash === 'prev' \? FLASHED/);
  assert.match(deck, /flash === 'next' \? FLASHED/);
  // Typing in the style popover is not a step.
  assert.match(keys, /\[data-rosary-style\]/);
});

test('the Lectionary reading text is set in the interface font at 14px and a 1.55 line height', () => {
  const deck = read('src/lectionary/LectionaryDeck.tsx');
  const field = deck.slice(deck.indexOf('id="lect-text"'), deck.indexOf('id="lect-text"') + 1800);
  assert.match(field, /font-sans text-\[14px\] leading-\[1\.55\]/);
  assert.doesNotMatch(field, /font-mono/);
  // The slot list stays beside the editor from 1000px; the preview stacks under the text until 2xl.
  assert.match(deck, /min-\[1000px\]:grid-cols-\[300px_minmax\(0,1fr\)\] xl:grid-cols-\[340px_minmax\(0,1fr\)\]/);
  assert.match(deck, /grid-cols-1 gap-5 2xl:grid-cols-\[minmax\(0,1\.6fr\)_minmax\(0,1fr\)\]/);
  // The action bar stays pinned, and Ctrl+S saves even from the text box.
  assert.match(deck, /sticky bottom-0 z-10 -mx-5 -mb-5 mt-auto/);
  assert.match(deck, /\(e\.ctrlKey \|\| e\.metaKey\) \|\| e\.key\.toLowerCase\(\) !== 's'|!\(e\.ctrlKey \|\| e\.metaKey\) \|\| e\.key\.toLowerCase\(\) !== 's'/);
});

test('the live mini screen docks on the liturgy pages only, above their action bars, and steps aside for what would cover it', () => {
  const dock = read('src/operator/LiveDock.tsx');
  assert.match(dock, /LIVE_DOCK_VIEWS: readonly ViewKey\[\] = \['rosary', 'lectionary', 'bible', 'lyrics', 'notes'\]/);
  assert.match(dock, /live\.outputs\.projector && live\.projector\.live\.kind !== 'idle'\) \|\| live\.pw\?\.onAir === true \|\| massShowing\(live\)/);
  assert.match(dock, /previewOpen \|\| quickLive \|\| dialog \|\| paletteOpen \|\| fullscreen\) return null/);
  assert.match(dock, /DEFAULT_OFFSET = \{ right: 64, bottom: 96 \}/);
  assert.match(dock, /onClick=\{\(\) => goToView\('goLive'\)\}/);
  assert.match(dock, /data-no-drag-scroll/);
  assert.match(dock, /liveDockHidden/);
  const app = read('src/operator/OperatorApp.tsx');
  assert.match(app, /<LiveDock \/>/);
  // The Go Live console keeps its own floating Program; the dock never mounts there.
  assert.ok(!dock.includes("'goLive',"));
});

test('Ctrl+K Quick Jump reaches songs, reading slots and Rosary sections, and the page keys reach the three liturgy pages', () => {
  const palette = read('src/operator/CommandPalette.tsx');
  assert.match(palette, /bridge\.lyrics\.listHymns\(\{\}\)/);
  assert.match(palette, /pendingFocus: \{ kind: 'hymn', id: h\.id \}/);
  assert.match(palette, /READING_TYPES\.map/);
  assert.match(palette, /pendingFocus: \{ kind: 'reading', date, readingType: type \}/);
  assert.match(palette, /pendingFocus: \{ kind: 'rosary', section: j\.section \}/);
  assert.match(read('src/rosary/RosaryDeck.tsx'), /pendingJump\?\.kind !== 'rosary'/);
  assert.match(read('src/state/ui.ts'), /\{ kind: 'rosary'; section: string \}/);
});

test('the Liturgical Content Hub locks to a laptop-height window: one header line, three scrolling columns, an unclipped dock', () => {
  const hub = read('src/notes/NotesPrayersView.tsx');
  assert.match(hub, /const LAPTOP_QUERY = '\(max-height: 860px\)';/);
  // Title, the three sections with their counts, and Add new entry share one line.
  assert.match(hub, /\{lap && sectionTabs\}/);
  assert.match(hub, /\{!lap && sectionTabs\}/);
  // The list, Content and the projection scroll inside their own cards; the page does not.
  assert.match(hub, /flex min-h-0 w-full min-w-0 max-w-full flex-1 flex-col gap-2 overflow-hidden px-4 pb-2/);
  assert.match(hub, /grid-cols-\[minmax\(11rem,13rem\)_minmax\(0,1fr\)_minmax\(0,24rem\)\]/);
  assert.match(hub, /absolute inset-0/);
  // The preview is followed by its pagination, then the theme chips, so the pages stay above the fold.
  assert.match(hub, /\{lap && themeRow\}/);
  // The dock stays on one row at laptop width: Plan shrinks (min-w-0) while the action buttons keep their size.
  assert.match(hub, /shrink-0 flex-nowrap items-center gap-2 border-t/);
  // Up/Down step the list, Left/Right the slides, never while typing.
  assert.match(hub, /e\.key === 'ArrowUp' \|\| e\.key === 'ArrowDown'/);
  assert.match(hub, /keys\.current\.row\(e\.key === 'ArrowUp' \? -1 : 1\)/);
});

test('Alt+8 opens the Liturgical Content Hub and the live mini screen follows onto it', () => {
  assert.match(read('shared/sidebar-nav.js'), /rosary: 7, notes: 8/);
  assert.match(read('shared/shortcuts.js'), /'Alt\+7', 'Alt\+8'/);
  assert.match(read('src/operator/LiveDock.tsx'), /LIVE_DOCK_VIEWS: readonly ViewKey\[\] = \['rosary', 'lectionary', 'bible', 'lyrics', 'notes'\]/);
});
