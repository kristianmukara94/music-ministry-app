// The app's native configuration. Everything that changes between hosts comes from the environment, so moving the website from Vercel to
// Hostinger is a rebuild with a new EXPO_PUBLIC_API_URL, not a code change. EXPO_PUBLIC_* values are bundled into the app in plain text:
// only the public API origin goes there, never a secret.
import type { ConfigContext, ExpoConfig } from 'expo/config';

/** The website the church laptop already talks to (electron/cloud-address.js). */
const DEFAULT_API_URL = 'https://music-ministry-app.vercel.app';

const isDevBuild = process.env.APP_VARIANT === 'development';

/** The API origin: https only, no path, no trailing slash. A plain-http address is refused outside a development build. */
export function apiOrigin(raw: string | undefined, allowHttp: boolean): string {
  const value = (raw ?? '').trim() || DEFAULT_API_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`EXPO_PUBLIC_API_URL is not a valid address: ${value}`);
  }
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    throw new Error('EXPO_PUBLIC_API_URL must use https:// (plain http is allowed only in a development build).');
  }
  return url.origin;
}

const API_URL = apiOrigin(process.env.EXPO_PUBLIC_API_URL, isDevBuild);
/** The host whose /login.html?church=…&mode=… links open the app (Universal Links / App Links). Defaults to the API host. */
const LINK_HOST = (process.env.EXPO_PUBLIC_LINK_HOST ?? '').trim() || new URL(API_URL).host;
const BUNDLE_ID = (process.env.APP_BUNDLE_ID ?? '').trim() || 'com.apccmma.planner';
const VERSION = '1.0.0';
/** The Expo project that builds and updates the app (`eas init` prints it). Not a secret. */
const EAS_PROJECT_ID = (process.env.EAS_PROJECT_ID ?? '').trim() || 'ba5d56d0-d00f-4512-876e-71be96673388';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: isDevBuild ? 'APCCMMA (Dev)' : 'APCCMMA',
  slug: 'apccmma-mobile',
  // No web version: without this, publishing an update for all platforms tries to bundle one and fails.
  platforms: ['ios', 'android'],
  owner: (process.env.EXPO_OWNER ?? '').trim() || 'kristianmukara94s-team',
  version: VERSION,
  // Over-the-air updates (src/lib/updates.ts). The runtime version is a fingerprint of the native side, so an app only ever gets JavaScript it
  // can run. Which channel a build listens to is set in eas.json.
  ...(EAS_PROJECT_ID
    ? {
        runtimeVersion: { policy: 'fingerprint' as const },
        updates: { url: `https://u.expo.dev/${EAS_PROJECT_ID}`, checkAutomatically: 'ON_LOAD' as const, fallbackToCacheTimeout: 0 },
      }
    : { updates: { enabled: false } }),
  scheme: 'apccmma',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: isDevBuild ? `${BUNDLE_ID}.dev` : BUNDLE_ID,
    deploymentTarget: '16.4',
    buildNumber: '1',
    supportsTablet: true,
    requireFullScreen: false,
    associatedDomains: [`applinks:${LINK_HOST}`],
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      NSFaceIDUsageDescription: 'Face ID unlocks APCCMMA without typing your password again.',
      ITSAppUsesNonExemptEncryption: false,
      UIRequiresFullScreen: false,
    },
    // Required-reason APIs used by the app and React Native itself. Expo modules ship their own manifests, which Xcode merges with this one.
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
      ],
      NSPrivacyCollectedDataTypes: [
        {
          NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeUserID',
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
        {
          NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeOtherUserContent',
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
        },
      ],
    },
  },
  android: {
    package: isDevBuild ? `${BUNDLE_ID}.dev` : BUNDLE_ID,
    versionCode: 1,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      monochromeImage: './assets/adaptive-icon-monochrome.png',
      backgroundColor: '#0F0F0F',
    },
    // Only what the app needs. expo-local-authentication adds USE_BIOMETRIC / USE_FINGERPRINT itself.
    permissions: [],
    blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE'],
    predictiveBackGestureEnabled: true,
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [{ scheme: 'https', host: LINK_HOST, pathPrefix: '/login.html' }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    ['expo-secure-store', { configureAndroidBackup: true }],
    ['expo-local-authentication', { faceIDPermission: 'Face ID unlocks APCCMMA without typing your password again.' }],
    [
      'expo-splash-screen',
      { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: '#0F0F0F', dark: { backgroundColor: '#0F0F0F' } },
    ],
    [
      'expo-build-properties',
      {
        android: {
          // Compiled against 37 because the Expo SDK 58 libraries require it (checkDebugAarMetadata fails on 36). The target, which is what
          // Google Play checks and what sets run-time behaviour, is 36.
          compileSdkVersion: 37,
          targetSdkVersion: 36,
          usesCleartextTraffic: false,
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
        },
      },
    ],
  ],
  experiments: { typedRoutes: true },
  extra: {
    apiUrl: API_URL,
    linkHost: LINK_HOST,
    // The public privacy policy the stores require (App Store Connect and Play Console ask for the same URL). Shown in More > Privacy.
    privacyUrl: (process.env.EXPO_PUBLIC_PRIVACY_URL ?? '').trim() || null,
    eas: EAS_PROJECT_ID ? { projectId: EAS_PROJECT_ID } : undefined,
  },
});
