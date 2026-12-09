// The interface type: Inter and one type scale for every control, with slides kept on the face and sizes they had before. A slide with no
// font of its own inherits the face around it, and the fitters and the line balancer measure that face, so a slide surface that lost
// .slide-face would wrap and page differently. Run with: node --test shared/ui-typography.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const css = read('src/styles.css');

/** The body of the first `selector { … }` block in styles.css. */
function block(selector) {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} is in styles.css`);
  return css.slice(at, css.indexOf('\n  }', at) + 4);
}

const ARCHIVO = '"Archivo Variable", "Segoe UI", system-ui, sans-serif';

test('the interface is Inter, with Archivo kept as the display face', () => {
  const theme = block('@theme');
  assert.match(theme, /--font-sans: "Inter Variable", "Segoe UI", system-ui, sans-serif;/);
  assert.ok(theme.includes(`--font-display: ${ARCHIVO};`));
  assert.match(css, /@import "@fontsource-variable\/inter\/wght\.css";/, 'Inter is bundled, never fetched');
  assert.match(css, /@import "@fontsource-variable\/archivo\/wdth\.css";/, 'Archivo stays bundled for the slides and the titles');
  // condensed only narrows the face it is given, so a slide's announcements title is unchanged; interface labels pair it with font-display.
  assert.match(block('@utility condensed'), /\{\s*font-stretch: 72%;\s*\}/);
  assert.match(read('src/operator/OperatorApp.tsx'), /font-display condensed/);
  assert.match(read('src/whiteboard/UnifiedDeckView.tsx'), /font-display condensed/);
});

test('one type scale: 11 / 12.5 / 14 / 15 / 18px, each with a whole-pixel line height', () => {
  const theme = block('@theme');
  const scale = { xs: [11, 16], sm: [12.5, 18], base: [14, 20], md: [15, 22], lg: [18, 26] };
  for (const [step, [size, leading]] of Object.entries(scale)) {
    assert.ok(theme.includes(`--text-${step}: ${size}px;`), `text-${step} is ${size}px`);
    assert.ok(theme.includes(`--text-${step}--line-height: calc(${leading} / ${size});`), `text-${step} sits on a ${leading}px line`);
  }
  assert.match(theme, /--font-weight-extrabold: 700;/);
  assert.match(theme, /--font-weight-black: 800;/);
});

test('.slide-face puts back the slide face and every token Tailwind had before', () => {
  const face = block('  .slide-face');
  assert.ok(face.includes(`--font-sans: ${ARCHIVO};`), 'the exact Archivo stack the slides inherited');
  assert.match(face, /font-family: var\(--font-sans\);/);
  for (const reset of [
    '--text-xs: 0.75rem;', '--text-xs--line-height: calc(1 / 0.75);',
    '--text-sm: 0.875rem;', '--text-sm--line-height: calc(1.25 / 0.875);',
    '--text-base: 1rem;', '--text-base--line-height: 1.5;',
    '--text-lg: 1.125rem;', '--text-lg--line-height: calc(1.75 / 1.125);', '--text-lg--letter-spacing: initial;',
    '--text-md--letter-spacing: initial;',
    '--font-weight-extrabold: 800;', '--font-weight-black: 900;',
  ]) {
    assert.ok(face.includes(reset), reset);
  }
  // Every interface token the theme changes is put back inside a slide.
  for (const [, name] of block('@theme').matchAll(/^\s*(--text-[a-z]+(?:--[a-z-]+)?|--font-weight-[a-z]+|--font-sans):/gm)) {
    assert.ok(face.includes(`${name}:`), `${name} is reset in .slide-face`);
  }
});

test('the output windows take .slide-face on the whole page, before the first render', () => {
  const app = read('src/App.tsx');
  const routes = /const SLIDE_WINDOW_ROUTES = new Set\(\[([^\]]+)\]\);/.exec(app);
  assert.ok(routes, 'App.tsx names the slide windows');
  for (const route of ['projector', 'preview', 'cast-projector', 'cast-stage', 'failover', 'lower-third']) {
    assert.ok(routes[1].includes(`'${route}'`), `${route} keeps the slide face`);
  }
  assert.match(app, /if \(SLIDE_WINDOW_ROUTES\.has\(route\)\) document\.documentElement\.classList\.add\('slide-face'\);/);
});

test('every slide renderer and slide preview carries .slide-face', () => {
  const roots = {
    'src/output/ProjectorView.tsx': 2, // the projector stage and FramePreview
    'src/praise-worship/PwSlideFace.tsx': 3, // rootClass (both branches) and the picture slide
    'src/output/LowerThirdView.tsx': 7, // each band template, both stage wrappers and the window
    'src/output/WelcomeScreen.tsx': 1,
    'src/output/CountdownFace.tsx': 1,
    'src/output/NoteCallout.tsx': 1,
    'src/output/SanctuaryAlertOverlay.tsx': 1,
  };
  for (const [file, count] of Object.entries(roots)) {
    const uses = read(file).match(/\bslide-face\b/g) ?? [];
    assert.ok(uses.length >= count, `${file}: ${uses.length} of ${count} roots`);
  }
});

test('any component that declares a slide container or sizes in container units carries .slide-face', () => {
  // Files that only size a box around ProjectorView or FramePreview, which carry the class themselves.
  const wrappersOnly = new Set(['src/operator/PreviewPanel.tsx']);
  const walk = (dir) => readdirSync(join(root, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    return statSync(join(root, rel)).isDirectory() ? walk(rel) : rel.endsWith('.tsx') ? [rel] : [];
  });
  const missing = walk('src').filter((file) => {
    if (wrappersOnly.has(file)) return false;
    const source = read(file);
    const slideLike = /(?:\d|\})cq(?:w|h|min|max)\b|container-type:|containerType:/.test(source);
    return slideLike && !/\bslide-face\b/.test(source);
  });
  assert.deepEqual(missing, [], 'these draw slide text in container units without .slide-face');
});
