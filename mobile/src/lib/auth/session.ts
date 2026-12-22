// The signed-in session, kept only in the device's secure store (iOS Keychain / Android Keystore via expo-secure-store), readable only while
// the device is unlocked and never backed up to another device. The password is never stored. There is no refresh token on the server: when
// the 12-hour (or 30-day "Stay signed in") session ends, the person signs in again; biometrics only unlock a session that is still valid.
import * as SecureStore from 'expo-secure-store';
import type { SessionCredential } from './transport';
import type { SignInMode } from './deepLink';
import type { WireUser } from '../api/types';

const KEY = 'apccmma.session.v1';
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** server/lib/auth.js SESSION_HOURS and REMEMBER_DAYS. */
export const SESSION_MS = 12 * 60 * 60 * 1000;
export const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;

export interface StoredSession {
  credential: SessionCredential;
  user: WireUser;
  churchName: string;
  churchCode: string;
  /** ISO time the server session ends (from the server when it says, else worked out from the login time). */
  expiresAt: string;
  remember: boolean;
  mode: SignInMode;
}

/** When a session that started at `loginAt` ends: the server's own time when it sent one, else 12 h or 30 days. */
export function expiryOf(loginAt: Date, remember: boolean, serverExpiresAt?: string): string {
  if (serverExpiresAt && !Number.isNaN(Date.parse(serverExpiresAt))) return new Date(serverExpiresAt).toISOString();
  return new Date(loginAt.getTime() + (remember ? REMEMBER_MS : SESSION_MS)).toISOString();
}

export const isExpired = (session: Pick<StoredSession, 'expiresAt'>, now: Date = new Date()): boolean => Date.parse(session.expiresAt) <= now.getTime();

function isStoredSession(value: unknown): value is StoredSession {
  const v = value as StoredSession | null;
  return Boolean(
    v &&
      typeof v === 'object' &&
      v.credential &&
      (v.credential.mode === 'header' || v.credential.mode === 'cookie') &&
      typeof v.credential.token === 'string' &&
      v.user &&
      typeof v.user.role === 'string' &&
      typeof v.expiresAt === 'string',
  );
}

export async function loadSession(): Promise<StoredSession | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY, OPTIONS);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isStoredSession(parsed) ? parsed : null;
  } catch {
    // An unreadable entry (a restored backup, a changed device passcode) is as good as signed out.
    return null;
  }
}

export async function saveSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(session), OPTIONS);
}

export async function clearSession(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(KEY, OPTIONS);
  } catch {
    // Nothing stored is the goal; a missing item is fine.
  }
}
