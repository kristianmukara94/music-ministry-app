// The Media Library's pre-Mass countdown: the frame, its clock, how it behaves as a projector frame, and what text-only viewers are told.
// Run with: node --test shared/countdown.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTDOWN_DEFAULT_TITLE, COUNTDOWN_PRESET_MINUTES, countdownClock, countdownEndLabel, countdownFrame, countdownLeftMs } from './countdown.js';
import { initialLiveState, liveReducer } from './live.js';
import { presentFrame } from './remote-view.js';

const NOW = new Date(2026, 11, 6, 8, 54, 30, 400).getTime();

test('the presets are 3, 5, 10 and 15 minutes, and a blank title is "Holy Mass begins in"', () => {
  assert.deepEqual([...COUNTDOWN_PRESET_MINUTES], [3, 5, 10, 15]);
  assert.equal(COUNTDOWN_DEFAULT_TITLE, 'Holy Mass begins in');
  assert.equal(countdownFrame({ title: '   ', minutes: 5, now: NOW }).title, COUNTDOWN_DEFAULT_TITLE);
  assert.equal(countdownFrame({ title: ' Praise begins in ', minutes: 5, now: NOW }).title, 'Praise begins in');
});

test('the clock starts at the whole length, runs down, and holds at zero', () => {
  const frame = countdownFrame({ minutes: 5, now: NOW });
  assert.equal(countdownClock(frame, NOW), '05:00');
  assert.equal(countdownClock(frame, NOW - 900), '05:00', 'a screen a tick behind never reads more than the length');
  assert.equal(countdownClock(frame, NOW + 60_000), '04:00');
  assert.equal(countdownClock(frame, NOW + 600_000), '00:00');
  assert.equal(countdownLeftMs(frame, NOW + 600_000), 0);
  assert.equal(countdownEndLabel(frame), '8:59 AM');
});

test('shown on the projector it takes the screen and leaves the background playing', () => {
  const media = { kind: 'media', mediaType: 'image', src: 'apcc-media://media/1', title: 'Violet' };
  let s = liveReducer(initialLiveState(), { type: 'background/stage', media });
  s = liveReducer(s, { type: 'background/take' });
  const frame = countdownFrame({ minutes: 3, now: NOW });
  s = liveReducer(s, { type: 'projector/show', frame, source: 'DIRECT_DECK' });
  assert.deepEqual(s.projector.live, frame);
  assert.deepEqual(s.projector.background.live, media);
  s = liveReducer(s, { type: 'projector/clear' });
  assert.equal(s.projector.live.kind, 'idle');
  assert.deepEqual(s.projector.background.live, media, 'stopping the countdown keeps the background');
});

test('phones and the TV page are told the title and when it ends', () => {
  const view = presentFrame(countdownFrame({ minutes: 5, now: NOW }), null);
  assert.deepEqual(view.lines, ['Holy Mass begins in', 'Countdown ends at 8:59 AM']);
});
