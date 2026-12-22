// Invite links and the church code field, with the website's rules (web/js/login.js): a church code is XXXX-XXXX with no I, O, 0 or 1; a
// link may carry ?church= and ?mode=planner|booth. A link only fills in the code and the tab. It never sets a church name: only a real sign-in
// proves which church a code belongs to.

export type SignInMode = 'planner' | 'booth';

export const CHURCH_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const CODE_CHAR = /[A-HJ-NP-Z2-9]/;

/** What a church code field says while typing: the tidied value and its state. */
export function formatChurchCode(raw: string): { value: string; state: 'empty' | 'typing' | 'invalid' | 'complete'; hint: string } {
  const chars = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const value = chars.length > 4 ? `${chars.slice(0, 4)}-${chars.slice(4)}` : chars;
  if (!chars) return { value, state: 'empty', hint: '' };
  if ([...chars].some((c) => !CODE_CHAR.test(c))) return { value, state: 'invalid', hint: 'Church codes never use the letters I or O, or the digits 0 or 1' };
  if (!CHURCH_CODE_PATTERN.test(value)) {
    const left = 8 - chars.length;
    return { value, state: 'typing', hint: `${left} more character${left === 1 ? '' : 's'}` };
  }
  return { value, state: 'complete', hint: '' };
}

export const isChurchCode = (value: unknown): value is string => typeof value === 'string' && CHURCH_CODE_PATTERN.test(value);

export interface InviteLink {
  churchCode: string | null;
  mode: SignInMode | null;
}

/**
 * Reads an invite link: apccmma://sign-in?church=…&mode=…, or https://<link host>/login.html?church=…&mode=… (Universal Link / App Link).
 * Null for any other address, including the right path on another host.
 */
export function parseInviteLink(url: string, linkHost: string): InviteLink | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const isApp = parsed.protocol === 'apccmma:' && (parsed.hostname === 'sign-in' || parsed.pathname.replace(/^\/+/, '') === 'sign-in');
  const isWeb = parsed.protocol === 'https:' && parsed.host.toLowerCase() === linkHost.toLowerCase() && /^\/login(\.html)?$/.test(parsed.pathname);
  if (!isApp && !isWeb) return null;
  const church = formatChurchCode(parsed.searchParams.get('church') ?? '');
  const modeParam = parsed.searchParams.get('mode');
  return {
    churchCode: church.state === 'complete' ? church.value : null,
    mode: modeParam === 'planner' || modeParam === 'booth' ? modeParam : null,
  };
}

/** Where the app opens after signing in: Booth Sync lands on Sync, Planner on Plans. Booth Sync is a sign-in choice, not a server role. */
export const landingTabFor = (mode: SignInMode): '/(tabs)/sync' | '/(tabs)/plans' => (mode === 'booth' ? '/(tabs)/sync' : '/(tabs)/plans');

/** The sign-in button's words for a mode. */
export const signInLabel = (mode: SignInMode): string => (mode === 'booth' ? 'Sync login' : 'Sign in');
