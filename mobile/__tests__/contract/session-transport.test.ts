// The app's sign-in headers, read by the server's own code (server/lib/auth.js, read-only here), so the two sides of B1 cannot drift apart:
// the header the app sends is the one the server reads as a user session, and never one it reads as a laptop's device token.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { authHeaders, credentialFromLogin, TOKEN_REQUEST } from '@/lib/auth/transport';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const auth = require('../../../server/lib/auth.js') as {
  userSessionToken: (headers: Record<string, string>) => string | null;
  bearerToken: (headers: Record<string, string>) => string | null;
};

const TOKEN = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';

test('the header-mode credential is read by the server as a user session, and never as a laptop token', () => {
  const headers = authHeaders({ mode: 'header', token: TOKEN });
  expect(auth.userSessionToken(headers)).toBe(TOKEN);
  expect(auth.bearerToken(headers)).toBeNull();
});

test('the cookie-mode credential (a server without B1, or an install from before it) still reads as the same session', () => {
  const headers = authHeaders({ mode: 'cookie', token: TOKEN });
  expect(auth.userSessionToken(headers)).toBe(TOKEN);
  expect(auth.bearerToken(headers)).toBeNull();
});

test('the login answer the server gives with B1 makes the app switch to the Session header', () => {
  const handlers = readFileSync(path.resolve(__dirname, '../../../server/lib/handlers.js'), 'utf8');
  // The server answers the app's own request field with the token and its expiry.
  expect(handlers).toContain(`body?.sessionTransport === '${TOKEN_REQUEST.sessionTransport}'`);
  expect(handlers).toMatch(/sessionToken: token, expiresAt: expires\.toISOString\(\)/);
  // Given both the body token and the cookie, the app takes the body token.
  expect(credentialFromLogin({ sessionToken: TOKEN }, `apccmma_session=${'z'.repeat(43)}; Path=/; HttpOnly`)).toEqual({ mode: 'header', token: TOKEN });
});
