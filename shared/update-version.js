// Version comparison and the update panel's view model. Shared by the main process (the GitHub Releases fallback check)
// and the operator window (the floating New Update panel), and tested without Electron or React.

const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** A version or release tag ("1.0.105", "v1.0.105-beta.1") as numbers and pre-release parts, or null when it is not strict semver. */
export function parseVersion(text) {
  if (typeof text !== 'string') return null;
  const match = SEMVER.exec(text.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ? match[4].split('.') : [],
  };
}

function comparePre(a, b) {
  // A release without a pre-release part is newer than any pre-release of the same version.
  if (a.length === 0 || b.length === 0) return Math.sign(b.length - a.length);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    const aNum = /^\d+$/.test(a[i]);
    const bNum = /^\d+$/.test(b[i]);
    if (aNum && bNum) {
      const diff = Number(a[i]) - Number(b[i]);
      if (diff !== 0) return Math.sign(diff);
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (a[i] !== b[i]) {
      return a[i] < b[i] ? -1 : 1;
    }
  }
  return 0;
}

/** -1, 0 or 1 as semver orders the two. Throws when either is not a strict semver version. */
export function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) throw new Error(`Not a version: ${!left ? a : b}`);
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  return comparePre(left.pre, right.pre);
}

/** True only when `candidate` is a valid version strictly newer than `installed`. Anything unparseable is never an update. */
export function isNewerVersion(candidate, installed) {
  if (!parseVersion(candidate) || !parseVersion(installed)) return false;
  return compareVersions(candidate, installed) > 0;
}

/** The version a tag names, without its "v". */
export function versionOfTag(tag) {
  return parseVersion(tag) ? String(tag).trim().replace(/^v/, '') : null;
}

/**
 * The parts of a GitHub `releases/latest` answer the fallback check needs, or null when it names no usable release.
 * Only github.com URLs are kept, because the main process opens them in the browser.
 */
export function readLatestRelease(release) {
  if (!release || typeof release !== 'object' || release.draft || release.prerelease) return null;
  const version = versionOfTag(release.tag_name);
  if (!version) return null;
  const github = (url) => (typeof url === 'string' && url.startsWith('https://github.com/') ? url : null);
  const installer = Array.isArray(release.assets)
    ? release.assets.find((asset) => typeof asset?.name === 'string' && /\.exe$/i.test(asset.name))
    : null;
  return {
    version,
    releaseDate: typeof release.published_at === 'string' ? release.published_at : null,
    notes: typeof release.body === 'string' ? release.body : '',
    releaseUrl: github(release.html_url),
    downloadUrl: github(installer?.browser_download_url),
  };
}

// ---- Update errors ------------------------------------------------------------------------------

export const SIGNATURE_ERROR_MESSAGE =
  'Windows could not confirm the publisher of the downloaded installer, so it was not installed. Download the installer from GitHub and run it to update.';
export const NETWORK_ERROR_MESSAGE = 'Could not reach GitHub to download the update. Check the internet connection and try again.';
const NOT_PUBLISHED_MESSAGE = 'The update files are not on GitHub yet. Try again later, or download the installer from GitHub.';
const ERROR_LIMIT = 300;

/**
 * A short explanation of an update failure for the operator, and its kind. electron-updater's signature error ends with
 * "raw info: {…}", the whole PowerShell certificate dump over many lines: it is cut off, and the known failures are
 * replaced by plain sentences. Takes an Error, a payload or a string, and gives the same answer when fed its own message,
 * so it is safe to run in the main process and again in the page. A failed IPC call's "Error invoking remote method" prefix
 * is dropped too.
 */
export function describeUpdateError(input) {
  const code = typeof input === 'object' && input ? input.code : undefined;
  if (typeof input === 'object' && input && (input.kind === 'signature' || input.kind === 'network')) {
    return { kind: input.kind, message: input.kind === 'signature' ? SIGNATURE_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE };
  }
  const raw = typeof input === 'object' && input ? String(input.message ?? '') : String(input ?? '');
  const text = raw
    .replace(/,?\s*raw info:[\s\S]*$/i, '')
    .replace(/^Error invoking remote method '[^']*':\s*/i, '')
    .replace(/^(?:Error:\s*)+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (code === 'ERR_UPDATER_INVALID_SIGNATURE' || /not signed by the application owner|signature verification failed|publisherNames:/i.test(raw) || text === SIGNATURE_ERROR_MESSAGE) {
    return { kind: 'signature', message: SIGNATURE_ERROR_MESSAGE };
  }
  if (/net::ERR_|fetch failed|ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up/i.test(raw) || text === NETWORK_ERROR_MESSAGE) {
    return { kind: 'network', message: NETWORK_ERROR_MESSAGE };
  }
  if (/latest\.yml|HttpError: 404|status 404/i.test(raw)) return { kind: 'other', message: NOT_PUBLISHED_MESSAGE };
  if (!text) return { kind: 'other', message: 'The update failed.' };
  return { kind: 'other', message: text.length > ERROR_LIMIT ? `${text.slice(0, ERROR_LIMIT - 1).trimEnd()}…` : text };
}

/** The button every update error offers: the installer from GitHub, run by hand. */
export const GITHUB_INSTALLER_LABEL = 'Download Installer from GitHub';

// ---- The floating panel ------------------------------------------------------------------------

export const PANEL_DISMISS_KEY = 'apcc.updatePanel.dismissed';

/** The version the operator closed the panel for in this session, or null. Storage failures count as nothing dismissed. */
export function dismissedVersion(storage) {
  try {
    return storage?.getItem(PANEL_DISMISS_KEY) ?? null;
  } catch {
    return null;
  }
}

export function dismissVersion(storage, version) {
  try {
    storage?.setItem(PANEL_DISMISS_KEY, version);
  } catch {
    // A full or blocked storage only means the panel can come back.
  }
}

/** Forgets a dismissal, so the panel can show again. Called when the operator checks for updates by hand. */
export function clearDismissed(storage) {
  try {
    storage?.removeItem(PANEL_DISMISS_KEY);
  } catch {
    // Nothing to forget.
  }
}

/** The panel before any update event. */
export const PANEL_HIDDEN = Object.freeze({ phase: 'hidden', update: null, percent: 0, message: null, errorKind: null, acted: false });

/**
 * The panel's next state after one update event. `acted` is true once the operator pressed a panel button: only then does
 * the panel show errors and a metered-connection pause, so a background check never puts an error in front of them.
 */
export function panelReducer(state, event) {
  switch (event?.channel) {
    case 'UPDATE_AVAILABLE':
      return { phase: 'available', update: event.payload, percent: 0, message: null, errorKind: null, acted: false };
    case 'UPDATE_NOT_AVAILABLE':
      return PANEL_HIDDEN;
    case 'UPDATE_PROGRESS':
      if (!state.update) return state;
      return { ...state, phase: 'downloading', percent: Math.max(0, Math.min(100, Number(event.payload?.percent) || 0)), message: null };
    case 'UPDATE_PAUSED':
      return state.update && state.acted ? { ...state, phase: 'paused', message: null } : state;
    case 'UPDATE_DOWNLOADED':
      return { phase: 'ready', update: event.payload, percent: 100, message: null, errorKind: null, acted: state.acted };
    case 'UPDATE_ERROR': {
      if (!state.update || !state.acted) return state;
      const error = describeUpdateError(event.payload);
      return { ...state, phase: 'error', message: error.message, errorKind: error.kind };
    }
    default:
      return state;
  }
}

/** Marks that the operator pressed a panel button, so the result of that action is shown. */
export function panelActed(state) {
  return { ...state, acted: true, message: null, errorKind: null };
}

/**
 * What the panel shows: null when hidden, else its title, the installed version line, the main button and the progress line.
 * `installed` is the app's own version; an update not newer than it is never shown.
 */
export function panelView(state, installed, dismissed) {
  const update = state.update;
  if (state.phase === 'hidden' || !update) return null;
  if (!isNewerVersion(update.version, installed)) return null;
  if (dismissed === update.version) return null;
  const manual = update.manualInstall === true;
  const view = {
    badge: state.phase === 'ready' ? 'UPDATE READY' : 'UPDATE AVAILABLE',
    title: `APCCMMA v${update.version}`,
    installed: `Installed: v${installed}`,
    notes: highlights(update.notes),
    progress: null,
    primary: null,
    secondary: null,
    message: state.message,
  };
  switch (state.phase) {
    case 'available':
      view.primary = manual ? { action: 'open-download', label: 'Download Installer' } : { action: 'download', label: 'Download & Install' };
      break;
    case 'error':
      // A signature failure repeats on every retry, so the installer from GitHub is the way forward. Other errors may pass on a
      // retry, and still offer the installer beside it.
      if (manual || state.errorKind === 'signature') {
        view.primary = { action: 'open-download', label: GITHUB_INSTALLER_LABEL };
      } else {
        view.primary = { action: 'download', label: 'Try Again' };
        view.secondary = { action: 'open-download', label: GITHUB_INSTALLER_LABEL };
      }
      break;
    case 'paused':
      view.message = 'Download paused: this connection is metered.';
      view.primary = { action: 'download-anyway', label: 'Download Anyway' };
      break;
    case 'downloading':
      view.progress = `Downloading update… ${Math.round(state.percent)}%`;
      break;
    case 'ready':
      view.primary = { action: 'install', label: 'Restart to Update' };
      break;
  }
  return view;
}

const HIGHLIGHT_LINES = 4;

/** The first few meaningful lines of the release notes, without Markdown markers, for the panel's short summary. */
export function highlights(notes) {
  const lines = String(notes ?? '')
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')
        .replace(/^#+\s*/, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .trim(),
    )
    .filter((line) => line && !/^(what'?s changed|release notes?)\b/i.test(line) && !/^APCCMMA v?\d/i.test(line));
  if (lines.length === 0) return ['Bug fixes and improvements. See the release notes for details.'];
  return lines.slice(0, HIGHLIGHT_LINES).map((line) => (line.length > 140 ? `${line.slice(0, 137).trimEnd()}…` : line));
}
