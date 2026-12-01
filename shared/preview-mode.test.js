import test from 'node:test';
import assert from 'node:assert/strict';
import { choosePreviewMode, effectivePreviewMode, hasStagedItem, previewModeBadge, REVEAL_STAGED_UI, slideCounter } from './preview-mode.js';
import { mirrorSource } from './stage-plan-row.js';

const idle = { kind: 'idle' };
const deck = { kind: 'deck', title: 'T', index: 0, slides: [[{ role: 'reader', text: 'a' }], [{ role: 'reader', text: 'b' }]] };
const projector = (over = {}) => ({ staged: deck, live: idle, paused: false, ...over });

test('a staged item shows in the staged view once a module staged it', () => {
  assert.equal(effectivePreviewMode({ stagePeek: true, paused: false, projector: projector() }), 'staged');
});

test('with nothing separate staged the panel falls back to the live mirror, never blank', () => {
  assert.equal(effectivePreviewMode({ stagePeek: true, paused: false, projector: projector({ staged: idle }) }), 'live');
  assert.equal(hasStagedItem(projector({ staged: idle })), false);
});

test('without a peek the live mirror shows, and a paused projector shows the staged edit', () => {
  assert.equal(effectivePreviewMode({ stagePeek: false, paused: false, projector: projector() }), 'live');
  assert.equal(effectivePreviewMode({ stagePeek: false, paused: true, projector: projector() }), 'staged');
});

test('an explicit Live choice wins over a staged peek and a pause', () => {
  assert.equal(effectivePreviewMode({ requested: 'live', stagePeek: true, paused: true, projector: projector() }), 'live');
});

test('the toggle turns the peek on only for Staged with something staged', () => {
  assert.deepEqual(choosePreviewMode('staged', projector()), { previewMode: 'staged', stagePeek: true });
  assert.deepEqual(choosePreviewMode('staged', projector({ staged: idle })), { previewMode: 'staged' });
  assert.deepEqual(choosePreviewMode('live', projector()), { previewMode: 'live' });
});

test('a module staging an item points the panel at the staged view without opening it', () => {
  assert.deepEqual({ ...REVEAL_STAGED_UI }, { stagePeek: true, previewMode: 'auto' });
  assert.ok(!('previewOpen' in REVEAL_STAGED_UI), 'staging never forces the floating panel open');
});

test('badges name the view, and the live mirror says when the projector is off', () => {
  assert.equal(previewModeBadge('staged').label, 'Staged preview');
  assert.equal(previewModeBadge('live').label, 'Live on air');
  assert.equal(previewModeBadge('live', { projectorOn: false }).id, 'off');
  assert.equal(previewModeBadge('live', { paused: true }).id, 'paused');
});

test('the counter reads Slide X of Y', () => {
  assert.equal(slideCounter({ index: 1, total: 5 }), 'Slide 2 of 5');
  assert.equal(slideCounter(null), '');
});

test('the live mirror draws the on-air frame even while paused or peeking', () => {
  const p = projector({ live: { ...deck, title: 'LIVE' }, paused: true });
  assert.equal(mirrorSource(p, { mirror: true, peek: true }).title, 'T');
  assert.equal(mirrorSource(p, { mirror: true, peek: true, forceLive: true }).title, 'LIVE');
});

test('the live mirror shows Blackout truthfully when asked, and the held slide when not', () => {
  const p = projector({ live: { kind: 'blackout' }, beforeBlackout: deck, staged: idle });
  assert.equal(mirrorSource(p, { mirror: true, forceLive: true }).kind, 'blackout');
  assert.equal(mirrorSource(p, { mirror: true, forceLive: true, ignoreBlackout: true }).kind, 'deck');
});
