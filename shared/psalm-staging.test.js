// Staging a plan's Responsorial Psalm, end to end through src/planner/routing.ts (bundled with the desktop bridge and live store stubbed):
// the card the preview and projector draw, and the Lower 3rd band. Synthetic text only. Run with: node --test shared/psalm-staging.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const PSALM = 'Responsorial Psalm';
const CITATION = 'Sample Psalm 1:1–4';
const RESPONSE = 'Sample psalm response line.';
const dir = mkdtempSync(join(tmpdir(), 'psalm-staging-'));
const world = (globalThis.__psalm = { row: null, actions: [] });
let routing;

const STUBS = {
  bridge: `export const bridge = new Proxy({ lectionary: { getDay: async (date) => ({ date, seasonInfo: '', readings: [globalThis.__psalm.row] }) } }, {
    get: (own, name) => own[name] ?? new Proxy({}, { get: () => () => () => {} }),
  });`,
  store: `export const dispatch = (action) => globalThis.__psalm.actions.push(action);
    export const useLive = Object.assign(() => undefined, { getState: () => ({ state: { lowerThird: { live: null }, queue: [] } }), subscribe: () => () => {} });`,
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

const entry = (extra) => ({ readingType: PSALM, citation: CITATION, congregationResponse: '', rawText: '1 Sample verse line 1\n2 Sample verse line 2', style: null, ...extra });
const item = (extra) => ({ module: 'lectionary', sourceId: `2026-01-04|${PSALM}`, label: PSALM, block: 'word', ...extra });
const staged = async (row, extra = {}) => {
  world.row = row;
  world.actions.length = 0;
  const frame = await routing.queueItemFrame(item(extra), 0);
  await routing.stageReading('2026-01-04', PSALM, { display: extra.display ?? { displayMode: 'reference' } });
  return {
    frame,
    projector: world.actions.find((a) => a.type === 'projector/stage')?.frame,
    band: world.actions.find((a) => a.type === 'lowerThird/stage')?.value,
  };
};

test('a staged psalm shows its reference with the response underneath, on the screen and the Lower 3rd', async () => {
  for (const display of [undefined, { displayMode: 'reference' }, { displayMode: 'response' }]) {
    const out = await staged(entry({ congregationResponse: `R. ${RESPONSE}` }), display ? { display } : {});
    for (const frame of [out.frame, out.projector]) {
      assert.equal(frame.kind, 'text');
      assert.equal(frame.headline, PSALM);
      assert.equal(frame.text, `${CITATION}\nR. ${RESPONSE}`);
    }
    assert.deepEqual(out.band, { line1: `${PSALM} · ${CITATION}`, line2: `R. ${RESPONSE}` });
  }
});

test('with no response field, a response written into the text is found', async () => {
  for (const written of [`R. ${RESPONSE}`, `R/. ${RESPONSE}`, `℟. ${RESPONSE}`, `Refrain: ${RESPONSE}`, `Antiphon: ${RESPONSE}`, `R.\n${RESPONSE}`]) {
    const out = await staged(entry({ rawText: `${written}\n\n1 Sample verse line 1` }));
    assert.equal(out.projector.text, `${CITATION}\nR. ${RESPONSE}`, written);
  }
});

test('a psalm with no response anywhere shows its reference alone, never a verse', async () => {
  const out = await staged(entry({ rawText: 'R.\n1 Sample verse line 1' }));
  assert.equal(out.projector.text, CITATION);
  assert.deepEqual(out.band, { line1: PSALM, line2: CITATION });
});
