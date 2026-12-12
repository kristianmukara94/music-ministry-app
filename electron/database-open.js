// Which database the app runs on, and the status the sidebar badge shows for it (src/system/DatabaseStatus.tsx).
// Pure apart from the injected open, existence check and log, so the tests run in Node without Electron or SQLite.

import fs from 'node:fs';
import path from 'node:path';

/** `text` ending in a full stop, so two causes join into readable sentences. */
const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** The status before anything was opened. */
export const NOT_OPENED = Object.freeze({ connected: false, path: null, fallback: false, error: null });

/**
 * Why `dbPath` would not open, in words the operator can act on. A missing folder is named as such, because it usually means the
 * folder was moved or renamed, or is on a drive that is not plugged in. Otherwise the error itself, with its SQLite code.
 */
export function describeOpenError(dbPath, err, exists = fs.existsSync) {
  const folder = path.dirname(dbPath);
  if (!exists(folder)) {
    return `The folder ${folder} does not exist. It may have been moved or renamed, or be on a drive that is not connected.`;
  }
  const message = err?.message || String(err ?? 'Unknown error');
  return err?.code && !message.includes(err.code) ? `${message} (${err.code})` : message;
}

/**
 * Opens the configured database with `attempt(path)`. If that throws and the configured file is not the local one, opens the local copy
 * and reports it as a fallback, with the reason, so the service can still run. Every failure is logged with its full error.
 * Returns `{ handles, status }`. Throws when nothing could be opened; the thrown error carries `dbStatus`.
 */
export function openConfiguredOrLocal({ configured, local, attempt, exists = fs.existsSync, log = console }) {
  try {
    return { handles: attempt(configured), status: { connected: true, path: configured, fallback: false, error: null } };
  } catch (err) {
    const cause = describeOpenError(configured, err, exists);
    log.error(`[db] The configured database would not open: ${configured}\n[db] Cause: ${cause}`, err);
    if (path.resolve(configured) === path.resolve(local)) {
      err.dbStatus = { connected: false, path: local, fallback: false, error: cause };
      throw err;
    }
    let handles;
    try {
      handles = attempt(local);
    } catch (localErr) {
      const localCause = describeOpenError(local, localErr, exists);
      log.error(`[db] The local copy would not open either: ${local}\n[db] Cause: ${localCause}`, localErr);
      localErr.dbStatus = { connected: false, path: local, fallback: true, error: `Could not open ${configured}: ${sentence(cause)} The local copy failed too: ${sentence(localCause)}` };
      throw localErr;
    }
    log.warn(`[db] Running on the local copy instead: ${local}`);
    return {
      handles,
      status: { connected: true, path: local, fallback: true, error: `Could not open ${configured}: ${sentence(cause)} Using the local copy at ${local}.` },
    };
  }
}
