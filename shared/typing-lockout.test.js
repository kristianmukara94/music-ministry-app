// The typing lockout on Windows (all fields deaf to the keyboard while clicks still work). Covers: the shared typing checks, the presentation
// hotkeys standing down while a field has the focus, no native alert/confirm/prompt left in the app (they leave Chromium without the keyboard
// on Windows when they close), the app's own dialog guarding the keys while it is up, and the click-to-recover guard being installed only
// where the operator types. Synthetic data only. Run with: node --test shared/typing-lockout.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { editableTargetOf, isTypingKeyEvent, isTypingTarget, needsFocusRecovery } from './typing-target.js';
import { consoleKeyAction } from './stage-cue.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

/**
 * A stand-in DOM element. `closest(selector)` answers from `inside`: the element itself when it matches its own tag, else the listed ancestor
 * whose selector part matches.
 */
function el(tagName, { type, isContentEditable = false, disabled = false, inside = null, contains = () => false } = {}) {
  const node = { tagName, type, isContentEditable, disabled, contains };
  node.closest = (selector) => {
    const parts = selector.split(',').map((s) => s.trim());
    const own = tagName.toLowerCase();
    if (parts.includes(own)) return node;
    if (isContentEditable && parts.some((p) => p.startsWith('[contenteditable'))) return node;
    return inside && parts.some((p) => inside.matches(p)) ? inside.node : null;
  };
  return node;
}

test('isTypingTarget: inputs, textareas, selects and editable elements are typing targets; buttons and the page are not', () => {
  assert.equal(isTypingTarget(el('INPUT', { type: 'text' })), true);
  assert.equal(isTypingTarget(el('TEXTAREA')), true);
  assert.equal(isTypingTarget(el('SELECT')), true);
  assert.equal(isTypingTarget(el('DIV', { isContentEditable: true })), true);
  const editor = el('DIV', { isContentEditable: true });
  assert.equal(isTypingTarget(el('SPAN', { inside: { matches: (p) => p.startsWith('[contenteditable'), node: editor } })), true, 'inside an editor');
  assert.equal(isTypingTarget(el('BUTTON')), false);
  assert.equal(isTypingTarget(el('BODY')), false);
  assert.equal(isTypingTarget(null), false);
  assert.equal(isTypingTarget('input'), false);
  assert.equal(isTypingKeyEvent({ target: el('INPUT', { type: 'search' }) }), true);
  assert.equal(isTypingKeyEvent({ target: el('DIV') }), false);
  assert.equal(isTypingKeyEvent(null), false);
});

test('the live console keys (B, L, H, E) stand down in the song search, the lyric editor and plan fields', () => {
  for (const target of [el('INPUT', { type: 'search' }), el('TEXTAREA'), el('INPUT', { type: 'text' }), el('DIV', { isContentEditable: true })]) {
    for (const key of ['b', 'l', 'h', 'e']) assert.equal(consoleKeyAction({ key, target }), null, `${key} in ${target.tagName}`);
  }
  assert.notEqual(consoleKeyAction({ key: 'b', target: el('DIV') }), null, 'outside a field the key still works');
});

test('editableTargetOf: the field a click landed in, or null for controls that take no typing', () => {
  const input = el('INPUT', { type: 'text' });
  assert.equal(editableTargetOf(input), input);
  const area = el('TEXTAREA');
  assert.equal(editableTargetOf(area), area);
  const editor = el('DIV', { isContentEditable: true });
  assert.equal(editableTargetOf(editor), editor);
  assert.equal(editableTargetOf(el('INPUT', { type: 'checkbox' })), null);
  assert.equal(editableTargetOf(el('INPUT', { type: 'range' })), null);
  assert.equal(editableTargetOf(el('INPUT', { type: 'text', disabled: true })), null);
  assert.equal(editableTargetOf(el('BUTTON')), null);
  assert.equal(editableTargetOf(null), null);
});

test('needsFocusRecovery: only when the page lost the keyboard or the click did not land the focus in the field', () => {
  const field = el('INPUT', { type: 'text' });
  assert.equal(needsFocusRecovery({ target: field, activeElement: field, documentHasFocus: true }), false, 'the normal case');
  assert.equal(needsFocusRecovery({ target: field, activeElement: field, documentHasFocus: false }), true, 'Windows kept the keyboard from the page');
  assert.equal(needsFocusRecovery({ target: field, activeElement: el('BODY'), documentHasFocus: true }), true, 'the focus did not land');
  assert.equal(needsFocusRecovery({ target: field, activeElement: el('BODY'), documentHasFocus: true, defaultPrevented: true }), false, 'a handler kept the focus away on purpose');
  const child = el('SPAN');
  const editor = el('DIV', { isContentEditable: true, contains: (n) => n === child });
  assert.equal(needsFocusRecovery({ target: editor, activeElement: child, documentHasFocus: true }), false, 'focus inside the editor');
  assert.equal(needsFocusRecovery({ target: null, activeElement: null, documentHasFocus: false }), false);
});

/** The part of `file` from `from` to `to` (after `from`), which must both be there. */
function slice(file, from, to) {
  const text = read(file);
  const start = text.indexOf(from);
  assert.ok(start >= 0, `${file}: ${from}`);
  const end = text.indexOf(to, start);
  assert.ok(end > start, `${file}: ${to}`);
  return text.slice(start, end);
}

const FIELD_CHECK = /closest\??\.?\(\s*'input(?::not\(\[type="checkbox"\]\))?, textarea, select, \[contenteditable="true"\]'\)|isTextEntry\(|isTypingTarget\(/;

// Each global presentation hotkey handler: where it starts and ends in its file, and the step that acts on the projector or the page. The
// field check must come before that step, so a key typed in a field never runs it (or calls preventDefault for it).
const HOTKEY_HANDLERS = [
  ['src/operator/OperatorApp.tsx', 'function useGlobalHotkeys', "window.addEventListener('keydown', onKey);", ['runShortcut(shortcut)', 'stepQueue(', "dispatch({ type: 'projector/step'"]],
  ['src/lyrics/LiveQuickControls.tsx', 'const onKey = (e: KeyboardEvent)', "window.addEventListener('keydown', onKey);", ["dispatch({ type: 'projector/blackout' })", "dispatch({ type: 'projector/clear' })"]],
  ['src/praise-worship/useQuickLiveController.ts', 'const onKey = (e: KeyboardEvent)', "window.addEventListener('keydown', onKey, true);", ['act();']],
  ['src/lyrics/SongLyrics.tsx', '// Keyboard: Space or Down steps', "window.addEventListener('keydown', onKey);", ['pick(cue + 1)', 'takeLive()']],
  ['src/rosary/RosaryDeck.tsx', '// Hotkeys: Space and Right advance', "window.addEventListener('keydown', onKey);", ['stepSlide(1)', 'take()']],
  ['src/whiteboard/UnifiedDeckView.tsx', 'stepKeys.current = (e) =>', 'useEffect(', ['showIndex(']],
  ['src/whiteboard/UnifiedDeckView.tsx', 'selectionKeys.current = (e) =>', 'const stepKeys', ['e.preventDefault()']],
  ['src/lectionary/LectionaryDeck.tsx', '// Enter (Shift+Enter to skip the safety press)', "window.addEventListener('keydown', onKey);", ['takeLive(e.shiftKey)', 'keys.current.goTo(']],
  ['src/components/LiveStageCanvas.tsx', 'export function useChipKeys', "window.addEventListener('keydown', onKey);", ['onSelect(target)']],
  ['src/components/useDeleteSlideKey.ts', 'export function useDeleteSlideKey', "window.addEventListener('keydown', onKey);", ['run();']],
  ['src/notes/NotesPrayersView.tsx', '// Ctrl+Shift+S stages and Ctrl+Enter', "window.addEventListener('keydown', onKey);", ['keys.current.step(']],
  ['src/bible/BibleDeck.tsx', '// Pressing / from anywhere outside a field', "window.addEventListener('keydown', onKey);", ['searchRef.current?.focus()']],
  ['src/golive/QuickLivePreview.tsx', 'const onKey = (e: KeyboardEvent)', "window.addEventListener('keydown', onKey, true);", ['act();']],
  ['src/golive/fullscreen.ts', 'const onKey = (e: KeyboardEvent)', "window.addEventListener('keydown', onKey);", ['exitGoLiveFullscreen();']],
  ['shared/stage-cue.js', 'export function consoleKeyAction', '/** The key legend', ['CONSOLE_KEYS[']],
];

test('every global presentation hotkey checks for a text field before it acts or calls preventDefault', () => {
  for (const [file, from, to, actions] of HOTKEY_HANDLERS) {
    const body = slice(file, from, to);
    const guard = body.search(FIELD_CHECK);
    assert.ok(guard >= 0, `${file} (${from}) has no text-field check`);
    for (const action of actions) {
      const at = body.indexOf(action);
      assert.ok(at >= 0, `${file}: ${action}`);
      assert.ok(guard < at, `${file}: the text-field check comes before ${action}`);
    }
  }
});

test('the Media Studio keys and the shortcut capture leave text fields alone', () => {
  const studio = read('src/media/MediaStudioModal.tsx');
  assert.match(studio, /const typing = isTypingTarget\(e\.target\);/);
  for (const key of ["e.key === '['", "e.key === ']'", "e.key === ' '"]) assert.match(studio, new RegExp(`!typing && ${key.replace(/[[\]]/g, '\\$&')}`));
  // While a shortcut waits for its key every key is swallowed, so the capture ends as soon as a text field takes the focus any way at all.
  const capture = read('src/operator/KeyboardMap.tsx');
  assert.match(capture, /const onFocusIn = \(e: FocusEvent\) => \{\n\s+if \(isTypingTarget\(e\.target\) && !\(e\.target as Element\)\.closest\?\.\('\[data-rebinding\]'\)\) stopCapture\(\);/);
  assert.match(capture, /window\.addEventListener\('focusin', onFocusIn, \{ capture: true \}\);/);
  assert.match(capture, /window\.removeEventListener\('focusin', onFocusIn, \{ capture: true \}\);/);
});

/** Every non-test source file under `dir`. */
function sources(dir) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(rel));
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name) && !/\.test\.|\.d\.ts$/.test(entry.name)) out.push(rel);
  }
  return out;
}

test('no native alert, confirm or prompt is left in src/ or shared/', () => {
  const allowed = new Set([path.join('src', 'system', 'focusRecovery.ts')]);
  const native = /(?<![\w.$])(?:window\.)?(?:alert|confirm|prompt)\s*\(/;
  const found = [];
  for (const file of [...sources('src'), ...sources('shared')]) {
    if (allowed.has(file)) continue;
    read(file)
      .split('\n')
      .forEach((line, i) => {
        // Comments and strings that only mention the words are fine; a call is not.
        const code = line.replace(/\/\/.*$/, '').replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''");
        if (native.test(code) || /window\.(alert|confirm|prompt)\b/.test(code)) found.push(`${file}:${i + 1}: ${line.trim()}`);
      });
  }
  assert.deepEqual(found, []);
});

test('the app dialog guards every key while it is up, and is mounted where the operator types', () => {
  const dialog = read('src/components/AppDialog.tsx');
  // Added at import, in the capture phase, so it runs before every other window listener.
  assert.match(dialog, /\nif \(typeof window !== 'undefined'\) \{\n\s+window\.addEventListener\('keydown', guardKeys, true\);\n\s+window\.addEventListener\('keyup', guardKeys, true\);\n\}/);
  assert.match(dialog, /e\.stopImmediatePropagation\(\);/);
  assert.match(dialog, /role="alertdialog"\n\s+aria-modal="true"/, 'other hotkeys already stand down under [aria-modal="true"]');
  assert.match(dialog, /bg-surface/, 'opaque, for the theme contrast engine');

  const app = read('src/App.tsx');
  assert.ok(app.indexOf("import { AppDialogHost } from './components/AppDialog';") < app.indexOf('export function App()'));
  assert.match(app, /<EditorWindow slideId=\{Number\(editorSlide\[1\]\)\} \/>\n\s+<AppDialogHost \/>/);
  assert.match(app, /<OperatorApp \/>\n\s+<AppDialogHost \/>/);
});

test('the click-to-recover guard runs in the console and the slide editor, never in an output window', () => {
  const app = read('src/App.tsx');
  assert.match(app, /const OUTPUT_ROUTES = new Set\(\['projector', 'preview', 'cast-projector', 'cast-stage', 'failover', 'lower-third', 'pdf-converter', 'thumbnailer'\]\);/);
  assert.match(app, /if \(editorSlide \|\| !OUTPUT_ROUTES\.has\(route\)\) installFocusRecovery\(\);/);
  // Every route App switches on, other than the console's default, is an output window.
  const routes = [...app.matchAll(/case '([^']+)':/g)].map((m) => m[1]);
  assert.ok(routes.length > 0);
  for (const route of routes) assert.ok(app.includes(`'${route}'`) && new RegExp(`OUTPUT_ROUTES = new Set\\(\\[[^\\]]*'${route}'`).test(app), route);

  const guard = read('src/system/focusRecovery.ts');
  assert.match(guard, /window\.addEventListener\(\n\s+'mousedown',/);
  assert.match(guard, /editableTargetOf\(e\.target\)/);
  assert.match(guard, /bridge\.system\n\s+\.ensureFocus\(\)/);
});
