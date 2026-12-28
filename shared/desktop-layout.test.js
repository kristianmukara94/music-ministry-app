// What keeps the desktop console whole from a half-snapped window (960x640) to a 2560px monitor. Source-level checks; the pixels are measured
// in the running app by npm run test:layout (scripts/layout-audit.mjs).
// Run with: node --test shared/desktop-layout.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (rel) => readFileSync(root + rel, 'utf8').replace(/\r\n/g, '\n');
const screens = readdirSync(`${root}src`, { recursive: true }).map((f) => `src/${String(f).replaceAll('\\', '/')}`).filter((f) => f.endsWith('.tsx'));

test('the console window takes its smallest size from one place', () => {
  const main = read('electron/main.js');
  assert.match(main, /minWidth: OPERATOR_MIN\.width/);
  assert.match(main, /minHeight: OPERATOR_MIN\.height/);
  assert.match(main, /followDisplayMinimum\(win, screen\);/);
});

test('a tall dialog starts below the window buttons and ends inside the window', () => {
  const css = read('src/styles.css');
  assert.match(css, /@utility pt-title-bar \{[^}]*titlebar-area-height, ?46px/);
  assert.match(css, /@utility max-h-dialog \{[^}]*100dvh - env\(titlebar-area-height, ?46px\)/);
  for (const file of screens) {
    const source = read(file);
    // A share of the window's height (94vh) centred on it reaches up under the minimise, maximise and close buttons.
    assert.doesNotMatch(source, /max-h-\[(?:9\d|8[5-9])vh\]/, `${file}: use max-h-dialog`);
    if (source.includes('max-h-dialog')) assert.ok(source.includes('pt-title-bar'), `${file}: its backdrop needs pt-title-bar`);
  }
});

test('Find Lyrics keeps one row of tools: icons with names on a narrow window, words on a wide one', () => {
  const find = read('src/lyrics/find/FindLyrics.tsx');
  assert.match(find, /data-find-toolbar className="flex shrink-0 items-center/);
  for (const name of ['flSearch', 'flPaste', 'flCopy']) {
    assert.ok(find.includes(`aria-label={t('${name}')}`), name);
    assert.ok(find.includes(`<span className={WIDE_LABEL}>{t('${name}')}</span>`), name);
  }
  // The drawer's footer is outside its scrolling part, so Save is in view at any height.
  assert.match(read('src/lyrics/find/ImportSongDrawer.tsx'), /<footer className="flex shrink-0/);
});

test('the Chord Editor shows both halves from 1100px, and one at a time below it', () => {
  const editor = read('src/lyrics/chords/ChordEditorModal.tsx');
  assert.match(editor, /min-\[1100px\]:grid-cols-2/);
  assert.match(editor, /data-chord-pane=\{id\} aria-selected=\{pane === id\}/);
  assert.match(editor, /pane === 'edit' \? '' : 'max-\[1099px\]:hidden'/);
  assert.match(editor, /pane === 'preview' \? '' : 'max-\[1099px\]:hidden'/);
  const strings = read('shared/lyrics-i18n.js');
  assert.equal(strings.match(/ceTabEdit:/g)?.length, 3);
  assert.equal(strings.match(/ceTabPreview:/g)?.length, 3);
});

test('a song row shows its whole title, so two songs of one name are told apart by their numbers', () => {
  const row = read('src/lyrics/SongRow.tsx');
  assert.match(row, /title=\{h\.title\} className="line-clamp-2/);
  assert.ok(row.indexOf('actions.chords(h.id)') > row.indexOf("t('stanzaCount'"), 'the buttons are under the title, not beside it');
});

test('every field and every button in a clipped group shows the keyboard focus', () => {
  const css = read('src/styles.css');
  // Outside the layers and after the theme, so outline-none on a field cannot switch it off.
  assert.match(css, /\n:is\(input:not\([^)]*\), select, textarea\):not\(\.own-focus\):focus-visible \{\n  outline: 2px solid var\(--color-accent\);/);
  assert.match(css, /@utility focus-inset \{\n  &:focus-visible \{\n    outline: 2px solid currentColor;\n    outline-offset: -2px;/);
  for (const file of screens) {
    read(file).split('\n').forEach((line, i) => {
      if (!line.includes('focus-visible:outline-none') || line.includes('focus-inset')) return;
      assert.match(line, /focus-visible:(ring|border)|focus:(ring|border)/, `${file}:${i + 1} hides the focus outline and draws no ring: use focus-inset`);
    });
  }
});

test('the buttons an operator presses during a service are at least 36px high', () => {
  assert.match(read('src/operator/TopBar.tsx'), /tone\.size \?\? 'h-9'/);
  assert.match(read('src/operator/TopBar.tsx'), /const SEGMENT_SIZE = 'h-9';/);
  assert.match(read('src/components/LiveButton.tsx'), /inline-flex h-9 /);
  for (const file of ['src/lyrics/SongRow.tsx', 'src/lyrics/LiveQuickControls.tsx', 'src/golive/console/styles.ts', 'src/golive/console/TransportBar.tsx']) assert.doesNotMatch(read(file), /(?<![\w-])(h|size)-8\b/, file);
});
