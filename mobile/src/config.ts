// Values that come from app.config.ts at build time. Never a secret: these are bundled into the app.
import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string; linkHost?: string; privacyUrl?: string | null };

/** The API origin (https, no trailing slash). app.config.ts has already checked it. */
export const API_BASE_URL: string = extra.apiUrl ?? process.env.EXPO_PUBLIC_API_URL ?? 'https://music-ministry-app.vercel.app';

/** The host whose /login.html links open the app. */
export const LINK_HOST: string = extra.linkHost ?? new URL(API_BASE_URL).host;

/** The public privacy policy (EXPO_PUBLIC_PRIVACY_URL), or null when the build has none. https only. */
export const PRIVACY_URL: string | null = extra.privacyUrl && /^https:\/\//.test(extra.privacyUrl) ? extra.privacyUrl : null;

/** This app's own version, from app.config.ts. Shown in More; the laptop version comes live from /api/health. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '0.0.0';
