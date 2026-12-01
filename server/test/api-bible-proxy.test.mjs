// Tests for the API.Bible proxy: signed-in users only, the key never leaves the server, only the two read-only requests are allowed.
// Run with: node --test server/test/api-bible-proxy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { API_BIBLE_PROXY_MESSAGES, createApiBibleProxy } from '../lib/api-bible-proxy.js';
import { LOADERS } from '../lib/vercel-adapter.js';

const BIBLE = 'b907c8622b59a1f7-01';

function setup({ env = { API_BIBLE_KEY: 'server-secret' }, user = { userId: 1, churchId: 1 }, status = 200, throwFetch = false } = {}) {
  const calls = [];
  const handler = createApiBibleProxy({
    env,
    authenticate: async () => user,
    fetchImpl: async (url, init) => {
      calls.push({ url, key: init.headers['api-key'] });
      if (throwFetch) throw new TypeError('fetch failed');
      return new Response('{"data":[]}', { status });
    },
  });
  return { calls, handler };
}

const get = (query) => ({ httpMethod: 'GET', headers: {}, queryStringParameters: query });

test('lists the Bibles with the server key, and the key is never in the answer', async () => {
  const { calls, handler } = setup();
  const res = await handler(get());
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, '{"data":[]}');
  assert.deepEqual(calls, [{ url: 'https://rest.api.bible/v1/bibles?include-full-details=true', key: 'server-secret' }]);
  assert.ok(!JSON.stringify(res).includes('server-secret'));
});

test('fetches one chapter with the reader options', async () => {
  const { calls, handler } = setup();
  const res = await handler(get({ bibleId: BIBLE, chapterId: 'WIS.3' }));
  assert.equal(res.statusCode, 200);
  assert.equal(calls[0].url, `https://rest.api.bible/v1/bibles/${BIBLE}/chapters/WIS.3?content-type=json&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true`);
});

test('only well-formed requests reach API.Bible', async () => {
  const { calls, handler } = setup();
  for (const query of [{ bibleId: BIBLE }, { chapterId: 'WIS.3' }, { bibleId: '../x', chapterId: 'WIS.3' }, { bibleId: BIBLE, chapterId: 'WIS.3/../../bibles' }, { bibleId: BIBLE, chapterId: 'WIS.intro' }]) {
    const res = await handler(get(query));
    assert.equal(res.statusCode, 400, JSON.stringify(query));
    assert.equal(JSON.parse(res.body).error, API_BIBLE_PROXY_MESSAGES.badRequest);
  }
  assert.equal(calls.length, 0);
});

test('signed-out users, other methods and a server with no key are refused', async () => {
  const signedOut = setup({ user: null });
  assert.equal((await signedOut.handler(get())).statusCode, 401);
  assert.equal(signedOut.calls.length, 0);
  const post = setup();
  assert.equal((await post.handler({ httpMethod: 'POST', headers: {}, queryStringParameters: {} })).statusCode, 405);
  const noKey = setup({ env: {} });
  const res = await noKey.handler(get());
  assert.equal(res.statusCode, 503);
  assert.equal(JSON.parse(res.body).error, API_BIBLE_PROXY_MESSAGES.notConfigured);
  assert.equal(noKey.calls.length, 0);
});

test('an API.Bible refusal or outage is a 502, never a 401 that would sign the user out', async () => {
  assert.equal((await setup({ status: 401 }).handler(get())).statusCode, 502);
  assert.equal((await setup({ status: 500 }).handler(get())).statusCode, 502);
  assert.equal((await setup({ status: 404 }).handler(get({ bibleId: BIBLE, chapterId: 'WIS.3' }))).statusCode, 404);
  assert.equal((await setup({ throwFetch: true }).handler(get())).statusCode, 502);
});

test('the Vercel adapter serves it', () => {
  assert.equal(typeof LOADERS['api-bible'], 'function');
});
