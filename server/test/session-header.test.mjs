// The mobile app's sign-in (B1): login hands back the session token when asked, and every user route accepts it as
// `Authorization: Session <token>`. Checked here against a real Postgres (PGlite) with the actual schema:
//   - a bad, expired or revoked Session header is a 401, and never falls back to a cookie sent with it;
//   - a Session token keeps exactly the cookie's rules: 12 hours, 30 days with remember, ended by sign-out and by a password change;
//   - a Session token is refused on the laptop-only (Bearer) routes, and a laptop's Bearer token is refused on the user routes.
// Run with: node --test server/test/session-header.test.mjs
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { createApi } from '../lib/handlers.js';
import { createPlanSyncApi } from '../lib/plan-sync.js';
import { createPlanEditingApi } from '../lib/plan-editing.js';
import { createSongsSyncApi } from '../lib/songs-sync.js';
import { hashPassword, hashToken, userSessionToken } from '../lib/auth.js';
import { tagFromQuery } from '../lib/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = fs.readFileSync(path.join(here, '..', 'db', 'schema.sql'), 'utf8');
const SECRET = randomBytes(32).toString('hex');
const PASSWORD = `Test-${randomBytes(16).toString('base64url')}`;
const NEW_PASSWORD = `New-${randomBytes(16).toString('base64url')}`;
const CHURCH = '00000000-0000-4000-8000-00000000000a';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let pg;
let clock;
let plannerId;
let laptop;

const sql = tagFromQuery((text, params) => pg.query(text, params));
const transaction = (work) => pg.transaction((tx) => work(tagFromQuery((t, v) => tx.query(t, v))));
const web = () => createApi({ sql, secret: SECRET, now: () => clock });
const sync = () => createPlanSyncApi({ sql, transaction, secret: SECRET, now: () => clock });
const editing = () => createPlanEditingApi({ sql, transaction, secret: SECRET, now: () => clock });
const songsSync = () => createSongsSyncApi({ sql, transaction, secret: SECRET, now: () => clock });

const later = (ms) => {
  clock = new Date(clock.getTime() + ms);
};

const asSession = (token) => ({ authorization: `Session ${token}` });
const asBearer = (token) => ({ authorization: `Bearer ${token}` });
const get = (headers) => ({ httpMethod: 'GET', headers });
const post = (headers, body) => ({ httpMethod: 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });

/** Signs in as the mobile app does, and returns the token from the body. */
async function phoneSignIn(extra = {}) {
  const res = await web().login(post({}, { username: 'planner', password: PASSWORD, sessionTransport: 'header', ...extra }));
  assert.equal(res.statusCode, 200, res.body);
  const body = JSON.parse(res.body);
  assert.equal(typeof body.sessionToken, 'string');
  return { token: body.sessionToken, expiresAt: body.expiresAt, cookie: res.headers['Set-Cookie'].split(';')[0] };
}

async function browserCookie() {
  const res = await web().login(post({}, { username: 'planner', password: PASSWORD }));
  assert.equal(res.statusCode, 200, res.body);
  return res.headers['Set-Cookie'].split(';')[0];
}

const me = (headers) => web().me(get(headers));

before(async () => {
  pg = new PGlite();
  await pg.exec(SCHEMA);
});

beforeEach(async () => {
  clock = new Date('2026-12-19T08:00:00Z');
  await pg.exec('TRUNCATE rate_limits, audit_log, device_tokens, sessions, users, plans, songs, devices, churches CASCADE;');
  await pg.query(`INSERT INTO churches (id, display_code, name) VALUES ($1, 'K7QM-4XD2', 'St Mary')`, [CHURCH]);
  plannerId = (await pg.query(
    `INSERT INTO users (id, church_id, username, display_name, role, password_hash, must_change_password)
     VALUES (gen_random_uuid(), $1, 'planner', 'Planner', 'planner', $2, false) RETURNING id`,
    [CHURCH, await hashPassword(PASSWORD)],
  )).rows[0].id;
  laptop = randomBytes(32).toString('base64url');
  await pg.query(`INSERT INTO device_tokens (token_hash, church_id, user_id, device_name) VALUES ($1, $2, $3, 'Booth')`, [hashToken(laptop, SECRET), CHURCH, plannerId]);
});

// ---- The login answer ----

test('login returns the token and its expiry only when the app asks; the browser still gets the cookie alone', async () => {
  const phone = await phoneSignIn();
  assert.match(phone.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(phone.expiresAt, new Date(clock.getTime() + 12 * HOUR).toISOString());
  assert.equal(phone.cookie, `apccmma_session=${phone.token}`, 'the body and the cookie carry the same session');

  const res = await web().login(post({}, { username: 'planner', password: PASSWORD }));
  const body = JSON.parse(res.body);
  assert.equal('sessionToken' in body, false);
  assert.equal('expiresAt' in body, false);
  // Only the literal value asks for it.
  const other = JSON.parse((await web().login(post({}, { username: 'planner', password: PASSWORD, sessionTransport: 'cookie' }))).body);
  assert.equal('sessionToken' in other, false);
});

test('a wrong password with sessionTransport gets no token', async () => {
  const res = await web().login(post({}, { username: 'planner', password: 'Wrong-password-123', sessionTransport: 'header' }));
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.includes('sessionToken'), false);
});

// ---- 1. A bad Session header is a 401, never rescued by a cookie ----

test('a valid Session header signs the request in', async () => {
  const { token } = await phoneSignIn();
  const res = await me(asSession(token));
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).user.username, 'planner');
});

test('an unknown, malformed or empty Session header is a 401', async () => {
  for (const authorization of [
    `Session ${randomBytes(32).toString('base64url')}`,
    'Session',
    'Session ',
    'Session a b',
    `Session  ${'x'.repeat(10)} extra`,
  ]) {
    assert.equal((await me({ authorization })).statusCode, 401, authorization);
  }
});

test('a bad, expired or revoked Session header never falls back to a valid cookie sent with it', async () => {
  const cookie = await browserCookie();
  assert.equal((await me({ cookie })).statusCode, 200, 'the cookie on its own is good');

  const unknown = randomBytes(32).toString('base64url');
  assert.equal((await me({ cookie, authorization: `Session ${unknown}` })).statusCode, 401, 'unknown token');
  assert.equal((await me({ cookie, authorization: 'Session' })).statusCode, 401, 'malformed header');

  const revoked = await phoneSignIn();
  await web().logout(post(asSession(revoked.token)));
  assert.equal((await me({ cookie, ...asSession(revoked.token) })).statusCode, 401, 'revoked token');

  // The same rule on a planner route and on a save.
  assert.equal((await web().plans(get({ cookie, authorization: `Session ${unknown}` }))).statusCode, 401);
  assert.equal((await editing().listSongs(get({ cookie, authorization: `Session ${unknown}` }))).statusCode, 401);
});

test('an expired Session header with a fresh cookie is still a 401', async () => {
  const old = await phoneSignIn();
  later(12 * HOUR + 60_000);
  const cookie = await browserCookie();
  assert.equal((await me({ cookie })).statusCode, 200);
  assert.equal((await me({ cookie, ...asSession(old.token) })).statusCode, 401);
});

test('userSessionToken: the Session header wins over the cookie; without one, the cookie is read', () => {
  assert.equal(userSessionToken({ Authorization: 'Session abc', Cookie: 'apccmma_session=xyz' }), 'abc');
  assert.equal(userSessionToken({ authorization: 'Session', cookie: 'apccmma_session=xyz' }), null);
  assert.equal(userSessionToken({ cookie: 'apccmma_session=xyz' }), 'xyz');
  // A laptop's Bearer header is not a user credential; the cookie (if any) is what counts.
  assert.equal(userSessionToken({ authorization: 'Bearer abc' }), null);
  assert.equal(userSessionToken({}), null);
});

// ---- 2. The same lifetime and endings as the cookie ----

test('a Session token lasts 12 hours, like the cookie', async () => {
  const { token } = await phoneSignIn();
  later(12 * HOUR - 60_000);
  assert.equal((await me(asSession(token))).statusCode, 200);
  later(2 * 60_000);
  assert.equal((await me(asSession(token))).statusCode, 401);
});

test('with remember, a Session token lasts 30 days, like the cookie', async () => {
  const start = clock.getTime();
  const { token, expiresAt } = await phoneSignIn({ remember: true });
  assert.equal(expiresAt, new Date(start + 30 * DAY).toISOString());
  later(30 * DAY - 60_000);
  assert.equal((await me(asSession(token))).statusCode, 200);
  later(2 * 60_000);
  assert.equal((await me(asSession(token))).statusCode, 401);
});

test('signing out with the Session header ends that session, and only that one', async () => {
  const phone = await phoneSignIn();
  const cookie = await browserCookie();
  const res = await web().logout(post(asSession(phone.token)));
  assert.equal(res.statusCode, 200);
  assert.equal((await me(asSession(phone.token))).statusCode, 401);
  assert.equal((await me({ cookie })).statusCode, 200, 'the browser stays signed in');
  const left = (await pg.query('SELECT token_hash FROM sessions')).rows.map((r) => r.token_hash);
  assert.equal(left.includes(hashToken(phone.token, SECRET)), false);
});

test('a password change from the phone keeps the phone signed in and ends every other session', async () => {
  const phone = await phoneSignIn();
  const otherPhone = await phoneSignIn();
  const cookie = await browserCookie();
  const res = await web().changePassword(post(asSession(phone.token), { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }));
  assert.equal(res.statusCode, 200, res.body);
  assert.equal((await me(asSession(phone.token))).statusCode, 200, 'this phone stays signed in');
  assert.equal((await me(asSession(otherPhone.token))).statusCode, 401, 'another phone is signed out');
  assert.equal((await me({ cookie })).statusCode, 401, 'the browser is signed out');
});

test('a password change in the browser ends the phone\'s Session token', async () => {
  const phone = await phoneSignIn();
  const cookie = await browserCookie();
  const res = await web().changePassword(post({ cookie }, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }));
  assert.equal(res.statusCode, 200, res.body);
  assert.equal((await me({ cookie })).statusCode, 200);
  assert.equal((await me(asSession(phone.token))).statusCode, 401);
});

test('disabling the user ends their Session tokens at once', async () => {
  const { token } = await phoneSignIn();
  await pg.query('UPDATE users SET disabled = true WHERE id = $1', [plannerId]);
  assert.equal((await me(asSession(token))).statusCode, 401);
  assert.equal(Number((await pg.query('SELECT COUNT(*) AS n FROM sessions')).rows[0].n), 0);
});

// ---- 3. User tokens and laptop tokens never cross ----

test('a Session token is refused on the laptop-only routes, in either header scheme', async () => {
  const { token } = await phoneSignIn();
  for (const headers of [asSession(token), asBearer(token)]) {
    const push = await sync().pushPlans(post(headers, { plans: [] }));
    assert.equal(push.statusCode, 401, `plan-sync-push with ${headers.authorization.split(' ')[0]}`);
    const songs = await songsSync().pushSongs(post(headers, { songs: [] }));
    assert.equal(songs.statusCode, 401, `songs-sync with ${headers.authorization.split(' ')[0]}`);
  }
});

test('a user Session token sent as Bearer is not a laptop: plan-create refuses it', async () => {
  const { token } = await phoneSignIn();
  const res = await sync().createPlan(post(asBearer(token), { id: randomUUID(), name: 'Advent', date: '2026-12-20', kind: 'mass', items: [] }));
  assert.equal(res.statusCode, 401);
});

test('with the Session header, plan-create works as the signed-in user', async () => {
  const { token } = await phoneSignIn();
  const id = randomUUID();
  const res = await sync().createPlan(post(asSession(token), { id, name: 'Advent', date: '2026-12-20', kind: 'mass', items: [] }));
  assert.equal(res.statusCode, 201, res.body);
  const audit = (await pg.query(`SELECT actor_user_id FROM audit_log WHERE action = 'plan.created' AND target_plan_id = $1`, [id])).rows;
  assert.equal(audit[0]?.actor_user_id, plannerId);
});

test('a laptop Bearer token is refused on the user routes, and is not a session in the Session scheme either', async () => {
  // The laptop's token still works where it belongs.
  assert.equal((await sync().pushPlans(post(asBearer(laptop), { plans: [] }))).statusCode, 200);
  for (const headers of [asBearer(laptop), asSession(laptop)]) {
    const scheme = headers.authorization.split(' ')[0];
    assert.equal((await me(headers)).statusCode, 401, `me with ${scheme}`);
    assert.equal((await web().plans(get(headers))).statusCode, 401, `plans with ${scheme}`);
    assert.equal((await editing().listSongs(get(headers))).statusCode, 401, `songs-list with ${scheme}`);
    const save = await editing().savePlan(post(headers, { id: randomUUID(), baseUpdatedAt: clock.toISOString(), items: [] }));
    assert.equal(save.statusCode, 401, `plan-save with ${scheme}`);
    assert.equal((await web().changePassword(post(headers, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }))).statusCode, 401, `change-password with ${scheme}`);
  }
});

test('signing out with a laptop token does not unlink the laptop', async () => {
  await web().logout(post(asSession(laptop)));
  await web().logout(post(asBearer(laptop)));
  assert.equal((await sync().pushPlans(post(asBearer(laptop), { plans: [] }))).statusCode, 200);
});
