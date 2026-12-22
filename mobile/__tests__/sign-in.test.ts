// Sign-in: Planner vs Booth Sync, invite links (?church=&mode=), the church code field, how the token travels, CAPS, and session storage.
import * as SecureStore from 'expo-secure-store';
import { CHURCH_CODE_PATTERN, formatChurchCode, isChurchCode, landingTabFor, parseInviteLink, signInLabel } from '@/lib/auth/deepLink';
import { authHeaders, credentialFromLogin, SESSION_COOKIE, TOKEN_REQUEST, tokenFromSetCookie } from '@/lib/auth/transport';
import { capsLikely } from '@/lib/auth/caps';
import { clearSession, expiryOf, isExpired, loadSession, REMEMBER_MS, saveSession, SESSION_MS, type StoredSession } from '@/lib/auth/session';

const HOST = 'music-ministry-app.vercel.app';
const TOKEN = 'abcDEF0123456789_-abcdefXYZ';

describe('Planner and Booth Sync', () => {
  test('Booth Sync lands on Sync and says "Sync login"; Planner lands on Plans and says "Sign in"', () => {
    expect(landingTabFor('booth')).toBe('/(tabs)/sync');
    expect(landingTabFor('planner')).toBe('/(tabs)/plans');
    expect(signInLabel('booth')).toBe('Sync login');
    expect(signInLabel('planner')).toBe('Sign in');
  });
});

describe('invite links', () => {
  test('the website link and the app link both fill in the code and the mode', () => {
    expect(parseInviteLink(`https://${HOST}/login.html?church=ptgs-x2d9&mode=booth`, HOST)).toEqual({ churchCode: 'PTGS-X2D9', mode: 'booth' });
    expect(parseInviteLink(`https://${HOST}/login?church=PTGSX2D9`, HOST)).toEqual({ churchCode: 'PTGS-X2D9', mode: null });
    expect(parseInviteLink('apccmma://sign-in?church=PTGS-X2D9&mode=planner', HOST)).toEqual({ churchCode: 'PTGS-X2D9', mode: 'planner' });
  });

  test('a bad code or an unknown mode is dropped, not guessed', () => {
    expect(parseInviteLink(`https://${HOST}/login.html?church=OOOO-1111&mode=admin`, HOST)).toEqual({ churchCode: null, mode: null });
  });

  test('another host, another path or a broken address is not an invite', () => {
    expect(parseInviteLink('https://evil.example/login.html?church=PTGS-X2D9', HOST)).toBeNull();
    expect(parseInviteLink(`https://${HOST}/plans.html?church=PTGS-X2D9`, HOST)).toBeNull();
    expect(parseInviteLink(`http://${HOST}/login.html?church=PTGS-X2D9`, HOST)).toBeNull();
    expect(parseInviteLink('not a url', HOST)).toBeNull();
  });
});

describe('church code field', () => {
  test('it tidies as you type and says what is missing', () => {
    expect(formatChurchCode('ptgs')).toMatchObject({ value: 'PTGS', state: 'typing', hint: '4 more characters' });
    expect(formatChurchCode('ptgsx2d9')).toMatchObject({ value: 'PTGS-X2D9', state: 'complete' });
    expect(formatChurchCode('PTGS-X2D')).toMatchObject({ state: 'typing', hint: '1 more character' });
    expect(formatChurchCode('')).toMatchObject({ state: 'empty' });
  });

  test('I, O, 0 and 1 are never in a code', () => {
    expect(formatChurchCode('PTGO')).toMatchObject({ state: 'invalid' });
    expect(isChurchCode('PTG1-X2D9')).toBe(false);
    expect(isChurchCode('PTGS-X2D9')).toBe(true);
    expect(CHURCH_CODE_PATTERN.test('ptgs-x2d9')).toBe(false);
  });
});

describe('session token transport', () => {
  test('a server with the token in its answer uses the Session scheme, never Bearer', () => {
    const credential = credentialFromLogin({ sessionToken: TOKEN }, null);
    expect(credential).toEqual({ mode: 'header', token: TOKEN });
    const headers = authHeaders(credential);
    expect(headers).toEqual({ Authorization: `Session ${TOKEN}` });
    expect(JSON.stringify(headers)).not.toMatch(/Bearer/);
  });

  test('today’s server: the token is read from Set-Cookie and sent back as a Cookie', () => {
    const folded = `other=1; Path=/, ${SESSION_COOKIE}=${TOKEN}; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=Sat, 19 Dec 2026 10:00:00 GMT`;
    expect(tokenFromSetCookie(folded)).toBe(TOKEN);
    const credential = credentialFromLogin({}, folded);
    expect(authHeaders(credential)).toEqual({ Cookie: `${SESSION_COOKIE}=${TOKEN}` });
  });

  test('no token, a cleared cookie or a malformed token gives no credential', () => {
    expect(credentialFromLogin({}, null)).toBeNull();
    expect(tokenFromSetCookie(`${SESSION_COOKIE}=; Max-Age=0`)).toBeNull();
    expect(credentialFromLogin({ sessionToken: 'short' }, null)).toBeNull();
    expect(authHeaders(null)).toEqual({});
  });

  test('the login asks for the token in the answer, and never sends an Origin', () => {
    expect(TOKEN_REQUEST).toEqual({ sessionTransport: 'header' });
    expect(Object.keys(authHeaders({ mode: 'header', token: TOKEN }))).not.toContain('Origin');
  });
});

test('CAPS shows after three capital letters in a row, not for digits or mixed case', () => {
  expect(capsLikely(['A', 'B', 'C'])).toBe(true);
  expect(capsLikely(['a', 'B', 'C'])).toBe(false);
  expect(capsLikely(['A', '1', 'B'])).toBe(false);
  expect(capsLikely(['x', 'Ñ', 'É', 'Ü'])).toBe(true);
});

describe('stored session', () => {
  const login = new Date('2026-12-18T10:00:00.000Z');
  const session: StoredSession = {
    credential: { mode: 'cookie', token: TOKEN },
    user: { displayName: 'Ana', role: 'planner', mustChangePassword: false },
    churchName: 'Assumption Parish',
    churchCode: 'PTGS-X2D9',
    expiresAt: expiryOf(login, false),
    remember: false,
    mode: 'planner',
  };

  test('a sign-in lasts 12 hours, or 30 days with Stay signed in, unless the server says otherwise', () => {
    expect(Date.parse(expiryOf(login, false)) - login.getTime()).toBe(SESSION_MS);
    expect(Date.parse(expiryOf(login, true)) - login.getTime()).toBe(REMEMBER_MS);
    expect(expiryOf(login, true, '2026-12-20T00:00:00.000Z')).toBe('2026-12-20T00:00:00.000Z');
    expect(isExpired(session, new Date(login.getTime() + SESSION_MS - 1))).toBe(false);
    expect(isExpired(session, new Date(login.getTime() + SESSION_MS))).toBe(true);
  });

  test('it lives only in the secure store, readable only on this device while unlocked, and never holds a password', async () => {
    await saveSession(session);
    const [, raw, options] = (SecureStore.setItemAsync as jest.Mock).mock.calls.at(-1) as [string, string, { keychainAccessible: unknown }];
    expect(options.keychainAccessible).toBe(SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY);
    expect(raw).not.toMatch(/"password"\s*:/i);
    expect(await loadSession()).toEqual(session);
    await clearSession();
    expect(await loadSession()).toBeNull();
  });
});
