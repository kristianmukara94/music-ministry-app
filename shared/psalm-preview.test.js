// The Responsorial Psalm response editor and the Live preview: what is staged while a response is typed, saved and cancelled, through
// src/planner/routing.ts (bundled with the desktop bridge stubbed and the real live reducer). Synthetic text only.
// Run with: node --test shared/psalm-preview.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { initialLiveState, liveReducer } from './live.js';
import { missingPsalmResponse } from './preview-bar.js';

const PSALM = 'Responsorial Psalm';
const DATE = '2026-01-04';
const CITATION = 'Sample Psalm 1:1–4';
const RESPONSE = 'Sample psalm response line.';
const dir = mkdtempSync(join(tmpdir(), 'psalm-preview-'));
const world = (globalThis.__preview = { row: null, state: null, ui: null, reduce: liveReducer });
let routing;

const STUBS = {
  bridge: `export const bridge = new Proxy({ lectionary: { getDay: async (date) => ({ date, seasonInfo: '', readings: [globalThis.__preview.row] }) } }, {
    get: (own, name) => own[name] ?? new Proxy({}, { get: () => () => () => {} }),
  });`,
  store: `const w = globalThis.__preview;
    export const dispatch = (action) => { w.state = w.reduce(w.state, action); };
    export const useLive = Object.assign(() => undefined, { getState: () => ({ state: w.state }), subscribe: () => () => {} });`,
  ui: `const w = globalThis.__preview;
    export const setUi = (patch) => { Object.assign(w.ui, patch); };
    export const useUi = Object.assign(() => undefined, { getState: () => w.ui, setState: setUi, subscribe: () => () => {} });`,
};

before(async () => {
  const outfile = join(dir, 'routing.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('../src/planner/routing.ts', import.meta.url))],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    plugins: [
      {
        name: 'stubs',
        setup(b) {
          b.onResolve({ filter: /\/state\/ui$/ }, () => ({ path: 'ui', namespace: 'stub' }));
          b.onResolve({ filter: /\/live\/(bridge|store)$|^\.\/(bridge|store)$/ }, (args) =>
            /[\\/]src[\\/]live([\\/]|$)/.test(`${args.resolveDir}/${args.path}`) || /\/live\//.test(args.path)
              ? { path: args.path.split('/').pop(), namespace: 'stub' }
              : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ contents: STUBS[args.path], loader: 'js' }));
        },
      },
    ],
  });
  // The app modules the bundle carries start repeating timers as they load; unref them so the test process can end.
  const repeat = globalThis.setInterval;
  globalThis.setInterval = (...args) => repeat(...args).unref();
  routing = await import(pathToFileURL(outfile).href);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const reset = (response = '') => {
  world.row = { readingType: PSALM, citation: CITATION, congregationResponse: response, rawText: '', style: null };
  world.state = initialLiveState();
  world.ui = { previewOpen: false, stagePeek: false, lang: 'en' };
};
const preview = (text, opts) => routing.previewPsalmResponse(DATE, PSALM, text, opts);
const staged = () => world.state.projector.staged;
const onAir = { kind: 'text', title: 'Sample', text: 'Sample slide on air', bg: null };
const act = (action) => {
  world.state = liveReducer(world.state, action);
};

test('opening and typing stage the psalm and follow the draft; Cancel restores the missing notice', async () => {
  reset();
  assert.equal(await preview('', { stage: true }), true);
  assert.equal(staged().text, CITATION);
  assert.equal(missingPsalmResponse(staged()), true);
  for (const typed of ['S', 'Sample psalm', `R. ${RESPONSE}`]) {
    await preview(typed, { stage: true });
    assert.equal(missingPsalmResponse(staged()), false, typed);
  }
  assert.equal(staged().text, `${CITATION}\nR. ${RESPONSE}`);
  assert.equal(world.state.lowerThird.staged.line2, `R. ${RESPONSE}`);
  await preview('');
  assert.equal(staged().text, CITATION);
  assert.equal(missingPsalmResponse(staged()), true);
});

test('Save keeps the staged card on the saved response; Cancel goes back to it', async () => {
  reset();
  await preview('Sample draft', { stage: true });
  world.row = { ...world.row, congregationResponse: RESPONSE };
  await preview(RESPONSE, { reload: true });
  assert.equal(staged().text, `${CITATION}\nR. ${RESPONSE}`);
  await preview('Another sample draft', { stage: true });
  assert.equal(staged().text, `${CITATION}\nR. Another sample draft`);
  await preview(RESPONSE);
  assert.equal(staged().text, `${CITATION}\nR. ${RESPONSE}`);
});

test('the slide on air is never changed, even when the psalm itself is on air', async () => {
  reset(RESPONSE);
  act({ type: 'projector/show', frame: onAir, source: 'DIRECT_DECK' });
  await preview('Sample draft', { stage: true });
  assert.deepEqual(world.state.projector.live, onAir);
  assert.equal(staged().text, `${CITATION}\nR. Sample draft`);
  act({ type: 'projector/take' });
  await preview('A newer sample draft', { stage: true });
  assert.equal(world.state.projector.live.text, `${CITATION}\nR. Sample draft`);
});

test('nothing is staged by Save or Cancel alone, or over a paused projector', async () => {
  reset(RESPONSE);
  assert.equal(await preview(RESPONSE, { reload: true }), false);
  act({ type: 'projector/show', frame: onAir, source: 'DIRECT_DECK' });
  act({ type: 'projector/pause', paused: true });
  assert.equal(await preview('Sample draft', { stage: true }), false);
  assert.deepEqual(staged(), onAir);
});

test('focusing and typing a response never open a closed Live preview, nor stage over what is staged', async () => {
  reset(RESPONSE);
  const before = staged();
  await routing.syncPsalmDraft(DATE, PSALM, RESPONSE);
  await routing.syncPsalmDraft(DATE, PSALM, 'Sample draft');
  assert.equal(world.ui.previewOpen, false);
  assert.equal(world.ui.stagePeek, false);
  assert.deepEqual(staged(), before);
});

test('a psalm already staged follows the draft with the Live preview still closed', async () => {
  reset(RESPONSE);
  await preview(RESPONSE, { stage: true });
  await routing.syncPsalmDraft(DATE, PSALM, 'Sample draft');
  assert.equal(staged().text, `${CITATION}\nR. Sample draft`);
  assert.equal(world.ui.previewOpen, false);
});

test('with the Live preview open, focus stages the psalm and shows it', async () => {
  reset(RESPONSE);
  world.ui.previewOpen = true;
  await routing.syncPsalmDraft(DATE, PSALM, RESPONSE);
  assert.equal(staged().text, `${CITATION}\nR. ${RESPONSE}`);
  assert.equal(world.ui.stagePeek, true);
});

test("a card's edit button leaves a closed Live preview closed and stages nothing", async () => {
  let runs = 0;
  const stage = async () => void (runs += 1);
  reset();
  const before = staged();
  for (const module of ['lectionary', 'lyrics', 'notes', 'custom', 'media']) await routing.previewEditedCard(module, stage);
  assert.equal(world.ui.previewOpen, false);
  assert.equal(world.ui.stagePeek, false);
  assert.deepEqual(staged(), before);
  assert.equal(runs, 0);
});

test('with the Live preview open, the edit button stages the card, except while paused or for media', async () => {
  let runs = 0;
  const stage = async () => void (runs += 1);
  reset();
  world.ui.previewOpen = true;
  await routing.previewEditedCard('lectionary', stage);
  assert.equal(runs, 1);
  await routing.previewEditedCard('media', stage);
  act({ type: 'projector/show', frame: onAir, source: 'DIRECT_DECK' });
  act({ type: 'projector/pause', paused: true });
  await routing.previewEditedCard('lectionary', stage);
  assert.equal(runs, 1);
  assert.equal(world.ui.previewOpen, true);
});

test('Save and Cancel keep a closed Live preview closed', async () => {
  reset(RESPONSE);
  await preview(RESPONSE, { reload: true });
  await preview(RESPONSE);
  assert.equal(world.ui.previewOpen, false);
});

test('a staged reading follows its display choice, and nothing else is staged or opened', async () => {
  reset(RESPONSE);
  const before = staged();
  await routing.restageReading(DATE, PSALM, { displayMode: 'response' });
  assert.deepEqual(staged(), before);

  await preview(RESPONSE, { stage: true });
  // A short card: full text is paged by measuring in a window, which node has not.
  world.row = { ...world.row, citation: 'Sample Psalm 2:1' };
  await routing.restageReading(DATE, PSALM, { displayMode: 'response' });
  assert.match(staged().text, /^Sample Psalm 2:1/);
  assert.equal(world.ui.previewOpen, false);
  assert.equal(world.ui.stagePeek, false);
});
