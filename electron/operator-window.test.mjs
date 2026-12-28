// The console window's size rules. Run with: node --test electron/operator-window.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { OPERATOR_MIN, followDisplayMinimum, operatorMinimum } from './operator-window.js';

test('the console may be as small as half a Full HD screen, and never has to be larger than the screen it is on', () => {
  assert.deepEqual({ ...OPERATOR_MIN }, { width: 960, height: 640 });
  assert.deepEqual(operatorMinimum({ width: 1920, height: 1032 }), [960, 640]);
  // 1366x768 at 125% and at 150%, less the taskbar.
  assert.deepEqual(operatorMinimum({ width: 1093, height: 574.4 }), [960, 574]);
  assert.deepEqual(operatorMinimum({ width: 911, height: 472 }), [911, 472]);
  // A display that reports no size (one being unplugged) keeps the ordinary minimum.
  assert.deepEqual(operatorMinimum({ width: 0, height: 0 }), [960, 640]);
  assert.deepEqual(operatorMinimum(undefined), [960, 640]);
});

test('the minimum follows the window to a screen of another scaling, and leaves a minimised or closed window alone', () => {
  const win = new EventEmitter();
  const screen = new EventEmitter();
  const set = [];
  let workArea = { width: 1920, height: 1032 };
  Object.assign(win, { gone: false, small: false, isDestroyed: () => win.gone, isMinimized: () => win.small, getBounds: () => ({}), setMinimumSize: (...size) => set.push(size) });
  screen.getDisplayMatching = () => ({ workArea });

  followDisplayMinimum(win, screen);
  win.emit('moved');
  assert.deepEqual(set, [[960, 640]], 'set once, not on every move');

  workArea = { width: 1093, height: 574 };
  win.small = true;
  screen.emit('display-metrics-changed');
  assert.equal(set.length, 1, 'a minimised window has no display of its own');
  win.small = false;
  screen.emit('display-metrics-changed');
  assert.deepEqual(set.at(-1), [960, 574]);

  win.emit('closed');
  assert.equal(screen.listenerCount('display-metrics-changed'), 0);
});
