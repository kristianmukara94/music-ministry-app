// The floating Live preview's titlebar, stepper, Send Live and missing-response notice. Synthetic text only.
// Run with: node --test shared/preview-bar.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initialLiveState, liveReducer } from './live.js';
import { canSendLive, missingPsalmResponse, previewLabel, previewPosition, previewStatus, stagedSteps, steppedFrame } from './preview-bar.js';

const deck = (index = 0) => ({ kind: 'deck', title: 'Sample Title', slides: [['Sample one'], ['Sample two']], index });
const card = (text) => ({ kind: 'text', title: 'Sample', headline: 'Responsorial Psalm', text, bg: null });

test('the left badge names the state once', () => {
  assert.equal(previewStatus({ projectorOn: true, paused: false, stagePeek: true }).label, 'Staged · not live');
  assert.equal(previewStatus({ projectorOn: true, paused: false, stagePeek: false }).label, 'Live on air');
  assert.equal(previewStatus({ projectorOn: false, paused: false, stagePeek: false }).label, 'Off');
  assert.equal(previewStatus({ projectorOn: true, paused: true, stagePeek: true }).id, 'paused');
});

test('the right side names the slot and counts the slides', () => {
  assert.equal(previewLabel(card('Sample 1:1')), 'Responsorial Psalm');
  assert.deepEqual(previewPosition(card('Sample 1:1')), { index: 0, total: 1 });
  assert.equal(previewLabel({ ...deck(), key: 'lectionary:2026-01-04|Gospel' }), 'Gospel');
  assert.equal(previewLabel(deck(), 'Entrance'), 'Entrance');
  assert.equal(previewLabel(deck()), 'Sample Title');
  assert.equal(previewLabel({ kind: 'idle' }, 'Entrance'), '');
});

test('stepping stops at both ends', () => {
  assert.deepEqual(stagedSteps(deck(0)), { back: false, next: true });
  assert.deepEqual(stagedSteps(deck(1)), { back: true, next: false });
  assert.equal(steppedFrame(deck(0), 1).index, 1);
  assert.equal(steppedFrame(deck(0), -1), null);
  assert.deepEqual(stagedSteps(card('Sample 1:1')), { back: false, next: false });
});

test('stepping a staged slide leaves the air alone until Send Live takes it', () => {
  const run = (state, ...actions) => actions.reduce(liveReducer, state);
  const onAir = run(initialLiveState(), { type: 'output/set', output: 'projector', on: true }, { type: 'projector/show', frame: deck(0), source: 'DIRECT_DECK' });
  const stepped = run(onAir, { type: 'projector/stage', frame: steppedFrame(onAir.projector.staged, 1) });
  assert.equal(stepped.projector.live.index, 0);
  assert.equal(canSendLive(stepped.projector), true);
  const sent = run(stepped, { type: 'projector/take' });
  assert.equal(sent.projector.live.index, 1);
  assert.equal(canSendLive(sent.projector), false);
  assert.equal(canSendLive(run(stepped, { type: 'projector/pause', paused: true }).projector), false);
});

test('only a psalm card without an R. line raises the notice', () => {
  assert.equal(missingPsalmResponse(card('Sample 1:1')), true);
  assert.equal(missingPsalmResponse(card('Sample 1:1\nR. Sample response.')), false);
  assert.equal(missingPsalmResponse({ ...card('Sample 1:1'), headline: 'Gospel' }), false);
  assert.equal(missingPsalmResponse(deck()), false);
});

test('the notice is drawn by the operator panel alone', () => {
  const src = fileURLToPath(new URL('../src/', import.meta.url));
  const users = readdirSync(src, { recursive: true })
    .filter((file) => /\.tsx?$/.test(file) && readFileSync(src + file, 'utf8').includes('No R. response saved'))
    .map((file) => file.replaceAll('\\', '/'));
  assert.deepEqual(users, ['operator/PreviewPanel.tsx']);
});
