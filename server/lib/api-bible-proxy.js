// API.Bible proxy for the website and other remote clients. The key stays on the server (the API_BIBLE_KEY environment variable, kept in
// server/.env locally and in Vercel's settings in production), so it never reaches a browser. Signed-in users only, and only the two
// read-only requests the Bible reader needs:
//
//   GET /api/api-bible                          the Bibles enabled on the key
//   GET /api/api-bible?bibleId=…&chapterId=WIS.3   one chapter, as the reader's JSON (verse numbers on, notes and titles off)
//
// The shared rules (URLs, ids) are the same ones the laptop uses, so a chapter fetched here parses the same way there.
import { sessionFrom } from './session.js';
import { biblesUrl, chapterUrl, parseChapterId } from '../../shared/api-bible.js';

const BIBLE_ID = /^[0-9a-f]{16}-\d{2}$/;
const FETCH_TIMEOUT_MS = 20000;
const MAX_BODY_CHARS = 4 * 1024 * 1024;

export const API_BIBLE_PROXY_MESSAGES = {
  notConfigured: 'API.Bible is not set up on this server.',
  badRequest: 'Ask for the list of Bibles, or for one chapter with bibleId and chapterId.',
  unreachable: 'API.Bible could not be reached. Try again.',
};

const json = (statusCode, body, extraHeaders = {}) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders },
  body: JSON.stringify(body),
});

export function createApiBibleProxy({ sql, secret, now = () => new Date(), env = process.env, fetchImpl = globalThis.fetch, authenticate = (event) => sessionFrom({ sql, secret, now }, event) }) {
  return async function handler(event) {
    try {
      if (event.httpMethod !== 'GET') return json(405, { error: 'Use GET.' }, { Allow: 'GET' });
      const who = await authenticate(event);
      if (!who) return json(401, { error: 'Sign in first.' });
      const key = String(env.API_BIBLE_KEY ?? '').trim();
      if (!key) return json(503, { error: API_BIBLE_PROXY_MESSAGES.notConfigured });

      const { bibleId, chapterId } = event.queryStringParameters ?? {};
      let url;
      if (bibleId === undefined && chapterId === undefined) url = biblesUrl();
      else if (BIBLE_ID.test(String(bibleId ?? '')) && parseChapterId(chapterId)) url = chapterUrl(bibleId, chapterId);
      else return json(400, { error: API_BIBLE_PROXY_MESSAGES.badRequest });

      let res;
      try {
        res = await fetchImpl(url, { headers: { 'api-key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      } catch {
        return json(502, { error: API_BIBLE_PROXY_MESSAGES.unreachable });
      }
      const text = await res.text();
      if (text.length > MAX_BODY_CHARS) return json(502, { error: API_BIBLE_PROXY_MESSAGES.unreachable });
      // API.Bible's own refusal of the server key is the operator's problem, not the user's: it is reported as 502, never as a 401.
      if (!res.ok) return json(res.status === 404 ? 404 : 502, { error: API_BIBLE_PROXY_MESSAGES.unreachable });
      return { statusCode: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=3600' }, body: text };
    } catch (err) {
      console.error(`[api-bible] ${err.name}`);
      return json(500, { error: 'Something went wrong. Try again.' });
    }
  };
}
