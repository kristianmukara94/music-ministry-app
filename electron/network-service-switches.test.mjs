import test from 'node:test';
import assert from 'node:assert/strict';
import { applyNetworkServiceSwitches, describeChildProcessGone, mergeDisabledFeatures } from './network-service-switches.js';

function fakeApp(initial = {}) {
  const sw = { ...initial };
  return {
    sw,
    commandLine: {
      hasSwitch: (n) => n in sw,
      getSwitchValue: (n) => sw[n] ?? '',
      appendSwitch: (n, v = '') => { sw[n] = v; },
    },
  };
}

test('mergeDisabledFeatures keeps existing features and does not duplicate', () => {
  assert.equal(mergeDisabledFeatures(''), 'NetworkServiceSandbox');
  assert.equal(mergeDisabledFeatures('Foo, Bar'), 'Foo,Bar,NetworkServiceSandbox');
  assert.equal(mergeDisabledFeatures('NetworkServiceSandbox,Foo'), 'NetworkServiceSandbox,Foo');
});

test('applyNetworkServiceSwitches merges on Windows and is a no-op elsewhere', () => {
  const win = fakeApp({ 'disable-features': 'Foo' });
  assert.equal(applyNetworkServiceSwitches(win, 'win32'), true);
  assert.equal(win.sw['disable-features'], 'Foo,NetworkServiceSandbox');
  assert.ok('disable-quic' in win.sw);
  const mac = fakeApp();
  assert.equal(applyNetworkServiceSwitches(mac, 'darwin'), false);
  assert.deepEqual(mac.sw, {});
});

test('describeChildProcessGone reports crashes only', () => {
  assert.equal(describeChildProcessGone({ type: 'Utility', reason: 'clean-exit' }), null);
  assert.match(describeChildProcessGone({ type: 'Utility', name: 'Network Service', reason: 'crashed', exitCode: 5 }), /Network Service.*crashed, exit code 5/);
});
