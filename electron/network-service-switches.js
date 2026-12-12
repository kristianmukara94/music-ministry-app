/**
 * Chromium switches that stop the Windows network utility process crashing at start-up
 * ("network_service_instance_impl.cc: Network service crashed, restarting service").
 * The AppContainer sandbox for the network service and QUIC (UDP) are the usual triggers.
 */

const DISABLED_FEATURES = ['NetworkServiceSandbox'];

/** Merges feature names into a comma-separated `disable-features` value without duplicates. */
export function mergeDisabledFeatures(existing, add = DISABLED_FEATURES) {
  const list = String(existing ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const name of add) if (!list.includes(name)) list.push(name);
  return list.join(',');
}

/** Must run before `app.whenReady()`. Windows only; other platforms are left alone. */
export function applyNetworkServiceSwitches(app, platform = process.platform) {
  if (platform !== 'win32') return false;
  const cl = app.commandLine;
  // appendSwitch overwrites a repeated name, so fold in whatever was already passed on the command line.
  const existing = cl.hasSwitch('disable-features') ? cl.getSwitchValue('disable-features') : '';
  cl.appendSwitch('disable-features', mergeDisabledFeatures(existing));
  cl.appendSwitch('disable-quic');
  return true;
}

/** One diagnostic line for a `child-process-gone` event. Clean exits are not reported. */
export function describeChildProcessGone(details) {
  if (!details || details.reason === 'clean-exit') return null;
  const name = details.name ? ` "${details.name}"` : '';
  const code = details.exitCode === undefined ? '' : `, exit code ${details.exitCode}`;
  return `[child-process] ${details.type ?? 'unknown'}${name} exited unexpectedly (${details.reason ?? 'unknown'}${code})`;
}
