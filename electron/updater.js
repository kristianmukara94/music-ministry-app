import { app, BrowserWindow, ipcMain, Notification, shell } from 'electron';
import { execFile } from 'node:child_process';
import { readConfig, UPDATE_CHANNELS, writeConfig } from './config.js';
import { describeUpdateError, isNewerVersion, readLatestRelease } from '../shared/update-version.js';
import { createSignatureVerifier } from './update-signature.js';
import { lazyPackage } from './lazy-package.js';

// Loaded at the first check, not at launch: electron-updater is one of the largest things the main process can load.
const loadElectronUpdater = lazyPackage('electron-updater');

// The repository releases are published to. Must match build.publish in package.json.
const REPO = 'kristianmukara94/music-ministry-app';
const HISTORY_COUNT = 5;
const HISTORY_CACHE_MS = 10 * 60 * 1000;
const REMIND_LATER_MS = 24 * 60 * 60 * 1000;
// The first check waits this long after the console is shown, so it does not compete with start-up.
const LAUNCH_CHECK_DELAY_MS = 10 * 1000;
// While the app stays open, it checks again this often.
const RECHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const METERED_CHECK_TIMEOUT_MS = 5 * 1000;
// The most release-note text sent to the page. Longer notes end with an ellipsis.
const NOTES_LIMIT = 4000;

// Windows reports how a connection is billed. NetworkCostType 2 (Fixed) and 3 (Variable) are metered.
// Electron has no API for this, so it is read through WinRT in PowerShell.
const METERED_SCRIPT = [
  '$p = [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]::GetInternetConnectionProfile()',
  'if ($null -eq $p) { "Unknown" } elseif ($p.GetConnectionCost().NetworkCostType -in 2,3) { "Metered" } else { "Unmetered" }',
].join('; ');

/** The fields the page needs from a release, whatever the update event carried. */
function updateInfo(info) {
  return { version: info.version, releaseDate: info.releaseDate ?? null, notes: summarizeNotes(info.releaseNotes) };
}

/**
 * Release notes arrive as plain text, one entry per version, or HTML. The page shows them as plain text with their line
 * breaks kept: tags and link targets are removed, so nothing from the notes is rendered as markup.
 */
function summarizeNotes(notes) {
  const text = Array.isArray(notes) ? notes.map((entry) => entry.note ?? '').join('\n\n') : (notes ?? '');
  const plain = String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|ul|ol|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return plain.length > NOTES_LIMIT ? `${plain.slice(0, NOTES_LIMIT - 3).trimEnd()}...` : plain;
}

/** Resolves true only when Windows reports a metered connection. Any failure counts as unmetered, so a broken check never blocks an update. */
function isMeteredConnection() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  return new Promise((resolve) => {
    const args = ['-NoProfile', '-NonInteractive', '-Command', METERED_SCRIPT];
    execFile('powershell.exe', args, { timeout: METERED_CHECK_TIMEOUT_MS, windowsHide: true }, (err, stdout) => {
      if (err) console.warn('[updater] could not read the connection cost:', err.message);
      resolve(!err && stdout.trim() === 'Metered');
    });
  });
}

let historyCache = null;

/** The last few published releases, newest first. Cached briefly so opening Settings does not hit GitHub's rate limit. */
async function getReleaseHistory() {
  if (historyCache && Date.now() - historyCache.at < HISTORY_CACHE_MS) return historyCache.releases;
  const url = `https://api.github.com/repos/${REPO}/releases?per_page=${HISTORY_COUNT}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'APCCMMA-Updater' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`GitHub answered with status ${res.status}.`);
  const releases = (await res.json())
    .filter((release) => !release.draft)
    .slice(0, HISTORY_COUNT)
    .map((release) => ({
      name: release.name || release.tag_name,
      tag_name: release.tag_name,
      published_at: release.published_at,
      body: release.body ?? '',
      prerelease: release.prerelease === true,
    }));
  historyCache = { at: Date.now(), releases };
  return releases;
}

/** The release page of a version. Tags are "v" plus the version (electron-builder's default). */
const releasePageOf = (version) => `https://github.com/${REPO}/releases/tag/v${version}`;
const isGitHubUrl = (url) => typeof url === 'string' && url.startsWith('https://github.com/');

/**
 * The installer's own download link on GitHub, from the file name latest.yml gives (info.files[0].url, or the older
 * info.path), so the operator can download it by hand when the in-app install fails. Null when no plain file name is known.
 */
function installerUrlOf(info) {
  const name = info?.files?.[0]?.url ?? info?.path;
  if (typeof name !== 'string' || !/^[\w.-]+\.exe$/i.test(name) || typeof info?.version !== 'string') return null;
  return `https://github.com/${REPO}/releases/download/v${encodeURIComponent(info.version)}/${encodeURIComponent(name)}`;
}

/**
 * Wires the updater into the main process: lifecycle events, the background checks, notifications,
 * and the IPC handlers the Settings page and the update panel call. electron-updater itself is loaded when a check or a
 * download first needs it. When it cannot check (an unsigned or hand-installed build, a missing latest.yml), the newest
 * release is read from the GitHub Releases API instead, and the operator downloads the installer in the browser.
 * The options after `userData` are for the tests. Returns `startBackgroundChecks`, which main calls once the console is shown.
 */
export function setupUpdater({
  userData,
  ipc = ipcMain,
  electronApp = app,
  load = loadElectronUpdater,
  schedule = setTimeout,
  every = setInterval,
  fetchImpl = (...args) => fetch(...args),
  windows = () => BrowserWindow.getAllWindows(),
  openExternal = (url) => shell.openExternal(url),
  verifySignature = createSignatureVerifier(),
  platform = process.platform,
}) {
  let loaded = null;
  /** The updater, set up on the first call. */
  const updater = () => {
    if (loaded) return loaded;
    // electron-updater defines autoUpdater as a getter, which makes the platform's updater on first read.
    const { autoUpdater } = load();
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = readConfig(userData).update_channel === 'beta';
    // Accepts the parish's self-signed certificate on PCs that do not trust its root. See update-signature.js.
    if (platform === 'win32') autoUpdater.verifyUpdateCodeSignature = verifySignature;
    listen(autoUpdater);
    loaded = autoUpdater;
    return loaded;
  };

  let lastEvent = null;
  let lastCheckedAt = null;
  // True while a check or download the operator asked for is running. Only those reach the page as errors; a background check stays quiet.
  let userInitiated = false;
  // True while a check runs: its errors are reported once, by the check itself, after the GitHub fallback has had its turn.
  let checking = false;
  let inFlight = null;
  // 'downloading' or 'downloaded' stops background checks from restarting what the operator started.
  let download = 'idle';
  // The update the last check found, with the URLs the open handlers may use.
  let available = null;
  // Versions already announced with a Windows notification in this session, so a 6-hour check does not repeat it.
  const notified = new Set();

  const settings = () => {
    const config = readConfig(userData);
    return { channel: config.update_channel, skippedVersion: config.skipped_version, pauseOnMetered: config.pause_on_metered };
  };

  function publish(channel, payload) {
    lastEvent = { channel, payload };
    for (const win of windows()) {
      if (!win.isDestroyed()) win.webContents.send(channel, payload);
    }
  }

  /** The page gets a short explanation; the full error, with any certificate dump, goes to the log only. */
  function publishError(err) {
    console.warn('[updater] update failed:', err?.message ?? err);
    publish('UPDATE_ERROR', describeUpdateError(err));
  }

  function notify(title, body) {
    if (Notification.isSupported()) new Notification({ title, body }).show();
  }

  /** Shows a found update. A background check stays quiet for a skipped version, and until a "remind me later" period ends. */
  function announce(info, manual) {
    available = info;
    lastCheckedAt = Date.now();
    if (!manual) {
      const config = readConfig(userData);
      if (config.skipped_version === info.version) return;
      if (config.remind_after && Date.now() < config.remind_after) return;
    }
    publish('UPDATE_AVAILABLE', info);
    if (!manual && !notified.has(info.version)) {
      notified.add(info.version);
      notify('APCCMMA update available', `Version ${info.version} is available. See the update card or Settings → Updates.`);
    }
  }

  function listen(autoUpdater) {
    autoUpdater.on('checking-for-update', () => {
      if (userInitiated) publish('UPDATE_CHECKING');
    });

    autoUpdater.on('update-available', (info) =>
      announce({ ...updateInfo(info), releaseUrl: releasePageOf(info.version), downloadUrl: installerUrlOf(info), manualInstall: false }, userInitiated),
    );

    autoUpdater.on('update-not-available', (info) => {
      lastCheckedAt = Date.now();
      if (userInitiated) publish('UPDATE_NOT_AVAILABLE', { version: info.version });
    });

    autoUpdater.on('download-progress', (progress) => {
      download = 'downloading';
      publish('UPDATE_PROGRESS', {
        percent: progress.percent,
        transferred: progress.transferred,
        total: progress.total,
        bytesPerSecond: progress.bytesPerSecond,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      download = 'downloaded';
      publish('UPDATE_DOWNLOADED', { ...updateInfo(info), releaseUrl: releasePageOf(info.version), downloadUrl: installerUrlOf(info), manualInstall: false });
      notify('APCCMMA update ready', `Version ${info.version} is downloaded. Restart APCCMMA to finish installing.`);
    });

    autoUpdater.on('error', (err) => {
      if (download === 'downloading') download = 'idle';
      if (checking) return;
      if (userInitiated) publishError(err);
      else console.warn('[updater] background update failed:', err?.message ?? err);
    });
  }

  /**
   * The GitHub Releases fallback: the newest published release, compared with the installed version by strict semver.
   * Resolves true when it found an update, false when there is none. Throws when GitHub cannot be reached.
   */
  async function checkGitHubReleases(manual) {
    const res = await fetchImpl(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'APCCMMA-Updater' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`GitHub answered with status ${res.status}.`);
    const latest = readLatestRelease(await res.json());
    const installed = electronApp.getVersion();
    if (!latest || !isNewerVersion(latest.version, installed)) {
      lastCheckedAt = Date.now();
      if (manual) publish('UPDATE_NOT_AVAILABLE', { version: installed });
      return false;
    }
    const releaseUrl = latest.releaseUrl ?? releasePageOf(latest.version);
    announce(
      {
        version: latest.version,
        releaseDate: latest.releaseDate,
        notes: summarizeNotes(latest.notes),
        releaseUrl,
        downloadUrl: latest.downloadUrl ?? releaseUrl,
        manualInstall: true,
      },
      manual,
    );
    return true;
  }

  /** One check: electron-updater first, the GitHub Releases API when it fails. A background check never reports a failure. */
  function runCheck(manual) {
    // A manual check while a background one runs joins it, and its result then reaches the page.
    if (inFlight) {
      if (manual && !userInitiated) {
        userInitiated = true;
        publish('UPDATE_CHECKING');
      }
      return inFlight;
    }
    inFlight = doCheck(manual).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  async function doCheck(manual) {
    checking = true;
    userInitiated = manual;
    try {
      await updater().checkForUpdates();
    } catch (err) {
      try {
        await checkGitHubReleases(userInitiated);
      } catch (fallbackErr) {
        if (userInitiated) publishError(err);
        else console.warn('[updater] background check failed:', err?.message ?? err, '/', fallbackErr?.message ?? fallbackErr);
      }
    } finally {
      checking = false;
    }
  }

  const check = () => {
    // A development run has no installed release to compare against, so a check says so instead of waiting forever.
    if (!electronApp.isPackaged) return publishError(new Error('Updates can only be checked in the installed app.'));
    return runCheck(true);
  };
  ipc.handle('CHECK_FOR_UPDATES', check);
  ipc.handle('app:check-for-updates', check);

  // The operator's choice to download anyway is passed as `force`, which skips the metered-connection pause once.
  ipc.handle('START_UPDATE_DOWNLOAD', async (_event, options) => {
    userInitiated = true;
    // An update found through the GitHub fallback cannot be installed from here: its installer opens in the browser.
    if (available?.manualInstall) return openDownload();
    try {
      if (!options?.force && readConfig(userData).pause_on_metered && (await isMeteredConnection())) {
        publish('UPDATE_PAUSED', { reason: 'metered' });
        return;
      }
      download = 'downloading';
      await updater().downloadUpdate();
    } catch (err) {
      if (download === 'downloading') download = 'idle';
      publishError(err);
    }
  });

  ipc.handle('RESTART_AND_INSTALL_UPDATE', () => updater().quitAndInstall());

  // Only URLs this process found are opened, and only on github.com.
  const openRelease = async () => {
    const url = isGitHubUrl(available?.releaseUrl) ? available.releaseUrl : `https://github.com/${REPO}/releases/latest`;
    await openExternal(url);
  };
  const openDownload = async () => {
    if (isGitHubUrl(available?.downloadUrl)) await openExternal(available.downloadUrl);
    else await openRelease();
  };
  ipc.handle('updater:open-release', openRelease);
  ipc.handle('updater:open-download', openDownload);

  ipc.handle('UPDATES_GET_STATE', () => ({ last: lastEvent, lastCheckedAt, settings: settings() }));

  ipc.handle('updater:set-channel', (_event, channel) => {
    if (!UPDATE_CHANNELS.includes(channel)) throw new Error('The channel must be stable or beta.');
    writeConfig(userData, { update_channel: channel });
    // Beta includes pre-releases. Stable ignores them. An updater not loaded yet reads the saved channel when it is.
    if (loaded) loaded.allowPrerelease = channel === 'beta';
  });

  ipc.handle('updater:skip-version', (_event, version) => {
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version.trim())) throw new Error('Skipping needs a version number.');
    writeConfig(userData, { skipped_version: version.trim() });
  });

  ipc.handle('updater:remind-later', () => {
    writeConfig(userData, { remind_after: Date.now() + REMIND_LATER_MS });
  });

  ipc.handle('updater:set-pause-on-metered', (_event, enabled) => {
    writeConfig(userData, { pause_on_metered: enabled === true });
  });

  ipc.handle('updater:get-history', () => getReleaseHistory());

  /** A quiet check. Skipped while another check runs and once a download has started, so it never undoes the operator's work. */
  function backgroundCheck() {
    if (checking || download !== 'idle') return;
    // A failed load is only logged, as a failed check is: no update check may take the app down.
    runCheck(false).catch((err) => console.warn('[updater] background check failed:', err?.message ?? err));
  }

  let started = false;
  let timer = null;
  /**
   * One check shortly after the console is shown, then one every 6 hours while the app stays open. Packaged builds only,
   * and never in a demo build. Returns a function that stops the repeating check.
   */
  function startBackgroundChecks() {
    if (started || !electronApp.isPackaged || process.env.VITE_DEMO_MODE === 'true') return () => undefined;
    started = true;
    schedule(backgroundCheck, LAUNCH_CHECK_DELAY_MS);
    timer = every(backgroundCheck, RECHECK_INTERVAL_MS);
    timer?.unref?.();
    return () => clearInterval(timer);
  }

  return { startBackgroundChecks };
}
