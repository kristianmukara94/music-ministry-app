import fs from 'node:fs';
import path from 'node:path';
import { PROJECTOR_SETTINGS_DEFAULTS, sanitizeProjectorSettings } from '../shared/projector-settings.js';
import { LOWER_THIRD_DEFAULTS, sanitizeLowerThirdStyle } from '../shared/lower-third-style.js';
import { WELCOME_DEFAULTS, sanitizeWelcomeSettings } from '../shared/welcome-settings.js';
import { REMOTE_VIEW_DEFAULTS, sanitizeRemoteView } from '../shared/remote-view.js';
import { MUSICIAN_VIEW_DEFAULTS, sanitizeMusicianView } from '../shared/musician-view.js';
import { checkCloudAddress } from './cloud-address.js';
import { DEFAULT_FAILOVER_MODE, sanitizeFailoverMode } from './watchdog.js';
import { sanitizeDisplayLocks } from './edid-watchdog.js';
import { DIOCESE_MAX, LOCATION_MAX, LOGO_SCALE_DEFAULT, sanitizeLogoScale, sanitizeOptionalLine, sanitizeRoster } from '../shared/parish-profile.js';
import { tidyRegistration } from '../shared/license-text.js';
import { sanitizeLastBackup } from '../shared/backup-format.js';

// Preferences that must be known before the database opens, so they live in a plain file
// in userData rather than in the database itself.
export const DB_FILE_NAME = 'apccmma.db';
export const LANGUAGES = ['en', 'tl', 'ceb'];
// Must match the [data-theme] blocks in src/styles.css.
export const THEME_IDS = ['obsidian', 'default', 'light', 'classic', 'olive', 'black-gold', 'deep-teal', 'burgundy', 'wine', 'slate', 'ice-blue', 'mint', 'sage', 'linen', 'shell', 'advent', 'christmas', 'ordinary-time', 'lent', 'holy-week', 'easter', 'pentecost', 'rose', 'season-auto'];
const FILE = 'config.json';

export const UPDATE_CHANNELS = ['stable', 'beta'];

const DEFAULTS = {
  database_path: null,
  default_language: 'en',
  theme: 'obsidian',
  // The theme last painted and whether the cloud has it yet (electron/theme-sync.js): { theme, updatedAt, dirty }, or null.
  theme_sync: null,
  preview_window_bounds: null,
  projector: PROJECTOR_SETTINGS_DEFAULTS,
  lower_third: LOWER_THIRD_DEFAULTS,
  welcome: WELCOME_DEFAULTS,
  remote_view: REMOTE_VIEW_DEFAULTS,
  // The read-only Musicians View (electron/musician-server.js): on or off, its port, and the access code in its QR link.
  musician_view: MUSICIAN_VIEW_DEFAULTS,
  // The network adapter the operator chose for the Remote view addresses (for example "Wi-Fi"). Null: pick the best one automatically.
  remote_adapter: null,
  // What the sanctuary failover surface draws: 'emblem' or 'blackout' (electron/watchdog.js).
  failover_mode: DEFAULT_FAILOVER_MODE,
  // Outputs pinned to a physical monitor on a physical GPU port (electron/edid-watchdog.js). Null: not pinned.
  display_locks: { projector: null },
  update_channel: 'stable',
  skipped_version: null,
  remind_after: null,
  cloud_url: '',
  // Cloud sync's background timer (Settings → Cloud sync → Auto-Sync). Off: plans and songs send only when the operator asks.
  cloud_auto_sync: true,
  pause_on_metered: false,
  eula_accepted: false,
  registered_church: null,
  registered_location: null,
  registered_at: null,
  // The parish profile shown across the app (electron/church-profile.js). Null: the registered church name is shown instead.
  church_name: null,
  // The ministry shown with the parish name, e.g. "Charismatic Music Ministry". Null: the generic "Music Ministry" is shown.
  ministry_name: null,
  // When the custom logo last changed, so the browser source fetches it again. Null: no custom logo, so the APCCMMA emblem is used.
  church_logo_version: null,
  // Where the parish is, shown on letterheads and the projector crest. Null: not shown.
  diocese: null,
  parish_location: null,
  // The logo's size in its round and square frames, in percent (shared/parish-profile.js), and a light disc behind it on dark screens.
  logo_scale: LOGO_SCALE_DEFAULT,
  logo_backing: false,
  // The clergy and liturgical team: one-click nameplates in the Lower Third drawer. [{ id, name, role }]
  clergy_roster: [],
  // True once the first-time setup wizard is done. Copies registered before the wizard existed count as done (see sanitize).
  onboarded: false,
  // The newest backup the operator made (Settings → Backup & restore): { at: ISO time, kind: 'snapshot' | 'full' }, or null. Automatic
  // snapshots and restores are not recorded: the badge is about copies that leave this laptop.
  last_backup: null,
};

/** The longest parish name the profile accepts. */
export const CHURCH_NAME_MAX_LENGTH = 100;

/** The longest ministry name the profile accepts. */
export const MINISTRY_NAME_MAX_LENGTH = 100;

/** The longest church name or location the registration accepts. */
export const REGISTRATION_MAX_LENGTH = 120;

/**
 * Checks the registration the operator typed, and returns it tidied: trimmed, with any run of spaces, tabs or line breaks inside made one space
 * (shared/license-text.js). Throws with a message the form can show, so a blank or oversized name is refused here rather than saved.
 */
export function validateRegistration(input) {
  const { church, location } = tidyRegistration(input);
  if (!church) throw new Error('Enter the church, parish, or ministry name.');
  if (!location) throw new Error('Enter the location or city.');
  if (church.length > REGISTRATION_MAX_LENGTH || location.length > REGISTRATION_MAX_LENGTH) {
    throw new Error(`Each name must be ${REGISTRATION_MAX_LENGTH} characters or fewer.`);
  }
  return { church, location };
}
// The smallest preview the operator can resize to. A saved size below this is treated as corrupt.
export const PREVIEW_MIN = { width: 480, height: 270 };

/** A saved window rectangle, or null when the stored value is missing or not a usable rectangle. */
function sanitizeBounds(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { x, y, width, height } = raw;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width < PREVIEW_MIN.width || height < PREVIEW_MIN.height) return null;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/** The theme sync's saved state: a painted theme id (never season-auto), an ISO time, and whether it is still unsent. */
function sanitizeThemeSync(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!THEME_IDS.includes(raw.theme) || raw.theme === 'season-auto') return null;
  if (typeof raw.updatedAt !== 'string' || Number.isNaN(Date.parse(raw.updatedAt))) return null;
  return { theme: raw.theme, updatedAt: raw.updatedAt, dirty: raw.dirty === true };
}

/** Keeps only known keys with valid values. Anything else falls back to the default. */
function sanitize(raw) {
  return {
    database_path: typeof raw.database_path === 'string' && raw.database_path.trim() ? raw.database_path : null,
    default_language: LANGUAGES.includes(raw.default_language) ? raw.default_language : DEFAULTS.default_language,
    theme: THEME_IDS.includes(raw.theme) ? raw.theme : DEFAULTS.theme,
    theme_sync: sanitizeThemeSync(raw.theme_sync),
    preview_window_bounds: sanitizeBounds(raw.preview_window_bounds),
    projector: sanitizeProjectorSettings(raw.projector),
    lower_third: sanitizeLowerThirdStyle(raw.lower_third),
    welcome: sanitizeWelcomeSettings(raw.welcome),
    remote_view: sanitizeRemoteView(raw.remote_view),
    musician_view: sanitizeMusicianView(raw.musician_view),
    remote_adapter: typeof raw.remote_adapter === 'string' && raw.remote_adapter.trim() ? raw.remote_adapter.trim().slice(0, 120) : null,
    failover_mode: sanitizeFailoverMode(raw.failover_mode),
    display_locks: sanitizeDisplayLocks(raw.display_locks),
    update_channel: UPDATE_CHANNELS.includes(raw.update_channel) ? raw.update_channel : DEFAULTS.update_channel,
    skipped_version: typeof raw.skipped_version === 'string' && raw.skipped_version.trim() ? raw.skipped_version.trim() : null,
    remind_after: Number.isFinite(raw.remind_after) ? raw.remind_after : null,
    cloud_url: checkCloudAddress(raw.cloud_url).ok ? checkCloudAddress(raw.cloud_url).address : '',
    cloud_auto_sync: raw.cloud_auto_sync !== false,
    pause_on_metered: raw.pause_on_metered === true,
    eula_accepted: raw.eula_accepted === true,
    registered_church: typeof raw.registered_church === 'string' && raw.registered_church.trim() ? raw.registered_church.trim() : null,
    registered_location: typeof raw.registered_location === 'string' && raw.registered_location.trim() ? raw.registered_location.trim() : null,
    registered_at: typeof raw.registered_at === 'string' && !Number.isNaN(Date.parse(raw.registered_at)) ? raw.registered_at : null,
    church_name:
      typeof raw.church_name === 'string' && raw.church_name.trim() ? raw.church_name.trim().slice(0, CHURCH_NAME_MAX_LENGTH) : null,
    ministry_name:
      typeof raw.ministry_name === 'string' && raw.ministry_name.trim() ? raw.ministry_name.trim().slice(0, MINISTRY_NAME_MAX_LENGTH) : null,
    church_logo_version: Number.isSafeInteger(raw.church_logo_version) && raw.church_logo_version > 0 ? raw.church_logo_version : null,
    diocese: sanitizeOptionalLine(raw.diocese, DIOCESE_MAX),
    parish_location: sanitizeOptionalLine(raw.parish_location, LOCATION_MAX),
    logo_scale: sanitizeLogoScale(raw.logo_scale),
    logo_backing: raw.logo_backing === true,
    clergy_roster: sanitizeRoster(raw.clergy_roster),
    // A copy that accepted the license before the wizard existed is already set up, so an update never puts a new screen in front of
    // an operator minutes before a Mass.
    onboarded: raw.onboarded === true || (raw.onboarded === undefined && raw.eula_accepted === true),
    last_backup: sanitizeLastBackup(raw.last_backup),
  };
}

export function readConfig(userData) {
  try {
    return sanitize(JSON.parse(fs.readFileSync(path.join(userData, FILE), 'utf8')));
  } catch {
    // First run, or an unreadable file. Defaults are safe: the local database.
    return { ...DEFAULTS };
  }
}

/** Merges `patch` into the stored config and writes it atomically (temp file, then rename). */
export function writeConfig(userData, patch) {
  // Refuse a bad value rather than quietly replacing the saved one with the default.
  if ('theme' in patch && !THEME_IDS.includes(patch.theme)) throw new Error('Unknown theme.');
  if ('default_language' in patch && !LANGUAGES.includes(patch.default_language)) {
    throw new Error('Language must be English, Tagalog, or Cebuano.');
  }
  const next = sanitize({ ...readConfig(userData), ...patch });
  const file = path.join(userData, FILE);
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(next, null, 2));
  fs.renameSync(temp, file);
  return next;
}

/** The database to open: the configured path, or the local file in userData. */
export function resolveDatabasePath(userData, config) {
  return config.database_path ?? defaultDatabasePath(userData);
}

export function defaultDatabasePath(userData) {
  return path.join(userData, DB_FILE_NAME);
}
