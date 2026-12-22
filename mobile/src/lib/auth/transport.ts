// How a signed-in user's session token travels. Pure, so it is tested without a network.
//
// Two shapes, chosen from the login answer:
//   'header'  The server has backend change B1 (ARCHITECTURE.md §A; server/lib/auth.js userSessionToken): login returns `sessionToken` in its JSON when asked, and every user
//             route accepts `Authorization: Session <token>`. A distinct scheme, not `Bearer`: the laptop-only routes read `Bearer` as a
//             device token, so a user token can never be mistaken for one, and plan-create/plan-delete (which try a Bearer token first)
//             still fall through to the user session.
//   'cookie'  Today's server: the token is only in Set-Cookie (`apccmma_session`, HttpOnly). The app reads it from the login answer and
//             sends it back as a Cookie header on each request.
// Either way the token is kept only in the device's secure store (expo-secure-store), never in plain storage, and the password is never kept.

export const SESSION_COOKIE = 'apccmma_session';
/** The login body field that asks a B1 server to put the token in the answer. Ignored by a server without B1. */
export const TOKEN_REQUEST = { sessionTransport: 'header' } as const;

export type TransportMode = 'header' | 'cookie';

export interface SessionCredential {
  mode: TransportMode;
  token: string;
}

const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

/** The session token from a Set-Cookie header (one or several cookies, possibly folded into one line by the platform), or null. */
export function tokenFromSetCookie(header: string | null | undefined): string | null {
  if (!header) return null;
  // A folded header joins cookies with ", " but Expires values contain ", " too, so match the cookie by name instead of splitting.
  const match = new RegExp(`(?:^|[;,]\\s*)${SESSION_COOKIE}=([^;,\\s]*)`).exec(header);
  const value = match?.[1] ?? '';
  return TOKEN.test(value) ? value : null;
}

/** The credential a successful login gives, or null when the platform hid the token (see RELEASE_CHECKLIST.md: device check). */
export function credentialFromLogin(body: { sessionToken?: unknown }, setCookie: string | null | undefined): SessionCredential | null {
  if (typeof body.sessionToken === 'string' && TOKEN.test(body.sessionToken)) return { mode: 'header', token: body.sessionToken };
  const fromCookie = tokenFromSetCookie(setCookie);
  return fromCookie ? { mode: 'cookie', token: fromCookie } : null;
}

/** The headers that carry the credential. Never an Origin header: the server's cross-site check must see a native request as one. */
export function authHeaders(credential: SessionCredential | null): Record<string, string> {
  if (!credential) return {};
  return credential.mode === 'header'
    ? { Authorization: `Session ${credential.token}` }
    : { Cookie: `${SESSION_COOKIE}=${credential.token}` };
}
