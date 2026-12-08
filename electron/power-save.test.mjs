// The display sleep guard: the booth laptop's screens stay on while a service is live, and only then.
// Run with: env -u ELECTRON_RUN_AS_NODE node --test electron/power-save.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDisplaySleepGuard, wantsDisplayAwake } from './power-save.js';

const quiet = { info() {}, warn() {} };

/** A stand-in for Electron's powerSaveBlocker that logs every start and stop. */
function fakeBlocker(log = []) {
  const started = new Set();
  let next = 1;
  return {
    log,
    start(type) {
      const id = next++;
      started.add(id);
      log.push(`start ${type} #${id}`);
      return id;
    },
    stop(id) {
      started.delete(id);
      log.push(`stop #${id}`);
    },
    isStarted: (id) => started.has(id),
    started,
  };
}

const idle = {
  outputs: { projector: false, lowerThird: false, preview: false },
  projector: { source: 'MASS_QUEUE', live: { kind: 'idle' } },
  queueCursor: -1,
  pw: { onAir: false },
};

test('the displays stay awake while the projector is open, Praise & Worship is on air, or the Holy Mass holds the projector', () => {
  assert.equal(wantsDisplayAwake(idle), false);
  assert.equal(wantsDisplayAwake({ ...idle, outputs: { ...idle.outputs, projector: true } }), true);
  assert.equal(wantsDisplayAwake({ ...idle, pw: { onAir: true }, projector: { source: 'PW_SESSION', live: { kind: 'slide' } } }), true);
  assert.equal(wantsDisplayAwake({ ...idle, queueCursor: 3 }), true, 'a running Mass, even under Blackout or the welcome screen');
  assert.equal(wantsDisplayAwake({ ...idle, queueCursor: 3, projector: { source: 'PW_SESSION', live: { kind: 'idle' } } }), false);
  assert.equal(wantsDisplayAwake({ ...idle, outputs: { ...idle.outputs, preview: true } }), false, 'the booth preview alone is not a service');
  assert.equal(wantsDisplayAwake(null), false);
});

test('going live starts one blocker; repeated updates never start a second one', () => {
  const blocker = fakeBlocker();
  const guard = createDisplaySleepGuard(blocker, { log: quiet });
  assert.equal(guard.update(true), true);
  assert.equal(guard.update(true), true);
  assert.equal(guard.update(true), true);
  assert.deepEqual(blocker.log, ['start prevent-display-sleep #1']);
  assert.equal(guard.active(), true);
});

test('leaving Live stops exactly the blocker it started, once', () => {
  const blocker = fakeBlocker();
  const guard = createDisplaySleepGuard(blocker, { log: quiet });
  assert.equal(guard.update(false), false, 'nothing to stop before anything started');
  guard.update(true);
  guard.update(false);
  guard.update(false);
  assert.deepEqual(blocker.log, ['start prevent-display-sleep #1', 'stop #1']);
  assert.equal(guard.active(), false);
  guard.update(true);
  assert.deepEqual(blocker.log.at(-1), 'start prevent-display-sleep #2', 'going live again holds a new one');
});

test('a blocker released elsewhere is started again on the next update', () => {
  const blocker = fakeBlocker();
  const guard = createDisplaySleepGuard(blocker, { log: quiet });
  guard.update(true);
  blocker.started.clear();
  assert.equal(guard.update(true), true);
  assert.deepEqual(blocker.log, ['start prevent-display-sleep #1', 'start prevent-display-sleep #2']);
});

test('closing the app releases the blocker and nothing starts it again', () => {
  const blocker = fakeBlocker();
  const guard = createDisplaySleepGuard(blocker, { log: quiet });
  guard.update(true);
  guard.dispose();
  assert.equal(guard.update(true), false);
  assert.deepEqual(blocker.log, ['start prevent-display-sleep #1', 'stop #1']);
  assert.equal(blocker.started.size, 0);
});

test('a blocker that cannot start never throws into the live state path', () => {
  const guard = createDisplaySleepGuard(
    {
      start() {
        throw new Error('no power service');
      },
      stop() {},
      isStarted: () => false,
    },
    { log: quiet },
  );
  assert.equal(guard.update(true), false);
  assert.doesNotThrow(() => guard.dispose());
});

test('main.js follows every live state change, the restored session at start-up, and releases the blocker on quit', () => {
  const main = fs.readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  assert.match(main, /createDisplaySleepGuard\(powerSaveBlocker/);
  const apply = main.slice(main.indexOf('function apply(action)'), main.indexOf('function restoreQueue'));
  assert.match(apply, /displaySleep\.update\(wantsDisplayAwake\(state\)\)/, 'every state change, from apply()');
  assert.ok((main.match(/displaySleep\.update\(wantsDisplayAwake\(state\)\)/g) ?? []).length >= 2, 'and once after the session is restored');
  assert.match(main, /displaySleep\.dispose\(\)/);
});
